import { Result } from 'better-result'
import { asc, eq, inArray, or, sql } from 'drizzle-orm'
import type {
	ManagedBundleCreate,
	ManagedBundleListQuery,
	ManagedBundleUpdate,
	PriorityCreate,
	PriorityUpdate,
	ServiceLevelCreate,
	ServiceLevelTarget,
	ServiceLevelTargetJson,
	ServiceLevelUpdate,
	ServiceWindow,
} from 'shared/src/schemas'
import { DEFAULT_PRIORITY_COLOR } from 'shared/src/schemas'
import {
	device_roles,
	managed_bundles,
	priorities,
	service_level_targets,
	service_levels,
	tenant_bundles,
} from '../schema'
import { logCreate, logDelete, logUpdate, logUpdates } from './changelog'
import { getDb, withTransaction } from './connection'
import { DuplicateError, NotFoundError } from './errors'
import type { ListParams, Page } from './list'
import {
	checkNoDependents,
	countWhere,
	exists,
	findById,
	insertedId,
	isPatchEmpty,
	isTaken,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	tryWrite,
} from './list'

// ---------------------------------------------------------------------------
// Service catalog (MSP operations): priorities, service levels (SLA) and
// managed bundles. Shared catalog data (no tenant column): readable by every
// authenticated user, writable only by global editors/admins.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Priorities
// ---------------------------------------------------------------------------

export type PriorityRow = typeof priorities.$inferSelect
export type PriorityListRow = PriorityRow

const PRIORITY_NAME_IN_USE = 'Priority name is already in use'

export interface PriorityListParams extends ListParams {
	sort: 'rank' | 'name' | 'description'
	order: 'asc' | 'desc'
}

export async function listPriorities(params: PriorityListParams): Promise<Page<PriorityListRow>> {
	const orderColumn =
		params.sort === 'name'
			? priorities.name
			: params.sort === 'description'
				? priorities.description
				: priorities.rank
	return await pageRows(
		priorities,
		searchCondition(params.search, [priorities.name, priorities.description]),
		[orderOf(orderColumn, params.order), asc(priorities.name), asc(priorities.id)],
		params,
	)
}

export function getPriority(id: number): Promise<Result<PriorityRow, Error>> {
	return findById(priorities, id, 'Priority not found')
}

export async function createPriority(input: PriorityCreate): Promise<Result<PriorityRow, Error>> {
	if (await isTaken(priorities, eq(priorities.name, input.name))) {
		return Result.err(new DuplicateError(PRIORITY_NAME_IN_USE))
	}
	const row: Omit<PriorityRow, 'id'> = {
		name: input.name,
		rank: input.rank,
		color: input.color ?? DEFAULT_PRIORITY_COLOR,
		description: input.description ?? null,
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb().insert(priorities).values(row).returning({ id: priorities.id }),
			),
		PRIORITY_NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('priority', await getPriority(id.value))
}

export async function updatePriority(
	id: number,
	input: PriorityUpdate,
): Promise<Result<PriorityRow, Error>> {
	const current = await getPriority(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(priorities, eq(priorities.name, input.name), id))
	) {
		return Result.err(new DuplicateError(PRIORITY_NAME_IN_USE))
	}
	const patch = pickDefined(input, ['name', 'rank', 'color', 'description'])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(priorities).set(patch).where(eq(priorities.id, id)),
			PRIORITY_NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('priority', current.value, await getPriority(id))
}

export async function deletePriority(id: number): Promise<Result<PriorityRow, Error>> {
	const current = await getPriority(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			service_level_targets,
			eq(service_level_targets.priority_id, id),
			'Priority is used by service levels; remove its targets first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() => getDb().delete(priorities).where(eq(priorities.id, id)))
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('priority', current.value)
}

// ---------------------------------------------------------------------------
// Service levels (SLA)
// ---------------------------------------------------------------------------

type ServiceLevelRow = typeof service_levels.$inferSelect
/** A service level with its targets, sorted by priority rank. */
export type ServiceLevelDetail = ServiceLevelRow & { targets: ServiceLevelTargetJson[] }
export type ServiceLevelListRow = ServiceLevelRow & { target_count: number }

const SERVICE_LEVEL_NAME_IN_USE = 'Service level name is already in use'

export interface ServiceLevelListParams extends ListParams {
	sort: 'name' | 'description' | 'holiday_region' | 'targets'
	order: 'asc' | 'desc'
}

/** Windows in weekday order, so stored sets and changelog diffs stay stable. */
function sortedHours(windows: ServiceWindow[]): ServiceWindow[] {
	return [...windows].sort((a, b) => a.day - b.day)
}

export async function listServiceLevels(
	params: ServiceLevelListParams,
): Promise<Page<ServiceLevelListRow>> {
	const targetCount = countWhere(service_level_targets.service_level_id, service_levels.id)
	const orderColumn = {
		name: service_levels.name,
		description: service_levels.description,
		// Nationwide (no region) first.
		holiday_region: sql`coalesce(${service_levels.holiday_region}, '')`,
		targets: targetCount,
	}[params.sort]
	return await pageRows(
		service_levels,
		searchCondition(params.search, [service_levels.name, service_levels.description]),
		[orderOf(orderColumn, params.order), asc(service_levels.name), asc(service_levels.id)],
		params,
		{ target_count: targetCount },
	)
}

async function targetsOf(serviceLevelId: number): Promise<ServiceLevelTargetJson[]> {
	const rows = await getDb()
		.select({
			priority_id: service_level_targets.priority_id,
			priority_name: priorities.name,
			priority_rank: priorities.rank,
			response_minutes: service_level_targets.response_minutes,
			resolution_minutes: service_level_targets.resolution_minutes,
			around_the_clock: service_level_targets.around_the_clock,
		})
		.from(service_level_targets)
		.innerJoin(priorities, eq(priorities.id, service_level_targets.priority_id))
		.where(eq(service_level_targets.service_level_id, serviceLevelId))
		.orderBy(asc(priorities.rank), asc(priorities.name))
	return rows.map((r) => ({ ...r, around_the_clock: r.around_the_clock !== 0 }))
}

export async function getServiceLevel(id: number): Promise<Result<ServiceLevelDetail, Error>> {
	const row = await findById(service_levels, id, 'Service level not found')
	if (Result.isError(row)) {
		return row
	}
	return Result.ok({ ...row.value, targets: await targetsOf(id) })
}

/** Every target must point at an existing priority. */
async function checkTargetPriorities(targets: ServiceLevelTarget[]): Promise<Result<void, Error>> {
	for (const target of targets) {
		if (!(await exists(priorities, eq(priorities.id, target.priority_id)))) {
			return Result.err(new NotFoundError('Priority not found'))
		}
	}
	return Result.ok(undefined)
}

/** Replaces the target set of a service level (caller runs it in a transaction). */
async function writeTargets(serviceLevelId: number, targets: ServiceLevelTarget[]): Promise<void> {
	await getDb()
		.delete(service_level_targets)
		.where(eq(service_level_targets.service_level_id, serviceLevelId))
	if (targets.length === 0) {
		return
	}
	await getDb()
		.insert(service_level_targets)
		.values(
			targets.map((t) => ({
				service_level_id: serviceLevelId,
				priority_id: t.priority_id,
				response_minutes: t.response_minutes,
				resolution_minutes: t.resolution_minutes,
				around_the_clock: t.around_the_clock ? 1 : 0,
			})),
		)
}

export async function createServiceLevel(
	input: ServiceLevelCreate,
): Promise<Result<ServiceLevelDetail, Error>> {
	if (await isTaken(service_levels, eq(service_levels.name, input.name))) {
		return Result.err(new DuplicateError(SERVICE_LEVEL_NAME_IN_USE))
	}
	const checked = await checkTargetPriorities(input.targets)
	if (Result.isError(checked)) {
		return checked
	}
	const row: Omit<ServiceLevelRow, 'id'> = {
		name: input.name,
		description: input.description ?? null,
		service_hours: sortedHours(input.service_hours),
		holiday_region: input.holiday_region ?? null,
	}
	const id = await tryWrite(
		() =>
			withTransaction(async () => {
				const newId = insertedId(
					await getDb()
						.insert(service_levels)
						.values(row)
						.returning({ id: service_levels.id }),
				)
				await writeTargets(newId, input.targets)
				return newId
			}),
		SERVICE_LEVEL_NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('service_level', await getServiceLevel(id.value))
}

export async function updateServiceLevel(
	id: number,
	input: ServiceLevelUpdate,
): Promise<Result<ServiceLevelDetail, Error>> {
	const current = await getServiceLevel(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(service_levels, eq(service_levels.name, input.name), id))
	) {
		return Result.err(new DuplicateError(SERVICE_LEVEL_NAME_IN_USE))
	}
	const targets = input.targets
	if (targets !== undefined) {
		const checked = await checkTargetPriorities(targets)
		if (Result.isError(checked)) {
			return checked
		}
	}
	const patch = {
		...pickDefined(input, ['name', 'description', 'holiday_region']),
		...(input.service_hours === undefined
			? {}
			: { service_hours: sortedHours(input.service_hours) }),
	}
	if (!isPatchEmpty(patch) || targets !== undefined) {
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					if (!isPatchEmpty(patch)) {
						await getDb()
							.update(service_levels)
							.set(patch)
							.where(eq(service_levels.id, id))
					}
					if (targets !== undefined) {
						await writeTargets(id, targets)
					}
				}),
			SERVICE_LEVEL_NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('service_level', current.value, await getServiceLevel(id))
}

export async function deleteServiceLevel(id: number): Promise<Result<ServiceLevelDetail, Error>> {
	const current = await getServiceLevel(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			tenant_bundles,
			eq(tenant_bundles.service_level_id, id),
			'Service level is used by tenant bundle contracts; change them first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	// Targets go with the service level (FK cascade).
	const deleted = await tryWrite(() =>
		getDb().delete(service_levels).where(eq(service_levels.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('service_level', current.value)
}

// ---------------------------------------------------------------------------
// Managed bundles
// ---------------------------------------------------------------------------

type ManagedBundleTableRow = typeof managed_bundles.$inferSelect
/** A managed bundle with the device roles that set it directly (sorted ids). */
export type ManagedBundleRow = ManagedBundleTableRow & { device_role_ids: number[] }
export type ManagedBundleListRow = ManagedBundleTableRow & {
	role_count: number
	tenant_count: number
}
type DeviceRoleRow = typeof device_roles.$inferSelect

const MANAGED_BUNDLE_NAME_IN_USE = 'Managed bundle name is already in use'

export interface ManagedBundleListParams extends ListParams {
	sort: ManagedBundleListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listManagedBundles(
	params: ManagedBundleListParams,
): Promise<Page<ManagedBundleListRow>> {
	const counts = {
		role_count: countWhere(device_roles.managed_bundle_id, managed_bundles.id),
		tenant_count: countWhere(tenant_bundles.managed_bundle_id, managed_bundles.id),
	}
	const orderColumns = {
		name: managed_bundles.name,
		description: managed_bundles.description,
		...counts,
	}
	return await pageRows(
		managed_bundles,
		searchCondition(params.search, [managed_bundles.name, managed_bundles.description]),
		[orderOf(orderColumns[params.sort], params.order), asc(managed_bundles.id)],
		params,
		counts,
	)
}

export async function getManagedBundle(id: number): Promise<Result<ManagedBundleRow, Error>> {
	const row = await findById(managed_bundles, id, 'Managed bundle not found')
	if (Result.isError(row)) {
		return row
	}
	const roles = await getDb()
		.select({ id: device_roles.id })
		.from(device_roles)
		.where(eq(device_roles.managed_bundle_id, id))
		.orderBy(asc(device_roles.id))
	return Result.ok({ ...row.value, device_role_ids: roles.map((r) => r.id) })
}

/** Every listed device role must exist. */
async function checkBundleRoles(ids: number[] | undefined): Promise<Result<void, Error>> {
	if (ids === undefined || ids.length === 0) {
		return Result.ok(undefined)
	}
	const found = await getDb()
		.select({ id: device_roles.id })
		.from(device_roles)
		.where(inArray(device_roles.id, ids))
	return found.length === ids.length
		? Result.ok(undefined)
		: Result.err(new NotFoundError('Device role not found'))
}

/**
 * Makes `ids` the device roles that set bundle `bundleId`: listed roles move
 * to it (also from another bundle), roles left out lose it. Returns the
 * changed roles as `[before, after]` for the changelog (caller runs it in a
 * transaction).
 */
async function writeBundleRoles(
	bundleId: number,
	ids: number[],
): Promise<[DeviceRoleRow, DeviceRoleRow][]> {
	const affected = or(
		eq(device_roles.managed_bundle_id, bundleId),
		ids.length > 0 ? inArray(device_roles.id, ids) : undefined,
	)
	const before = await getDb()
		.select()
		.from(device_roles)
		.where(affected)
		.orderBy(asc(device_roles.id))
	const wanted = new Set(ids)
	const pairs: [DeviceRoleRow, DeviceRoleRow][] = []
	for (const role of before) {
		const next = wanted.has(role.id) ? bundleId : null
		if (role.managed_bundle_id !== next) {
			pairs.push([role, { ...role, managed_bundle_id: next }])
		}
	}
	const added = pairs.filter(([, after]) => after.managed_bundle_id === bundleId)
	const removed = pairs.filter(([, after]) => after.managed_bundle_id === null)
	if (added.length > 0) {
		await getDb()
			.update(device_roles)
			.set({ managed_bundle_id: bundleId })
			.where(
				inArray(
					device_roles.id,
					added.map(([role]) => role.id),
				),
			)
	}
	if (removed.length > 0) {
		await getDb()
			.update(device_roles)
			.set({ managed_bundle_id: null })
			.where(
				inArray(
					device_roles.id,
					removed.map(([role]) => role.id),
				),
			)
	}
	return pairs
}

export async function createManagedBundle(
	input: ManagedBundleCreate,
): Promise<Result<ManagedBundleRow, Error>> {
	if (await isTaken(managed_bundles, eq(managed_bundles.name, input.name))) {
		return Result.err(new DuplicateError(MANAGED_BUNDLE_NAME_IN_USE))
	}
	const checked = await checkBundleRoles(input.device_role_ids)
	if (Result.isError(checked)) {
		return checked
	}
	const row: Omit<ManagedBundleTableRow, 'id'> = {
		name: input.name,
		description: input.description ?? null,
		billing_metrics: input.billing_metrics,
	}
	const written = await tryWrite(
		() =>
			withTransaction(async () => {
				const newId = insertedId(
					await getDb()
						.insert(managed_bundles)
						.values(row)
						.returning({ id: managed_bundles.id }),
				)
				const roles = await writeBundleRoles(newId, input.device_role_ids)
				const created = await logCreate('managed_bundle', await getManagedBundle(newId))
				await logUpdates('device_role', roles)
				return created
			}),
		MANAGED_BUNDLE_NAME_IN_USE,
	)
	return Result.isError(written) ? written : written.value
}

export async function updateManagedBundle(
	id: number,
	input: ManagedBundleUpdate,
): Promise<Result<ManagedBundleRow, Error>> {
	const current = await getManagedBundle(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(managed_bundles, eq(managed_bundles.name, input.name), id))
	) {
		return Result.err(new DuplicateError(MANAGED_BUNDLE_NAME_IN_USE))
	}
	const roleIds = input.device_role_ids
	const checked = await checkBundleRoles(roleIds)
	if (Result.isError(checked)) {
		return checked
	}
	const patch = pickDefined(input, ['name', 'description', 'billing_metrics'])
	const written = await tryWrite(
		() =>
			withTransaction(async () => {
				if (!isPatchEmpty(patch)) {
					await getDb()
						.update(managed_bundles)
						.set(patch)
						.where(eq(managed_bundles.id, id))
				}
				const roles = roleIds === undefined ? [] : await writeBundleRoles(id, roleIds)
				const updated = await logUpdate(
					'managed_bundle',
					current.value,
					await getManagedBundle(id),
				)
				await logUpdates('device_role', roles)
				return updated
			}),
		MANAGED_BUNDLE_NAME_IN_USE,
	)
	return Result.isError(written) ? written : written.value
}

export async function deleteManagedBundle(id: number): Promise<Result<ManagedBundleRow, Error>> {
	const current = await getManagedBundle(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			device_roles,
			eq(device_roles.managed_bundle_id, id),
			'Managed bundle is assigned to device roles; change them first',
		],
		[
			tenant_bundles,
			eq(tenant_bundles.managed_bundle_id, id),
			'Managed bundle is contracted by tenants; change them first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() =>
		getDb().delete(managed_bundles).where(eq(managed_bundles.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('managed_bundle', current.value)
}
