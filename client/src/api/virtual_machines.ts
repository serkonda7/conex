/**
 * Virtual machine API wrappers: typed virtual-machines calls over the hono
 * RPC client. Listing goes through `fetch_device_list` (devices and VMs in
 * one list). Errors surface as `Result.err` with the server's `{ error }`
 * message.
 */
import type { Result } from 'better-result'
import type { VirtualMachineRow } from 'server/src/db/virtual_machines'
import type {
	DeviceStatus,
	VirtualMachineCreate,
	VirtualMachineUpdate,
	VmInterfaceCreate,
	VmInterfaceJson,
	VmInterfaceUpdate,
} from 'shared/src/types'
import { by_id, client, failed, to_result } from './client'

export type { VirtualMachineRow }

export async function fetch_virtual_machine(id: number): Promise<Result<VirtualMachineRow, Error>> {
	const res = await client['virtual-machines'][':id'].$get(by_id(id))
	return to_result<VirtualMachineRow>(res, failed.load('noun.virtualMachine'))
}

/**
 * VM create body. `status` stays optional here even though the shared
 * output type marks it required: the server defaults it to `active`.
 */
export type VirtualMachineCreateInput = Omit<VirtualMachineCreate, 'status'> & {
	status?: DeviceStatus
}

export async function create_virtual_machine(
	input: VirtualMachineCreateInput,
): Promise<Result<VirtualMachineRow, Error>> {
	const res = await client['virtual-machines'].$post({ json: input })
	return to_result<VirtualMachineRow>(res, failed.create('noun.virtualMachine'))
}

export async function update_virtual_machine(
	id: number,
	patch: VirtualMachineUpdate,
): Promise<Result<VirtualMachineRow, Error>> {
	const res = await client['virtual-machines'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<VirtualMachineRow>(res, failed.update('noun.virtualMachine'))
}

export async function delete_virtual_machine(id: number): Promise<Result<unknown, Error>> {
	const res = await client['virtual-machines'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.virtualMachine'))
}

// ---------------------------------------------------------------------------
// Network ports (MAC / IP) of a virtual machine
// ---------------------------------------------------------------------------

export type { VmInterfaceJson }

const vm_interface_params = (
	vmId: number,
	ifaceId: number,
): { param: { id: string; ifaceId: string } } => ({
	param: { id: String(vmId), ifaceId: String(ifaceId) },
})

export async function fetch_vm_interfaces(vmId: number): Promise<Result<VmInterfaceJson[], Error>> {
	const res = await client['virtual-machines'][':id'].interfaces.$get(by_id(vmId))
	return to_result<VmInterfaceJson[]>(res, failed.list('noun.vmInterface'))
}

export async function create_vm_interface(
	vmId: number,
	input: VmInterfaceCreate,
): Promise<Result<VmInterfaceJson, Error>> {
	const res = await client['virtual-machines'][':id'].interfaces.$post({
		...by_id(vmId),
		json: input,
	})
	return to_result<VmInterfaceJson>(res, failed.create('noun.vmInterface'))
}

export async function update_vm_interface(
	vmId: number,
	ifaceId: number,
	patch: VmInterfaceUpdate,
): Promise<Result<VmInterfaceJson, Error>> {
	const res = await client['virtual-machines'][':id'].interfaces[':ifaceId'].$patch({
		...vm_interface_params(vmId, ifaceId),
		json: patch,
	})
	return to_result<VmInterfaceJson>(res, failed.update('noun.vmInterface'))
}

export async function delete_vm_interface(
	vmId: number,
	ifaceId: number,
): Promise<Result<unknown, Error>> {
	const res = await client['virtual-machines'][':id'].interfaces[':ifaceId'].$delete(
		vm_interface_params(vmId, ifaceId),
	)
	return to_result<unknown>(res, failed.delete('noun.vmInterface'))
}
