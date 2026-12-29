import { AsyncLocalStorage } from 'node:async_hooks'
import { Result } from 'better-result'
import { and, desc, eq, getTableColumns, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm'
import type {
	ChangeAction,
	ChangelogListQuery,
	ChangeObjectType,
	ObjectChangeJson,
	ObjectChangeListItem,
} from 'shared/src/schemas'
import { object_changes } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import {
	deleteCounted,
	findById,
	type ListParams,
	offsetOf,
	orderOf,
	type Page,
	pageOf,
	scopeCondition,
	searchCondition,
	type TenantFilterParams,
	tenantConditions,
} from './list'
import {
	cableTenants,
	deviceTenant,
	ownerTenant,
	rackTenant,
	subnetTenant,
	vmTenant,
} from './owners'

/** Changes older than this are dropped by the periodic session sweep. */
const CHANGELOG_RETENTION_S = 365 * 24 * 60 * 60

/** Who a change is attributed to; set per request by `authMiddleware`. */
export interface ChangeActor {
	user_id: number
	username: string
}

const actorStore = new AsyncLocalStorage<ChangeActor>()

/** Runs `fn` with every change it records attributed to `actor`. */
export function runAsActor<T>(actor: ChangeActor, fn: () => Promise<T>): Promise<T> {
	return actorStore.run(actor, fn)
}

type Snapshot = { id: number }

/** Fixed object type, or derived from the row for tables holding several kinds. */
type ObjectTypeOf<T> = ChangeObjectType | ((row: T) => ChangeObjectType)

function resolveType<T>(objectType: ObjectTypeOf<T>, row: T): ChangeObjectType {
	return typeof objectType === 'function' ? objectType(row) : objectType
}

/** Display name of an object: its CIDR, name, model, label, file name or first address, else `#id`. */
function reprOf(row: Snapshot): string {
	for (const key of ['cidr', 'name', 'model', 'label', 'filename', 'start_ip']) {
		const value = (row as Record<string, unknown>)[key]
		if (typeof value === 'string' && value !== '') {
			return value
		}
	}
	return `#${row.id}`
}

/** Shares parent tenant lookups between the rows of one batch. */
type TenantCache = Map<string, Promise<number | null | undefined>>

/**
 * Tenant whose scoped users may see the change: the tenant itself, the
 * row's `tenant_id`, or the parent's for tenant-less children. A cable
 * belongs to a tenant only when both ends do (the cable read rule).
 * Catalog data has none. Parent lookups go through `cache`, so rows of one
 * batch with the same parent query it once.
 */
async function tenantOf(
	objectType: ChangeObjectType,
	row: Snapshot,
	cache: TenantCache,
): Promise<number | null> {
	const fields = row as Record<string, unknown>
	const ref = (key: string): number | null =>
		typeof fields[key] === 'number' ? (fields[key] as number) : null
	const cached = async (
		key: string,
		load: () => Promise<number | null | undefined>,
	): Promise<number | null> => {
		let tenant = cache.get(key)
		if (!tenant) {
			tenant = load()
			cache.set(key, tenant)
		}
		return (await tenant) ?? null
	}
	switch (objectType) {
		case 'tenant':
			return row.id
		// Home tenant: a change log entry carries one tenant (older entries: first of `tenant_ids`).
		case 'employee': {
			if (typeof fields.tenant_id === 'number') {
				return fields.tenant_id
			}
			const ids = fields.tenant_ids
			return Array.isArray(ids) && typeof ids[0] === 'number' ? ids[0] : null
		}
		case 'site_group':
		case 'site':
		case 'location':
		case 'rack':
		case 'device':
		case 'virtual_machine':
		case 'wireless_network':
		case 'cluster':
		case 'vlan':
		case 'subnet':
			return ref('tenant_id')
		case 'floorplan_drawing':
			return cached(`owner:${ref('site_id')}:${ref('location_id')}:null`, () =>
				ownerTenant({ site_id: ref('site_id'), location_id: ref('location_id') }),
			)
		case 'attachment': {
			// A customer logo belongs to its tenant directly.
			const tenant = ref('tenant_id')
			if (tenant !== null) {
				return tenant
			}
			const owner = {
				site_id: ref('site_id'),
				location_id: ref('location_id'),
				rack_id: ref('rack_id'),
			}
			return cached(`owner:${owner.site_id}:${owner.location_id}:${owner.rack_id}`, () =>
				ownerTenant(owner),
			)
		}
		// Snapshots carry their tenant directly (the tenant or the owner's).
		case 'document_text':
		case 'restore_plan':
			return ref('tenant_id')
		case 'ip_range':
		case 'ip_reservation': {
			const subnet = ref('subnet_id')
			return subnet === null ? null : cached(`subnet:${subnet}`, () => subnetTenant(subnet))
		}
		case 'shelf': {
			const rack = ref('rack_id')
			return rack === null ? null : cached(`rack:${rack}`, () => rackTenant(rack))
		}
		case 'interface':
		case 'panel_jack': {
			const device = ref('device_id')
			return device === null ? null : cached(`device:${device}`, () => deviceTenant(device))
		}
		case 'vm_interface': {
			const vm = ref('vm_id')
			return vm === null ? null : cached(`vm:${vm}`, () => vmTenant(vm))
		}
		case 'cable': {
			const a = ref('a_interface_id')
			const b = ref('b_interface_id')
			if (a === null || b === null) {
				return null
			}
			return cached(`cable:${a}:${b}`, async () => {
				const [tenantA, tenantB] = await cableTenants({
					a_interface_id: a,
					b_interface_id: b,
				})
				return tenantA === tenantB ? tenantA : null
			})
		}
		default:
			return null
	}
}

/** One change to record: `before` is null for a creation, `after` for a deletion. */
export interface Change {
	action: ChangeAction
	objectType: ChangeObjectType
	before: Snapshot | null
	after: Snapshot | null
}

/**
 * Appends changes in the given order with one INSERT, resolving each
 * parent's tenant once. Runs on the caller's `getDb()`, so inside
 * `withTransaction` it commits or rolls back with the change itself. A
 * failed write is logged but never fails the change.
 */
export async function logChanges(changes: Change[]): Promise<void> {
	const actor = actorStore.getStore()
	try {
		const cache: TenantCache = new Map()
		const rows: (typeof object_changes.$inferInsert)[] = []
		for (const { action, objectType, before, after } of changes) {
			const subject = after ?? before
			if (!subject) {
				continue
			}
			// A patch that changed nothing is not a change.
			if (before && after && JSON.stringify(before) === JSON.stringify(after)) {
				continue
			}
			rows.push({
				created_at: nowSeconds(),
				user_id: actor?.user_id ?? null,
				username: actor?.username ?? '',
				action,
				object_type: objectType,
				object_id: subject.id,
				object_repr: reprOf(subject),
				tenant_id: await tenantOf(objectType, subject, cache),
				prechange_data: before,
				postchange_data: after,
			})
		}
		if (rows.length > 0) {
			// Ids follow the VALUES order, keeping the order of `changes`.
			await getDb().insert(object_changes).values(rows)
		}
	} catch (e) {
		console.error('Failed to write changelog entry:', e)
	}
}

/** Records a creation when `result` succeeded; returns `result` unchanged. */
export async function logCreate<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	result: Result<T, Error>,
): Promise<Result<T, Error>> {
	if (Result.isOk(result)) {
		await logCreates(objectType, [result.value])
	}
	return result
}

/** Records an update from `before` to the successful `result`; returns `result`. */
export async function logUpdate<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	before: T,
	result: Result<T, Error>,
): Promise<Result<T, Error>> {
	if (Result.isOk(result)) {
		await logUpdates(objectType, [[before, result.value]])
	}
	return result
}

/** Records the deletion of `before`; returns it as the delete result. */
export async function logDelete<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	before: T,
): Promise<Result<T, Error>> {
	await logDeletes(objectType, [before])
	return Result.ok(before)
}

/** Creation entries for `rows`, in order. */
export function createChanges<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	rows: T[],
): Change[] {
	return rows.map((row) => ({
		action: 'create',
		objectType: resolveType(objectType, row),
		before: null,
		after: row,
	}))
}

/** Update entries for `[before, after]` pairs, in order. */
export function updateChanges<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	pairs: [T, T][],
): Change[] {
	return pairs.map(([before, after]) => ({
		action: 'update',
		objectType: resolveType(objectType, before),
		before,
		after,
	}))
}

/** Deletion entries for `rows`, in order. */
export function deleteChanges<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	rows: T[],
): Change[] {
	return rows.map((row) => ({
		action: 'delete',
		objectType: resolveType(objectType, row),
		before: row,
		after: null,
	}))
}

/** Records the creation of `rows` with one INSERT (see `logChanges`). */
function logCreates<T extends Snapshot>(objectType: ObjectTypeOf<T>, rows: T[]): Promise<void> {
	return logChanges(createChanges(objectType, rows))
}

/** Records `[before, after]` updates with one INSERT (see `logChanges`). */
export function logUpdates<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	pairs: [T, T][],
): Promise<void> {
	return logChanges(updateChanges(objectType, pairs))
}

/** Records the deletion of `rows` with one INSERT (see `logChanges`). */
export function logDeletes<T extends Snapshot>(
	objectType: ObjectTypeOf<T>,
	rows: T[],
): Promise<void> {
	return logChanges(deleteChanges(objectType, rows))
}

export interface ChangelogListParams extends ListParams, TenantFilterParams {
	action?: ChangeAction[]
	object_type?: ChangeObjectType[]
	sort: ChangelogListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listChangelog(
	params: ChangelogListParams,
): Promise<Result<Page<ObjectChangeListItem>, Error>> {
	const where = and(
		searchCondition(params.search, [object_changes.object_repr, object_changes.username]),
		params.action ? inArray(object_changes.action, params.action) : undefined,
		params.object_type ? inArray(object_changes.object_type, params.object_type) : undefined,
		...tenantConditions(object_changes.tenant_id, params),
	)
	const orderColumn = {
		created_at: object_changes.created_at,
		username: object_changes.username,
		action: object_changes.action,
		object_type: object_changes.object_type,
		object_repr: object_changes.object_repr,
	}[params.sort]
	// Without the snapshots, which make up nearly all of a row's size.
	const {
		prechange_data: _before,
		postchange_data: _after,
		...columns
	} = getTableColumns(object_changes)
	const [items, total] = await Promise.all([
		getDb()
			.select(columns)
			.from(object_changes)
			.where(where)
			.orderBy(orderOf(orderColumn, params.order), orderOf(object_changes.id, params.order))
			.limit(params.limit)
			.offset(offsetOf(params)),
		getDb().$count(object_changes, where),
	])
	return Result.ok(pageOf(items as ObjectChangeListItem[], total, params))
}

export async function getObjectChange(id: number): Promise<Result<ObjectChangeJson, Error>> {
	return (await findById(object_changes, id, 'Change not found')) as Result<
		ObjectChangeJson,
		Error
	>
}

/** Drops changes past the retention window; returns the number removed. */
export async function pruneChangelog(now: number): Promise<number> {
	return await deleteCounted(
		object_changes,
		lte(object_changes.created_at, now - CHANGELOG_RETENTION_S),
	)
}

/**
 * Changes since `since` (Unix seconds) to what belongs to a site, newest
 * first: the given objects, deleted objects of the site and the ports of its
 * devices. `scopeTenantIds` hides other tenants' changes.
 */
export async function listSiteChanges(params: {
	siteId: number
	since: number
	objects: Partial<Record<ChangeObjectType, number[]>>
	limit: number
	scopeTenantIds?: readonly number[]
}): Promise<ObjectChangeJson[]> {
	const data = [object_changes.prechange_data, object_changes.postchange_data]
	const devices = params.objects.device ?? []
	const ofSite = or(
		...Object.entries(params.objects).map(([type, ids]) =>
			ids.length === 0
				? undefined
				: and(eq(object_changes.object_type, type), inArray(object_changes.object_id, ids)),
		),
		...data.map((column) => sql`${column}->>'site_id' = ${String(params.siteId)}`),
		// A device's own `device_id` is its inventory id, not a device key.
		...(devices.length === 0
			? []
			: data.map((column) =>
					and(
						ne(object_changes.object_type, 'device'),
						inArray(sql`${column}->>'device_id'`, devices.map(String)),
					),
				)),
	)
	const rows = await getDb()
		.select()
		.from(object_changes)
		.where(
			and(
				gte(object_changes.created_at, params.since),
				scopeCondition(object_changes.tenant_id, params.scopeTenantIds),
				ofSite,
			),
		)
		.orderBy(desc(object_changes.created_at), desc(object_changes.id))
		.limit(params.limit)
	return rows as ObjectChangeJson[]
}

/** Kind, action and time of a tenant's changes from `since` up to before `until`. */
export async function listTenantChangeTimes(
	tenantId: number,
	since: number,
	until: number,
): Promise<Pick<ObjectChangeJson, 'object_type' | 'action' | 'created_at'>[]> {
	const rows = await getDb()
		.select({
			object_type: object_changes.object_type,
			action: object_changes.action,
			created_at: object_changes.created_at,
		})
		.from(object_changes)
		.where(
			and(
				eq(object_changes.tenant_id, tenantId),
				gte(object_changes.created_at, since),
				lt(object_changes.created_at, until),
			),
		)
	return rows as Pick<ObjectChangeJson, 'object_type' | 'action' | 'created_at'>[]
}
