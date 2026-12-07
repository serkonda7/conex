import { Result } from 'better-result'
import { and, count, eq, getTableColumns, inArray, type SQL, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import type { DeviceRoleCreate, DeviceRoleListQuery, DeviceRoleUpdate } from 'shared/src/schemas'
import { device_roles, device_types, devices, virtual_machines } from '../schema'
import {
	buildChildrenMap,
	buildParentMap,
	createsCycle,
	sortHierarchically,
	subtreeIds,
	withTreeLinks,
} from '../services/hierarchy'
import { ruleDependent } from './bundle_rules'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from './errors'
import type { ListParams, Page } from './list'
import {
	checkExists,
	checkNoDependents,
	countWhere,
	insertedId,
	isPatchEmpty,
	isTaken,
	offsetOf,
	pageOf,
	pickDefined,
	searchCondition,
	subquery,
	tryWrite,
	wireFlag,
} from './list'

/** `can_host_vms` is 0/1 on the wire. */
export type DeviceRoleRow = Omit<typeof device_roles.$inferSelect, 'can_host_vms'> & {
	can_host_vms: number
}
/**
 * `device_type_count`: device types with the role as their default role.
 * `child_count` and `ancestor_ids` (root first) refer to the filtered tree,
 * so the client can collapse rows across pages.
 */
export type DeviceRoleListRow = DeviceRoleRow & {
	device_count: number
	device_type_count: number
	depth: number
	child_count: number
	ancestor_ids: number[]
}

// ---------------------------------------------------------------------------
// Device roles (NetBox-style functional roles: `Server`, `Switch`, …).
// Shared catalog data (no tenant column): readable by every authenticated
// user, writable only by global editors/admins. Every device carries exactly
// one role, so delete is blocked while devices reference the role.
// Built-in roles (`key` set, see `DEVICE_ROLE_KEYS`) keep their name and
// cannot be deleted; only their description, icon, parent and VM hosting
// flag are editable. Delete is also blocked while managed-bundle rules
// reference the role.
// Roles nest (NetBox 4.3-style): `parent_id` forms a tree without a depth
// cap, and filtering devices by a role includes its descendant roles.
// ---------------------------------------------------------------------------

const NAME_IN_USE = 'Device role name is already in use'

/** Columns of a `DeviceRoleRow`. */
const deviceRoleColumns: Omit<
	ReturnType<typeof getTableColumns<typeof device_roles>>,
	'can_host_vms'
> & { can_host_vms: SQL<number> } = {
	...getTableColumns(device_roles),
	can_host_vms: wireFlag(device_roles.can_host_vms),
}

export interface DeviceRoleListParams extends ListParams {
	parent?: number
	can_host_vms?: boolean
	sort: DeviceRoleListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listDeviceRoles(
	params: DeviceRoleListParams,
): Promise<Page<DeviceRoleListRow>> {
	const where = and(
		searchCondition(params.search, [device_roles.name, device_roles.description]),
		params.parent ? eq(device_roles.parent_id, params.parent) : undefined,
		params.can_host_vms !== undefined
			? eq(device_roles.can_host_vms, params.can_host_vms)
			: undefined,
	)
	const matching = await getDb().select(deviceRoleColumns).from(device_roles).where(where)
	const ordered = sortHierarchically(matching, params.sort, params.order)
	const linked = withTreeLinks(ordered)
	const offset = offsetOf(params)
	const items = linked.slice(offset, offset + params.limit)
	const ids = items.map((r) => r.id)
	const counts = new Map(
		(ids.length === 0
			? []
			: await getDb()
					.select({
						id: device_roles.id,
						devices: countWhere(devices.device_role_id, device_roles.id),
						vms: countWhere(virtual_machines.device_role_id, device_roles.id),
						types: countWhere(device_types.default_device_role_id, device_roles.id),
					})
					.from(device_roles)
					.where(inArray(device_roles.id, ids))
		).map((r) => [r.id, r]),
	)
	return pageOf(
		items.map((r) => {
			const n = counts.get(r.id)
			return {
				...r,
				device_count: (n?.devices ?? 0) + (n?.vms ?? 0),
				device_type_count: n?.types ?? 0,
			}
		}),
		matching.length,
		params,
	)
}

async function getDeviceRole(id: number): Promise<Result<DeviceRoleRow, Error>> {
	const [row] = await getDb()
		.select(deviceRoleColumns)
		.from(device_roles)
		.where(eq(device_roles.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Device role not found'))
}

/**
 * Device role detail: `child_count` counts direct child roles; device type and
 * device (incl. VM) counts cover the role's subtree, like the `role` filters of
 * the device type and device lists.
 */
export type DeviceRoleDetail = DeviceRoleRow & {
	child_count: number
	device_type_count: number
	device_count: number
}

/** The device role with its counts, for the detail page. */
export async function getDeviceRoleDetail(id: number): Promise<Result<DeviceRoleDetail, Error>> {
	const tree = await roleTree()
	if (!tree.some((r) => r.id === id)) {
		return Result.err(new NotFoundError('Device role not found'))
	}
	const ids = subtreeIds(id, buildChildrenMap(tree))
	const countIn = (column: PgColumn): SQL<number> =>
		sql<number>`(${subquery.select({ n: count() }).from(column.table).where(inArray(column, ids))})`.mapWith(
			Number,
		)
	const [row] = await getDb()
		.select({
			...deviceRoleColumns,
			child_count: countWhere(device_roles.parent_id, sql`${id}`),
			device_type_count: countIn(device_types.default_device_role_id),
			device_count: countIn(devices.device_role_id),
			vm_count: countIn(virtual_machines.device_role_id),
		})
		.from(device_roles)
		.where(eq(device_roles.id, id))
		.limit(1)
	if (!row) {
		return Result.err(new NotFoundError('Device role not found'))
	}
	const { vm_count, ...role } = row
	return Result.ok({ ...role, device_count: role.device_count + vm_count })
}

export function checkDeviceRoleExists(
	roleId: number | null | undefined,
): Promise<Result<undefined, Error>> {
	return checkExists(device_roles, roleId, 'Device role not found')
}

/** Parent links of every device role, for cycle checks and subtree walks. */
function roleTree(): Promise<{ id: number; parent_id: number | null }[]> {
	return getDb()
		.select({ id: device_roles.id, parent_id: device_roles.parent_id })
		.from(device_roles)
}

/**
 * Ids of the roles and all their descendant roles, so a role filter matches
 * devices of child roles too. Reads the role tree once for all of them.
 */
export async function deviceRoleSubtrees(roleIds: readonly number[]): Promise<number[]> {
	const children = buildChildrenMap(await roleTree())
	return [...new Set(roleIds.flatMap((id) => subtreeIds(id, children)))]
}

/**
 * Validates placing a role under `parentId`: the parent must exist and, when
 * moving an existing role (`nodeId`), must not be the role itself or one of
 * its descendants.
 */
async function checkDeviceRoleParent(
	parentId: number,
	nodeId?: number,
): Promise<Result<undefined, Error>> {
	const parents = buildParentMap(await roleTree())
	if (!parents.has(parentId)) {
		return Result.err(new NotFoundError('Parent device role not found'))
	}
	if (nodeId !== undefined && (parentId === nodeId || createsCycle(nodeId, parentId, parents))) {
		return Result.err(
			new ConflictError('Cannot set a device role as its own parent or descendant'),
		)
	}
	return Result.ok(undefined)
}

export async function createDeviceRole(
	input: DeviceRoleCreate,
): Promise<Result<DeviceRoleRow, Error>> {
	if (await isTaken(device_roles, eq(device_roles.name, input.name))) {
		return Result.err(new DuplicateError(NAME_IN_USE))
	}
	const parentId = input.parent_id ?? null
	if (parentId !== null) {
		const parent = await checkDeviceRoleParent(parentId)
		if (Result.isError(parent)) {
			return parent
		}
	}
	const row: Omit<typeof device_roles.$inferSelect, 'id'> = {
		parent_id: parentId,
		name: input.name,
		description: input.description ?? null,
		icon: input.icon ?? null,
		assignment: input.assignment ?? null,
		can_host_vms: input.can_host_vms,
		key: null,
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb().insert(device_roles).values(row).returning({ id: device_roles.id }),
			),
		NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('device_role', await getDeviceRole(id.value))
}

export async function updateDeviceRole(
	id: number,
	input: DeviceRoleUpdate,
): Promise<Result<DeviceRoleRow, Error>> {
	const current = await getDeviceRole(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(device_roles, eq(device_roles.name, input.name), id))
	) {
		return Result.err(new DuplicateError(NAME_IN_USE))
	}
	if (
		current.value.key !== null &&
		input.name !== undefined &&
		input.name !== current.value.name
	) {
		return Result.err(new ValidationError('Built-in device roles cannot be renamed'))
	}
	if (input.parent_id != null) {
		const parent = await checkDeviceRoleParent(input.parent_id, id)
		if (Result.isError(parent)) {
			return parent
		}
	}
	const patch = pickDefined(input, [
		'name',
		'parent_id',
		'description',
		'icon',
		'assignment',
		'can_host_vms',
	])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(device_roles).set(patch).where(eq(device_roles.id, id)),
			NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('device_role', current.value, await getDeviceRole(id))
}

export async function deleteDeviceRole(id: number): Promise<Result<DeviceRoleRow, Error>> {
	const current = await getDeviceRole(id)
	if (Result.isError(current)) {
		return current
	}
	if (current.value.key !== null) {
		return Result.err(new ConflictError('Built-in device roles cannot be deleted'))
	}
	const blocked = await checkNoDependents([
		[
			device_roles,
			eq(device_roles.parent_id, id),
			'Device role still has child roles; move or delete them first',
		],
		[
			devices,
			eq(devices.device_role_id, id),
			'Device role still has devices or virtual machines; move or delete them first',
		],
		[
			virtual_machines,
			eq(virtual_machines.device_role_id, id),
			'Device role still has devices or virtual machines; move or delete them first',
		],
		ruleDependent(
			'device_role',
			id,
			'Device role is used in managed bundle rules; change them first',
		),
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() =>
		getDb().delete(device_roles).where(eq(device_roles.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('device_role', current.value)
}
