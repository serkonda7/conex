import { Result } from 'better-result'
import { and, asc, eq, getTableColumns, inArray, type SQL, sql } from 'drizzle-orm'
import type { ClusterCreate, ClusterListQuery, ClusterUpdate } from 'shared/src/schemas'
import { clusters, device_roles, devices, tenants, virtual_machines } from '../schema'
import { type Change, createChanges, deleteChanges, logChanges, updateChanges } from './changelog'
import { getDb, withTransaction } from './connection'
import { type DeviceRow, listDeviceRows } from './devices'
import { ConflictError, NotFoundError, ValidationError } from './errors'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	countWhere,
	exists,
	insertedId,
	isPatchEmpty,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	tenantConditions,
	tryWrite,
} from './list'
import { type VirtualMachineRow, virtualMachineColumns } from './virtual_machines'

/** A cluster with the ids of its nodes, ascending. */
export type ClusterRow = typeof clusters.$inferSelect & { node_ids: number[] }

/** A list row: the cluster with its nodes by name and its VM count. */
export type ClusterListRow = ClusterRow & { nodes: { id: number; name: string }[]; vms: number }

const NAME_IN_USE = 'The tenant already has a cluster with this name'

// The outer cluster is referenced by hand, as in `deviceEmployeeIds`.
const nodeIds: SQL<number[]> = sql<number[]>`coalesce((
	select jsonb_agg("node"."id" order by "node"."id")
	from ${devices} as "node"
	where "node"."cluster_id" = ${clusters}."id"
), '[]'::jsonb)`

const listExtras: {
	node_ids: SQL<number[]>
	nodes: SQL<{ id: number; name: string }[]>
	vms: SQL<number>
} = {
	node_ids: nodeIds,
	nodes: sql<{ id: number; name: string }[]>`coalesce((
		select jsonb_agg(
			jsonb_build_object('id', "node"."id", 'name', "node"."name")
			order by "node"."name", "node"."id"
		)
		from ${devices} as "node"
		where "node"."cluster_id" = ${clusters}."id"
	), '[]'::jsonb)`,
	vms: countWhere(virtual_machines.cluster_id, clusters.id),
}

export interface ClusterListParams extends ListParams, TenantFilterParams {
	sort: ClusterListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listClusters(params: ClusterListParams): Promise<Page<ClusterListRow>> {
	const orderColumn = {
		name: clusters.name,
		vms: listExtras.vms,
		tenant: tenants.name,
		description: clusters.description,
	}[params.sort]
	return await pageRows(
		clusters,
		and(
			searchCondition(params.search, [clusters.name, clusters.description]),
			...tenantConditions(clusters.tenant_id, params),
		),
		[orderOf(orderColumn, params.order), asc(clusters.name), asc(clusters.id)],
		params,
		listExtras,
		[[tenants, eq(tenants.id, clusters.tenant_id)]],
	)
}

/** Clusters with one of these devices as node, by name. */
export async function clustersOfDevices(ids: readonly number[]): Promise<ClusterListRow[]> {
	if (ids.length === 0) {
		return []
	}
	const db = getDb()
	return await db
		.select({ ...getTableColumns(clusters), ...listExtras })
		.from(clusters)
		.where(
			inArray(
				clusters.id,
				db
					.select({ id: devices.cluster_id })
					.from(devices)
					.where(inArray(devices.id, [...ids])),
			),
		)
		.orderBy(asc(clusters.name), asc(clusters.id))
}

export async function getCluster(id: number): Promise<Result<ClusterRow, Error>> {
	const [row] = await getDb()
		.select({ ...getTableColumns(clusters), node_ids: nodeIds })
		.from(clusters)
		.where(eq(clusters.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Cluster not found'))
}

/** Devices that join a cluster, and the VMs they host, which move onto it. */
export interface NodePlan {
	joining: DeviceRow[]
	vms: VirtualMachineRow[]
}

/**
 * Checks the devices `ids` as nodes of a cluster (`id` null: a new one). New
 * nodes must belong to its tenant, be in no other cluster and have a role
 * that can host VMs; the names of the VMs they bring along must be free.
 */
export async function planNodes(
	cluster: { id: number | null; tenant_id: number },
	ids: readonly number[],
): Promise<Result<NodePlan, Error>> {
	const rows = await listDeviceRows(ids)
	if (rows.length !== new Set(ids).size) {
		return Result.err(new NotFoundError('Device not found'))
	}
	if (rows.some((row) => row.tenant_id !== cluster.tenant_id)) {
		return Result.err(new ConflictError('A node belongs to another tenant than the cluster'))
	}
	const joining = rows.filter((row) => row.cluster_id === null || row.cluster_id !== cluster.id)
	if (joining.length === 0) {
		return Result.ok({ joining, vms: [] })
	}
	const taken = joining.find((row) => row.cluster_id !== null)
	if (taken) {
		return Result.err(
			new ConflictError(`Device "${taken.name}" already belongs to another cluster`),
		)
	}
	const db = getDb()
	const hostRoles = await db
		.select({ id: device_roles.id })
		.from(device_roles)
		.where(eq(device_roles.can_host_vms, true))
	const canHost = new Set(hostRoles.map((role) => role.id))
	const unfit = joining.find((row) => !canHost.has(row.device_role_id))
	if (unfit) {
		return Result.err(
			new ValidationError(`The role of device "${unfit.name}" cannot host virtual machines`),
		)
	}
	const vms = await db
		.select(virtualMachineColumns)
		.from(virtual_machines)
		.where(
			inArray(
				virtual_machines.host_device_id,
				joining.map((row) => row.id),
			),
		)
		.orderBy(asc(virtual_machines.id))
	const existing =
		cluster.id === null
			? []
			: await db
					.select({ name: virtual_machines.name })
					.from(virtual_machines)
					.where(eq(virtual_machines.cluster_id, cluster.id))
	const names = new Set(existing.map((vm) => vm.name))
	for (const vm of vms) {
		if (names.has(vm.name)) {
			return Result.err(
				new ConflictError(
					`The cluster would run two virtual machines named "${vm.name}"; rename or delete one first`,
				),
			)
		}
		names.add(vm.name)
	}
	return Result.ok({ joining, vms })
}

/** Writes a checked plan. Runs on the caller's `getDb()` (its transaction). */
async function joinNodes(clusterId: number, plan: NodePlan): Promise<void> {
	const db = getDb()
	if (plan.joining.length > 0) {
		await db
			.update(devices)
			.set({ cluster_id: clusterId })
			.where(
				inArray(
					devices.id,
					plan.joining.map((row) => row.id),
				),
			)
	}
	if (plan.vms.length > 0) {
		await db
			.update(virtual_machines)
			.set({ host_device_id: null, cluster_id: clusterId })
			.where(
				inArray(
					virtual_machines.id,
					plan.vms.map((vm) => vm.id),
				),
			)
	}
}

/** Changelog entries of the nodes that join and leave and of the VMs moved along. */
function nodeChanges(clusterId: number, plan: NodePlan, leaving: DeviceRow[]): Change[] {
	return [
		...updateChanges('device', [
			...plan.joining.map((row): [DeviceRow, DeviceRow] => [
				row,
				{ ...row, cluster_id: clusterId },
			]),
			...leaving.map((row): [DeviceRow, DeviceRow] => [row, { ...row, cluster_id: null }]),
		]),
		...updateChanges(
			'virtual_machine',
			plan.vms.map((vm): [VirtualMachineRow, VirtualMachineRow] => [
				vm,
				{ ...vm, host_device_id: null, cluster_id: clusterId },
			]),
		),
	]
}

export async function createCluster(
	input: Omit<ClusterCreate, 'tenant_id'> & { tenant_id?: number | null },
): Promise<Result<ClusterRow, Error>> {
	const tenantId = input.tenant_id
	if (tenantId === undefined || tenantId === null) {
		return Result.err(new ValidationError('A cluster needs a tenant'))
	}
	const tenant = await checkExists(tenants, tenantId, 'Tenant not found')
	if (Result.isError(tenant)) {
		return tenant
	}
	const plan = await planNodes({ id: null, tenant_id: tenantId }, input.node_ids)
	if (Result.isError(plan)) {
		return plan
	}
	const id = await tryWrite(
		() =>
			withTransaction(async () => {
				const clusterId = insertedId(
					await getDb()
						.insert(clusters)
						.values({
							tenant_id: tenantId,
							name: input.name,
							description: input.description ?? null,
							comments: input.comments ?? null,
						})
						.returning({ id: clusters.id }),
				)
				await joinNodes(clusterId, plan.value)
				return clusterId
			}),
		NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	const created = await getCluster(id.value)
	if (Result.isOk(created)) {
		await logChanges([
			...createChanges('cluster', [created.value]),
			...nodeChanges(id.value, plan.value, []),
		])
	}
	return created
}

/** `node_ids` replaces the nodes. VMs stay on the cluster when a node leaves. */
export async function updateCluster(
	id: number,
	input: ClusterUpdate,
): Promise<Result<ClusterRow, Error>> {
	const current = await getCluster(id)
	if (Result.isError(current)) {
		return current
	}
	const before = current.value
	const nodes = input.node_ids ?? before.node_ids
	const plan = await planNodes(before, nodes)
	if (Result.isError(plan)) {
		return plan
	}
	const leaving = await listDeviceRows(before.node_ids.filter((node) => !nodes.includes(node)))
	const patch = pickDefined(input, ['name', 'description', 'comments'])
	const written = await tryWrite(
		() =>
			withTransaction(async () => {
				if (!isPatchEmpty(patch)) {
					await getDb().update(clusters).set(patch).where(eq(clusters.id, id))
				}
				if (leaving.length > 0) {
					await getDb()
						.update(devices)
						.set({ cluster_id: null })
						.where(
							inArray(
								devices.id,
								leaving.map((row) => row.id),
							),
						)
				}
				await joinNodes(id, plan.value)
			}),
		NAME_IN_USE,
	)
	if (Result.isError(written)) {
		return written
	}
	const after = await getCluster(id)
	if (Result.isOk(after)) {
		await logChanges([
			...updateChanges('cluster', [[before, after.value] as [ClusterRow, ClusterRow]]),
			...nodeChanges(id, plan.value, leaving),
		])
	}
	return after
}

/** Blocked while VMs run on the cluster; its nodes become standalone devices. */
export async function deleteCluster(id: number): Promise<Result<ClusterRow, Error>> {
	const current = await getCluster(id)
	if (Result.isError(current)) {
		return current
	}
	if (await exists(virtual_machines, eq(virtual_machines.cluster_id, id))) {
		return Result.err(
			new ConflictError('Cluster still runs virtual machines; move or delete them first'),
		)
	}
	const nodes = await listDeviceRows(current.value.node_ids)
	const deleted = await tryWrite(() =>
		withTransaction(async () => {
			await getDb()
				.update(devices)
				.set({ cluster_id: null })
				.where(eq(devices.cluster_id, id))
			await getDb().delete(clusters).where(eq(clusters.id, id))
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	await logChanges([
		...deleteChanges('cluster', [current.value]),
		...nodeChanges(id, { joining: [], vms: [] }, nodes),
	])
	return current
}
