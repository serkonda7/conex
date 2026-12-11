/**
 * Module API wrappers (`shared/src/modules.ts`): attaching, changing and
 * detaching a module on a device or VM. Errors surface as `Result.err` with the server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { DeviceRow } from 'server/src/db/devices'
import type { VirtualMachineRow } from 'server/src/db/virtual_machines'
import type { ModuleData, ModuleKey, ModuleTarget } from 'shared/src/types'
import { by_id, client, failed, to_result } from './client'

/** Route params of a module of the object with `id`. */
function params(id: number, key: ModuleKey): { param: { id: string; module: ModuleKey } } {
	return { param: { ...by_id(id).param, module: key } }
}

/** Attaches `key` to the device or VM, or replaces its data. */
export async function set_object_module(
	target: ModuleTarget,
	id: number,
	key: ModuleKey,
	data: ModuleData,
): Promise<Result<DeviceRow | VirtualMachineRow, Error>> {
	const res =
		target === 'vm'
			? await client['virtual-machines'][':id'].modules[':module'].$put({
					...params(id, key),
					json: data,
				})
			: await client.devices[':id'].modules[':module'].$put({
					...params(id, key),
					json: data,
				})
	return to_result<DeviceRow | VirtualMachineRow>(
		res,
		failed.update(target === 'vm' ? 'noun.virtualMachine' : 'noun.device'),
	)
}

/** Detaches `key` from the device or VM. */
export async function remove_object_module(
	target: ModuleTarget,
	id: number,
	key: ModuleKey,
): Promise<Result<DeviceRow | VirtualMachineRow, Error>> {
	const res =
		target === 'vm'
			? await client['virtual-machines'][':id'].modules[':module'].$delete(params(id, key))
			: await client.devices[':id'].modules[':module'].$delete(params(id, key))
	return to_result<DeviceRow | VirtualMachineRow>(
		res,
		failed.update(target === 'vm' ? 'noun.virtualMachine' : 'noun.device'),
	)
}
