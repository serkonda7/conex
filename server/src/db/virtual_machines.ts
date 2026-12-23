import { Result } from 'better-result'
import { and, asc, eq, getTableColumns, inArray, type SQL, sql } from 'drizzle-orm'
import type {
	ModuleKey,
	ObjectModules,
	VirtualMachineCreate,
	VirtualMachineUpdate,
	VmInterfaceCreate,
	VmInterfaceJson,
	VmInterfaceUpdate,
} from 'shared/src/schemas'
import { clusters, device_roles, devices, virtual_machines, vm_interfaces } from '../schema'
import { logCreate, logDelete, logUpdate, logUpdates } from './changelog'
import { getDb, withTransaction } from './connection'
import { checkDeviceRoleExists } from './device_roles'
import { checkEmployeeAssignment } from './employees'
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from './errors'
import { deleteExternalLinks } from './external_links'
import { NO_IP_CONFIG, resolveIpConfig } from './ip_config'
import {
	checkTenantExists,
	errOf,
	exists,
	findOne,
	insertedId,
	isPatchEmpty,
	pickDefined,
	tryWrite,
} from './list'
import { type ModuleOwner, modulesOf, removeObjectModule, setObjectModule } from './object_modules'

type VirtualMachineColumns = typeof virtual_machines.$inferSelect
/** A VM with its modules. */
export type VirtualMachineRow = VirtualMachineColumns & { modules: ObjectModules }

/** Columns of a `VirtualMachineRow`. */
export const virtualMachineColumns: ReturnType<typeof getTableColumns<typeof virtual_machines>> & {
	modules: SQL<ObjectModules>
} = {
	...getTableColumns(virtual_machines),
	modules: modulesOf('vm', sql`${virtual_machines}."id"`),
}

// ---------------------------------------------------------------------------
// Virtual machines: run on a host device, on a cluster (as a whole: a node
// of a cluster hosts none itself) or have no host (cloud / IaaS).
// A hosted VM carries its host's tenant (copied on create and host change,
// re-synced by `retenantHostedVms` when the host moves tenant); a client
// `tenant_id` for a hosted VM is rejected. A detached VM keeps its tenant.
// Names are unique per host or cluster; hostless VMs are unique per tenant (or among
// the hostless VMs without a tenant).
// ---------------------------------------------------------------------------

const NAME_IN_USE_ON_HOST = 'This host already runs a virtual machine with this name'
const NAME_IN_USE_ON_CLUSTER = 'This cluster already runs a virtual machine with this name'
const NAME_IN_USE_HOSTLESS = 'A virtual machine without host already uses this name'
const TENANT_FROM_HOST = 'A virtual machine on a host takes its tenant from the host'
const HOST_IN_CLUSTER = 'The host device belongs to a cluster; choose the cluster as host'
const TWO_HOSTS = 'A virtual machine runs on either a host device or a cluster'
const HOST_ROLE_CANNOT_HOST = "The host device's role cannot host virtual machines"

/** Where a VM runs: at most one id is set, none for a hostless VM. */
type VmHost = Pick<VirtualMachineColumns, 'host_device_id' | 'cluster_id'>

/**
 * Tenant of the host device or cluster, or a `NotFoundError` when it is
 * missing. A newly picked host device (`newHost`) must have a role that can
 * host VMs and be no node of a cluster; VMs already on a host stay valid when
 * its role loses the flag. Call only with a host set.
 */
async function hostTenant(host: VmHost, newHost: boolean): Promise<Result<number | null, Error>> {
	if (host.host_device_id !== null && host.cluster_id !== null) {
		return Result.err(new ValidationError(TWO_HOSTS))
	}
	if (host.cluster_id !== null) {
		const cluster = await findOne(clusters, eq(clusters.id, host.cluster_id))
		return cluster
			? Result.ok(cluster.tenant_id)
			: Result.err(new NotFoundError('Cluster not found'))
	}
	return deviceHostTenant(host.host_device_id ?? 0, newHost)
}

async function deviceHostTenant(
	hostId: number,
	newHost: boolean,
): Promise<Result<number | null, Error>> {
	const host = await findOne(devices, eq(devices.id, hostId))
	if (!host) {
		return Result.err(new NotFoundError('Host device not found'))
	}
	if (newHost) {
		if (host.cluster_id !== null) {
			return Result.err(new ValidationError(HOST_IN_CLUSTER))
		}
		const role = await findOne(device_roles, eq(device_roles.id, host.device_role_id))
		if (!role?.can_host_vms) {
			return Result.err(new ValidationError(HOST_ROLE_CANNOT_HOST))
		}
	}
	return Result.ok(host.tenant_id)
}

/** Maps a VM unique violation to the colliding name scope (host, cluster or hostless). */
function duplicateNameError(err: unknown): Error {
	// The driver error (the `cause`) names the index; drizzle's message does not.
	const violation = String(errOf(err).cause)
	return new ConflictError(
		violation.includes('virtual_machines_host_name_idx')
			? NAME_IN_USE_ON_HOST
			: violation.includes('virtual_machines_cluster_name_idx')
				? NAME_IN_USE_ON_CLUSTER
				: NAME_IN_USE_HOSTLESS,
	)
}

export async function getVirtualMachine(id: number): Promise<Result<VirtualMachineRow, Error>> {
	const [row] = await getDb()
		.select(virtualMachineColumns)
		.from(virtual_machines)
		.where(eq(virtual_machines.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Virtual machine not found'))
}

/** Whether any VM runs on the device (device delete guard). */
export function deviceHasVirtualMachines(deviceId: number): Promise<boolean> {
	return exists(virtual_machines, eq(virtual_machines.host_device_id, deviceId))
}

export async function createVirtualMachine(
	input: VirtualMachineCreate,
): Promise<Result<VirtualMachineRow, Error>> {
	const host: VmHost = {
		host_device_id: input.host_device_id ?? null,
		cluster_id: input.cluster_id ?? null,
	}
	let tenantId = input.tenant_id ?? null
	if (host.host_device_id !== null || host.cluster_id !== null) {
		if (input.tenant_id !== undefined) {
			return Result.err(new ValidationError(TENANT_FROM_HOST))
		}
		const tenant = await hostTenant(host, true)
		if (Result.isError(tenant)) {
			return tenant
		}
		tenantId = tenant.value
	}
	for (const guard of await Promise.all([
		checkTenantExists(tenantId),
		checkEmployeeAssignment(input.employee_id, tenantId),
		checkDeviceRoleExists(input.device_role_id),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const values: Omit<VirtualMachineColumns, 'id'> = {
		...host,
		device_role_id: input.device_role_id,
		status: input.status ?? 'active',
		name: input.name,
		tenant_id: tenantId,
		employee_id: input.employee_id ?? null,
		description: input.description ?? null,
	}
	const written = await tryWrite(
		() => getDb().insert(virtual_machines).values(values).returning(virtualMachineColumns),
		duplicateNameError,
	)
	if (Result.isError(written)) {
		return written
	}
	const [row] = written.value
	return await logCreate(
		'virtual_machine',
		row ? Result.ok(row) : Result.err(new NotFoundError('Virtual machine not found')),
	)
}

export async function updateVirtualMachine(
	id: number,
	input: VirtualMachineUpdate,
): Promise<Result<VirtualMachineRow, Error>> {
	const current = await getVirtualMachine(id)
	if (Result.isError(current)) {
		return current
	}
	const node = current.value
	// Setting one kind of host alone replaces the other.
	const host: VmHost = {
		host_device_id:
			input.host_device_id !== undefined
				? input.host_device_id
				: input.cluster_id != null
					? null
					: node.host_device_id,
		cluster_id:
			input.cluster_id !== undefined
				? input.cluster_id
				: input.host_device_id != null
					? null
					: node.cluster_id,
	}
	let tenantId = input.tenant_id !== undefined ? input.tenant_id : node.tenant_id
	if (host.host_device_id !== null || host.cluster_id !== null) {
		if (input.tenant_id !== undefined) {
			return Result.err(new ValidationError(TENANT_FROM_HOST))
		}
		const tenant = await hostTenant(host, host.host_device_id !== node.host_device_id)
		if (Result.isError(tenant)) {
			return tenant
		}
		tenantId = tenant.value
	}
	const tenantChanged = tenantId !== node.tenant_id
	// The old employee no longer belongs to a new tenant.
	const employeeId =
		input.employee_id !== undefined
			? input.employee_id
			: tenantChanged
				? null
				: node.employee_id
	for (const guard of await Promise.all([
		checkTenantExists(tenantChanged ? tenantId : undefined),
		checkEmployeeAssignment(employeeId, tenantId),
		checkDeviceRoleExists(input.device_role_id),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const patch: Partial<VirtualMachineColumns> = pickDefined(input, [
		'device_role_id',
		'name',
		'status',
		'description',
	])
	if (host.host_device_id !== node.host_device_id) {
		patch.host_device_id = host.host_device_id
	}
	if (host.cluster_id !== node.cluster_id) {
		patch.cluster_id = host.cluster_id
	}
	if (tenantChanged) {
		patch.tenant_id = tenantId
	}
	if (employeeId !== node.employee_id) {
		patch.employee_id = employeeId
	}
	let updated: Result<VirtualMachineRow, Error> = current
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() =>
				getDb()
					.update(virtual_machines)
					.set(patch)
					.where(eq(virtual_machines.id, id))
					.returning(virtualMachineColumns),
			duplicateNameError,
		)
		if (Result.isError(written)) {
			return written
		}
		const [row] = written.value
		updated = row ? Result.ok(row) : Result.err(new NotFoundError('Virtual machine not found'))
	}
	return await logUpdate('virtual_machine', node, updated)
}

const vmModuleOwner: ModuleOwner<VirtualMachineRow> = {
	target: 'vm',
	objectType: 'virtual_machine',
	load: getVirtualMachine,
}

/** Attaches a module to the VM or replaces its data (see `setObjectModule`). */
export function setVirtualMachineModule(
	id: number,
	key: ModuleKey,
	data: unknown,
): Promise<Result<VirtualMachineRow, Error>> {
	return setObjectModule(vmModuleOwner, id, key, data)
}

/** Detaches a module from the VM. */
export function removeVirtualMachineModule(
	id: number,
	key: ModuleKey,
): Promise<Result<VirtualMachineRow, Error>> {
	return removeObjectModule(vmModuleOwner, id, key)
}

export async function deleteVirtualMachine(id: number): Promise<Result<VirtualMachineRow, Error>> {
	const current = await getVirtualMachine(id)
	if (Result.isError(current)) {
		return current
	}
	const deleted = await tryWrite(() =>
		withTransaction(async () => {
			await deleteExternalLinks('virtual_machine', id)
			await getDb().delete(virtual_machines).where(eq(virtual_machines.id, id))
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('virtual_machine', current.value)
}

/**
 * Moves the VMs of a host to its new tenant and clears their employee (who
 * belongs to the old tenant). Runs on the caller's `getDb()`, so inside
 * `withTransaction` it commits with the host's own tenant change.
 */
export async function retenantHostedVms(hostId: number, tenantId: number | null): Promise<void> {
	const db = getDb()
	const hosted = eq(virtual_machines.host_device_id, hostId)
	const moved = await db.select(virtualMachineColumns).from(virtual_machines).where(hosted)
	if (moved.length === 0) {
		return
	}
	const updated = await db
		.update(virtual_machines)
		.set({ tenant_id: tenantId, employee_id: null })
		.where(hosted)
		.returning(virtualMachineColumns)
	const after = new Map(updated.map((vm) => [vm.id, vm]))
	await logUpdates(
		'virtual_machine',
		moved.flatMap((vm): [VirtualMachineRow, VirtualMachineRow][] => {
			const row = after.get(vm.id)
			return row ? [[vm, row]] : []
		}),
	)
}

// ---------------------------------------------------------------------------
// Network ports of a VM: name unique per VM, plus MAC / IP configuration.
// ---------------------------------------------------------------------------

const VM_INTERFACE_NAME_IN_USE = 'This virtual machine already has a network port with this name'

const vmInterfaceNotFound = (): Error => new NotFoundError('Network port not found on this VM')

async function vmInterfaceNameTaken(vmId: number, name: string): Promise<boolean> {
	return exists(vm_interfaces, and(eq(vm_interfaces.vm_id, vmId), eq(vm_interfaces.name, name)))
}

export async function listVmInterfaces(vmId: number): Promise<Result<VmInterfaceJson[], Error>> {
	const vm = await getVirtualMachine(vmId)
	if (Result.isError(vm)) {
		return vm
	}
	return Result.ok(
		await getDb()
			.select()
			.from(vm_interfaces)
			.where(eq(vm_interfaces.vm_id, vmId))
			.orderBy(asc(vm_interfaces.id)),
	)
}

/** Ports of the `vmIds` with their addresses, per VM in creation order. */
export async function listVmPorts(
	vmIds: readonly number[],
): Promise<Map<number, Pick<VmInterfaceJson, 'name' | 'ip_addresses'>[]>> {
	if (vmIds.length === 0) {
		return new Map()
	}
	const rows = await getDb()
		.select({
			vm_id: vm_interfaces.vm_id,
			name: vm_interfaces.name,
			ip_addresses: vm_interfaces.ip_addresses,
		})
		.from(vm_interfaces)
		.where(inArray(vm_interfaces.vm_id, [...vmIds]))
		.orderBy(asc(vm_interfaces.id))
	return Map.groupBy(rows, (row) => row.vm_id)
}

export async function getVmInterface(
	vmId: number,
	ifaceId: number,
): Promise<Result<VmInterfaceJson, Error>> {
	const row = await findOne(
		vm_interfaces,
		and(eq(vm_interfaces.id, ifaceId), eq(vm_interfaces.vm_id, vmId)),
	)
	return row ? Result.ok(row) : Result.err(vmInterfaceNotFound())
}

export async function addVmInterface(
	vmId: number,
	input: VmInterfaceCreate,
): Promise<Result<VmInterfaceJson, Error>> {
	const vm = await getVirtualMachine(vmId)
	if (Result.isError(vm)) {
		return vm
	}
	const ip = resolveIpConfig(NO_IP_CONFIG, input, true)
	if (Result.isError(ip)) {
		return ip
	}
	if (await vmInterfaceNameTaken(vmId, input.name)) {
		return Result.err(new DuplicateError(VM_INTERFACE_NAME_IN_USE))
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb()
					.insert(vm_interfaces)
					.values({ ...NO_IP_CONFIG, ...ip.value, vm_id: vmId, name: input.name })
					.returning({ id: vm_interfaces.id }),
			),
		VM_INTERFACE_NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('vm_interface', await getVmInterface(vmId, id.value))
}

export async function updateVmInterface(
	vmId: number,
	ifaceId: number,
	input: VmInterfaceUpdate,
): Promise<Result<VmInterfaceJson, Error>> {
	const current = await getVmInterface(vmId, ifaceId)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		input.name !== current.value.name &&
		(await vmInterfaceNameTaken(vmId, input.name))
	) {
		return Result.err(new DuplicateError(VM_INTERFACE_NAME_IN_USE))
	}
	const ip = resolveIpConfig(current.value, input, true)
	if (Result.isError(ip)) {
		return ip
	}
	const patch: Partial<VmInterfaceJson> = { ...ip.value }
	if (input.name !== undefined) {
		patch.name = input.name
	}
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(vm_interfaces).set(patch).where(eq(vm_interfaces.id, ifaceId)),
			VM_INTERFACE_NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('vm_interface', current.value, await getVmInterface(vmId, ifaceId))
}

export async function deleteVmInterface(
	vmId: number,
	ifaceId: number,
): Promise<Result<VmInterfaceJson, Error>> {
	const current = await getVmInterface(vmId, ifaceId)
	if (Result.isError(current)) {
		return current
	}
	const deleted = await tryWrite(() =>
		getDb().delete(vm_interfaces).where(eq(vm_interfaces.id, ifaceId)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('vm_interface', current.value)
}
