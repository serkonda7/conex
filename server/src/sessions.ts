import { Result } from 'better-result'
import { and, eq, gt, isNotNull, isNull, lte, ne, or, type SQL, sql } from 'drizzle-orm'
import { sign } from 'hono/jwt'
import type { CookieOptions } from 'hono/utils/cookie'
import { PERMISSIONS, type Permission, type RoleJson } from 'shared/src/schemas'
import {
	SESSION_ABSOLUTE_TIMEOUT_S,
	SESSION_IDLE_TIMEOUT_S,
	SESSION_TOUCH_INTERVAL_S,
} from 'shared/src/session'
import { getConfig } from './config'
import { pruneAuditLog } from './db/audit'
import { pruneChangelog } from './db/changelog'
import { type DbHandle, getDb, withTransaction } from './db/connection'
import { deleteCounted } from './db/list'
import { pruneNotifications } from './db/notifications'
import { type ViewAsOwner, viewAsRole } from './db/roles'
import { pruneRuns } from './db/runs'
import { getSigningKey } from './keys'
import { JWT_ALGO, type JwtPayload } from './middleware/auth'
import {
	auth_states,
	employee_tenants,
	employees,
	passkey_challenges,
	role_permissions,
	roles,
	sessions,
	user_tenants,
	users,
} from './schema'
import type { CurrentUser, User } from './types'
import { nowSeconds } from './util/time'
import { normalize_username } from './util/username'

export function getSessionCookieOpts(): CookieOptions {
	return {
		httpOnly: true,
		secure: getConfig().auth.secureCookies,
		sameSite: 'Strict',
		path: '/',
		maxAge: SESSION_ABSOLUTE_TIMEOUT_S,
	}
}

export const SESSION_SWEEP_INTERVAL_MS = 60 * 60 * 1000

/**
 * Opens a session for `userId` and ends the user's other sessions: one
 * account is signed in in one place at a time. The ended sessions are marked
 * rather than deleted, so their next request learns why (`sessionWasReplaced`).
 */
async function createSession(userId: number): Promise<string> {
	// Opaque v7 token (not an entity id): time-ordered, so recent sessions
	// sort without a secondary index.
	const id = Bun.randomUUIDv7()
	const now = nowSeconds()
	await withTransaction(async () => {
		await getDb()
			.update(sessions)
			.set({ replaced_at: now })
			.where(and(eq(sessions.user_id, userId), isNull(sessions.replaced_at)))
		await getDb()
			.insert(sessions)
			.values({
				id,
				user_id: userId,
				created_at: now,
				last_seen_at: now,
				expires_at: now + SESSION_ABSOLUTE_TIMEOUT_S,
			})
	})
	return id
}

/** True when a newer login of the same user ended session `sid`. */
export async function sessionWasReplaced(sid: string): Promise<boolean> {
	const rows = await getDb()
		.select({ id: sessions.id })
		.from(sessions)
		.where(and(eq(sessions.id, sid), isNotNull(sessions.replaced_at)))
	return rows.length > 0
}

/** Oldest `last_seen_at` of a live session (idle timeout plus touch slack). */
function idleCutoff(now: number): number {
	return now - (SESSION_IDLE_TIMEOUT_S + SESSION_TOUCH_INTERVAL_S)
}

/**
 * Statement of {@link authenticate}, built once per database handle: it runs
 * on every request, and building it cost more CPU than the rest of a request.
 */
// The row type is inferred from the select
function prepareIdentityQuery(db: DbHandle) {
	const now = sql.placeholder('now')
	const live = and(
		eq(sessions.id, sql.placeholder('sid')),
		isNull(sessions.replaced_at),
		gt(sessions.expires_at, now),
		gt(sessions.last_seen_at, sql.placeholder('idle_cutoff')),
	)
	const session = db
		.$with('s')
		.as(
			db
				.select({ user_id: sessions.user_id, view_as_role_id: sessions.view_as_role_id })
				.from(sessions)
				.where(live),
		)
	// Runs although unreferenced; matches no row (and writes nothing) while
	// `last_seen_at` is recent.
	const touch = db.$with('touch').as(
		db
			.update(sessions)
			.set({ last_seen_at: sql`${now}` })
			.where(and(live, lte(sessions.last_seen_at, sql.placeholder('touch_before'))))
			.returning({ id: sessions.id }),
	)
	// jsonb, not arrays: Bun's driver may return int arrays as `Int32Array`.
	const permissions = db
		.select({ list: sql`jsonb_agg(${role_permissions.permission})` })
		.from(role_permissions)
		.where(eq(role_permissions.role_id, users.role_id))
	const employeeScope = db
		.select({
			list: sql`jsonb_agg(${employee_tenants.tenant_id} order by ${employee_tenants.position})`,
		})
		.from(employee_tenants)
		.where(eq(employee_tenants.employee_id, users.employee_id))
	const ownScope = db
		.select({
			list: sql`jsonb_agg(${user_tenants.tenant_id} order by ${user_tenants.tenant_id})`,
		})
		.from(user_tenants)
		.where(eq(user_tenants.user_id, users.id))
	return db
		.with(session, touch)
		.select({
			id: users.id,
			username: users.username,
			role_id: users.role_id,
			role_name: roles.name,
			employee_id: users.employee_id,
			view_as_role_id: session.view_as_role_id,
			permissions: sql<string[]>`coalesce((${permissions}), '[]'::jsonb)`,
			tenant_ids: sql<number[] | null>`case when ${users.employee_id} is not null
				then coalesce((${employeeScope}), '[]'::jsonb) else (${ownScope}) end`,
		})
		.from(session)
		.innerJoin(users, eq(users.id, session.user_id))
		.innerJoin(roles, eq(roles.id, users.role_id))
		.leftJoin(employees, eq(employees.id, users.employee_id))
		.where(
			and(
				eq(users.username, sql.placeholder('username')),
				or(isNull(users.employee_id), eq(employees.active, true)),
			),
		)
		.prepare('authenticate')
}

const identityQueries = new WeakMap<DbHandle, ReturnType<typeof prepareIdentityQuery>>()

/**
 * Requester identity for `authMiddleware` in one statement: validates the
 * session (live, owned by `sub`, employee active), refreshes its idle window
 * at most every `SESSION_TOUCH_INTERVAL_S`, and loads the role name,
 * permissions and tenant scope live, so role and membership edits apply on
 * the next request. Null when any check fails; invalid sessions are left to
 * `sweepExpired`. A session viewing the app as another role gets that role's
 * permissions (`viewedRole`).
 *
 * Tenant scope: the employee's tenants in membership order (`[]` when none)
 * for employee-linked accounts, else the account's `user_tenants`, where
 * none (`jsonb_agg` over no rows) = null = global.
 */
export async function authenticate(sid: string, sub: string): Promise<CurrentUser | null> {
	const db = getDb()
	let query = identityQueries.get(db)
	if (!query) {
		query = prepareIdentityQuery(db)
		identityQueries.set(db, query)
	}
	const now = nowSeconds()
	const rows = await query.execute({
		sid,
		now,
		idle_cutoff: idleCutoff(now),
		touch_before: now - SESSION_TOUCH_INTERVAL_S,
		username: normalize_username(sub),
	})
	const row = rows[0]
	if (!row) {
		return null
	}
	// Catalog order; unknown stored strings are dropped (as `rolePermissions`).
	const granted = new Set(row.permissions)
	const own: ReadonlySet<Permission> = new Set(PERMISSIONS.filter((p) => granted.has(p)))
	const viewed =
		row.view_as_role_id === null
			? null
			: await viewedRole({ role_id: row.role_id, permissions: own }, row.view_as_role_id)
	return {
		id: row.id,
		username: row.username,
		role_id: row.role_id,
		role_name: row.role_name,
		permissions: viewed ? new Set(viewed.permissions) : own,
		own_permissions: own,
		view_as: viewed ? { role_id: viewed.id, role_name: viewed.name } : null,
		tenant_ids: row.tenant_ids,
		employee_id: row.employee_id,
	}
}

/**
 * The role a session views the app as, re-checked per request: when the
 * user's role changed so that it is no longer offered (`canViewAs`), the
 * session falls back to the own role.
 */
async function viewedRole(owner: ViewAsOwner, roleId: number): Promise<RoleJson | null> {
	const role = await viewAsRole(owner, roleId)
	return Result.isOk(role) ? role.value : null
}

/**
 * Lets session `sid` view the app as role `roleId` (null = own role again).
 * 404 for a missing role, 403 for one `owner` may not view as.
 */
export async function setSessionViewAs(
	sid: string,
	owner: ViewAsOwner,
	roleId: number | null,
): Promise<Result<undefined, Error>> {
	if (roleId !== null) {
		const role = await viewAsRole(owner, roleId)
		if (Result.isError(role)) {
			return role
		}
	}
	await getDb().update(sessions).set({ view_as_role_id: roleId }).where(eq(sessions.id, sid))
	return Result.ok(undefined)
}

export async function invalidateSession(sid: string): Promise<void> {
	await getDb().delete(sessions).where(eq(sessions.id, sid))
}

/** Ends every session of `userId` except `keepSid` (after a password change). */
export async function invalidateUserSessions(userId: number, keepSid?: string): Promise<void> {
	await getDb()
		.delete(sessions)
		.where(and(eq(sessions.user_id, userId), keepSid ? ne(sessions.id, keepSid) : undefined))
}

/**
 * Removes expired sessions, PKCE states and passkey challenges in one scheduled sweep, plus
 * audit log and changelog entries, done notifications and sync runs past
 * their retention.
 */
export async function sweepExpired(): Promise<number> {
	const now = nowSeconds()
	const expiredSessions = or(
		lte(sessions.expires_at, now),
		lte(sessions.last_seen_at, idleCutoff(now)),
	) as SQL
	const removed = await withTransaction(async () => {
		const sessionsRemoved = await deleteCounted(sessions, expiredSessions)
		const statesRemoved = await deleteCounted(auth_states, lte(auth_states.expires_at, now))
		const challengesRemoved = await deleteCounted(
			passkey_challenges,
			lte(passkey_challenges.expires_at, now),
		)
		return sessionsRemoved + statesRemoved + challengesRemoved
	})
	const auditRemoved = await pruneAuditLog(now)
	const changesRemoved = await pruneChangelog(now)
	const notificationsRemoved = await pruneNotifications(now)
	const runsRemoved = await pruneRuns(now)
	return removed + auditRemoved + changesRemoved + notificationsRemoved + runsRemoved
}

export async function get_signed_jwt(user: User): Promise<string> {
	const now = nowSeconds()
	const sid = await createSession(user.id)
	const payload: JwtPayload = {
		sub: user.username,
		jti: sid,
		iat: now,
		exp: now + SESSION_ABSOLUTE_TIMEOUT_S,
	}
	return await sign(payload, getSigningKey(), JWT_ALGO)
}
