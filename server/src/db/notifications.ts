/**
 * Notifications: results of background actions for someone to verify, e.g.
 * the devices a sync linked on its own. Producers call `notify`; the
 * notification queue (`routes/notifications.ts`) lists them, counts the open
 * ones and marks them done.
 *
 * A notification is shared, not per user: whoever holds its `permission` and
 * has its tenant in scope sees it, and one of them marking it done settles it
 * for all.
 */
import { Result } from 'better-result'
import { and, eq, inArray, lte, type SQL, sql } from 'drizzle-orm'
import type {
	ChangeProposal,
	ChangeProposalResultJson,
	IntegrationProvider,
	NotificationJson,
	NotificationKind,
	NotificationListQuery,
	NotificationState,
	NotificationSubjectJson,
	Permission,
} from 'shared/src/schemas'
import { devices, employee_tenants, employees, notifications } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { NotFoundError } from './errors'
import {
	deleteCounted,
	errOf,
	type ListParams,
	orderOf,
	type Page,
	pageRows,
	searchCondition,
	type TenantFilterParams,
	tenantConditions,
} from './list'

/** Done notifications older than this are dropped by the periodic session sweep. */
const DONE_RETENTION_S = 90 * 24 * 60 * 60

/** At most this many subjects are kept per notification; `params` carry the full count. */
const MAX_SUBJECTS = 200

export interface NewNotification {
	kind: NotificationKind
	provider?: IntegrationProvider | null
	tenant_id: number | null
	/** Who may see and settle it. */
	permission: Permission
	params?: Record<string, string | number>
	subjects?: NotificationSubjectJson[]
}

/**
 * Adds a notification. Background tasks have nobody to report to, so a
 * failed write is logged instead of failing the task that produced it.
 */
export async function notify(input: NewNotification): Promise<void> {
	try {
		await getDb()
			.insert(notifications)
			.values({
				created_at: nowSeconds(),
				kind: input.kind,
				provider: input.provider ?? null,
				tenant_id: input.tenant_id,
				permission: input.permission,
				params: input.params ?? {},
				subjects: (input.subjects ?? []).slice(0, MAX_SUBJECTS),
			})
	} catch (e) {
		console.error(`Failed to record ${input.kind} notification:`, e)
	}
}

/** The proposing API token: its name and the tenant it is limited to (null = all). */
export interface ProposalSource {
	name: string
	tenant_id: number | null
}

/**
 * Subject of a proposal with the tenant its notification belongs to; null
 * when missing or outside the token's tenant (both answer 404, so a token
 * learns nothing about other tenants).
 */
async function proposalSubject(
	subject: ChangeProposal['subject'],
	tokenTenant: number | null,
): Promise<{ subject: NotificationSubjectJson; tenant_id: number | null } | null> {
	if (subject.type === 'device') {
		const [row] = await getDb()
			.select({ name: devices.name, tenant_id: devices.tenant_id })
			.from(devices)
			.where(eq(devices.id, subject.id))
			.limit(1)
		if (!row || (tokenTenant !== null && row.tenant_id !== tokenTenant)) {
			return null
		}
		return {
			subject: { type: 'device', id: subject.id, name: row.name, detail: null },
			tenant_id: row.tenant_id,
		}
	}
	const [row] = await getDb()
		.select({ name: employees.name, tenant_id: employees.tenant_id })
		.from(employees)
		.where(eq(employees.id, subject.id))
		.limit(1)
	if (!row) {
		return null
	}
	// Employees belong to several tenants: a limited token must share one,
	// which the notification then belongs to; otherwise the home tenant.
	if (tokenTenant !== null) {
		const [member] = await getDb()
			.select({ tenant_id: employee_tenants.tenant_id })
			.from(employee_tenants)
			.where(
				and(
					eq(employee_tenants.employee_id, subject.id),
					eq(employee_tenants.tenant_id, tokenTenant),
				),
			)
			.limit(1)
		if (!member) {
			return null
		}
	}
	return {
		subject: { type: 'employee', id: subject.id, name: row.name, detail: null },
		tenant_id: tokenTenant ?? row.tenant_id,
	}
}

/**
 * Records an external system's proposal as a `change_proposed` notification
 * for users with `edit` on the subject's tenant. Nothing is applied.
 */
export async function proposeChange(
	source: ProposalSource,
	input: ChangeProposal,
): Promise<Result<ChangeProposalResultJson, Error>> {
	const resolved = await proposalSubject(input.subject, source.tenant_id)
	if (!resolved) {
		return Result.err(new NotFoundError(`${input.subject.type} not found`))
	}
	try {
		const [row] = await getDb()
			.insert(notifications)
			.values({
				created_at: nowSeconds(),
				kind: 'change_proposed',
				provider: null,
				tenant_id: resolved.tenant_id,
				permission: 'edit',
				params: {
					source: source.name,
					title: input.title,
					...(input.comment ? { comment: input.comment } : {}),
				},
				subjects: [resolved.subject],
				changes: input.changes.map((change) => ({
					field: change.field,
					from: change.from ?? null,
					to: change.to,
				})),
			})
			.returning({ id: notifications.id })
		return row
			? Result.ok({ notification_id: row.id })
			: Result.err(new Error('Insert did not return an id'))
	} catch (e) {
		return Result.err(errOf(e))
	}
}

/** Who asks: their permissions and, for scoped users, their tenants. */
export interface NotificationViewer {
	permissions: ReadonlySet<Permission>
	scopeTenantIds?: readonly number[]
}

/** Notifications `viewer` may see. */
function visibleTo(viewer: NotificationViewer): SQL {
	const permissions = [...viewer.permissions]
	return and(
		permissions.length > 0 ? inArray(notifications.permission, permissions) : sql`false`,
		...tenantConditions(notifications.tenant_id, { scopeTenantIds: viewer.scopeTenantIds }),
	) as SQL
}

type NotificationRow = typeof notifications.$inferSelect

function notificationJson(row: NotificationRow): NotificationJson {
	return {
		id: row.id,
		kind: row.kind as NotificationKind,
		created_at: row.created_at,
		provider: row.provider as IntegrationProvider | null,
		tenant_id: row.tenant_id,
		params: row.params,
		subjects: row.subjects,
		changes: row.changes,
		state: row.state as NotificationState,
		resolved_at: row.resolved_at,
		resolved_by: row.resolved_by,
	}
}

export interface NotificationListParams extends ListParams, TenantFilterParams {
	state?: NotificationState
	kind?: NotificationKind[]
	/** Only notifications of one of these tenants. */
	tenants?: number[]
	sort: NotificationListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listNotifications(
	viewer: NotificationViewer,
	params: NotificationListParams,
): Promise<Result<Page<NotificationJson>, Error>> {
	const where = and(
		visibleTo(viewer),
		searchCondition(params.search, [sql`${notifications.subjects}::text`]),
		params.state ? eq(notifications.state, params.state) : undefined,
		params.kind ? inArray(notifications.kind, params.kind) : undefined,
		params.tenants ? inArray(notifications.tenant_id, params.tenants) : undefined,
		...tenantConditions(notifications.tenant_id, params),
	)
	const orderColumn = {
		created_at: notifications.created_at,
		kind: notifications.kind,
		state: notifications.state,
	}[params.sort]
	const page = await pageRows(
		notifications,
		where,
		[orderOf(orderColumn, params.order), orderOf(notifications.id, params.order)],
		params,
	)
	return Result.ok({ ...page, items: page.items.map(notificationJson) })
}

/** One notification, NotFound also when `viewer` may not see it. */
export async function getNotification(
	viewer: NotificationViewer,
	id: number,
): Promise<Result<NotificationJson, Error>> {
	const [row] = await getDb()
		.select()
		.from(notifications)
		.where(and(eq(notifications.id, id), visibleTo(viewer)))
		.limit(1)
	return row
		? Result.ok(notificationJson(row))
		: Result.err(new NotFoundError('Notification not found'))
}

/** Number of open notifications `viewer` may see. */
export async function countOpenNotifications(viewer: NotificationViewer): Promise<number> {
	return await getDb().$count(
		notifications,
		and(visibleTo(viewer), eq(notifications.state, 'open')),
	)
}

/**
 * Marks the notifications done (by `actor`) or reopens them; ids `viewer`
 * may not see are skipped. Returns the number changed.
 */
export async function setNotificationState(
	viewer: NotificationViewer,
	actor: { id: number; username: string },
	ids: readonly number[],
	state: NotificationState,
): Promise<Result<number, Error>> {
	const done = state === 'done'
	try {
		const rows = await getDb()
			.update(notifications)
			.set({
				state,
				resolved_at: done ? nowSeconds() : null,
				resolved_by_id: done ? actor.id : null,
				resolved_by: done ? actor.username : null,
			})
			.where(
				and(
					inArray(notifications.id, [...ids]),
					sql`${notifications.state} <> ${state}`,
					visibleTo(viewer),
				),
			)
			.returning({ id: notifications.id })
		return Result.ok(rows.length)
	} catch (e) {
		return Result.err(errOf(e))
	}
}

/** Drops done notifications past the retention window; open ones stay. */
export async function pruneNotifications(now: number): Promise<number> {
	return await deleteCounted(
		notifications,
		and(
			eq(notifications.state, 'done'),
			lte(notifications.resolved_at, now - DONE_RETENTION_S),
		) as SQL,
	)
}
