/**
 * Devices API wrappers: typed devices/interfaces calls over the hono RPC
 * client. Errors surface as `Result.err` with the server's `{ error }`
 * message.
 */
import type { Result } from 'better-result'
import type {
	DeviceDetail,
	DeviceListItem,
	DevicePortJson,
	DeviceRow,
	EmployeeRef,
	InterfaceJson,
} from 'server/src/db/devices'
import type {
	DeviceCreate,
	DeviceListQuery,
	DeviceMigrate,
	DeviceStatus,
	DeviceUpdate,
	InterfaceUpdate,
	NextDeviceIdJson,
	Page,
	PanelJackCreate,
	PanelJackJson,
	PanelJackUpdate,
	TemplateSyncApply,
	TemplateSyncPreview,
} from 'shared/src/types'
import { t } from '../i18n'
import { by_id, client, failed, fetch_all_pages, getPage, to_query, to_result } from './client'

export type {
	DeviceDetail,
	DeviceListItem,
	DevicePortJson,
	DeviceRow,
	EmployeeRef,
	InterfaceJson,
	PanelJackJson,
}

export type DeviceSort = DeviceListQuery['sort']

/** Device list rows of both kinds (physical devices and virtual machines). */
export async function fetch_device_list(
	filters?: Partial<DeviceListQuery>,
): Promise<Result<Page<DeviceListItem>, Error>> {
	return getPage<DeviceListItem>(
		filters,
		(paged) =>
			client.devices.$get({
				query: to_query({
					...filters,
					...paged,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.device'),
	)
}

/** Physical devices only (no virtual machines). */
export function fetch_devices(
	filters?: Partial<Omit<DeviceListQuery, 'kind' | 'host'>>,
): Promise<Result<Page<DeviceListDevice>, Error>> {
	return fetch_device_list({ ...filters, kind: 'device' }) as Promise<
		Result<Page<DeviceListDevice>, Error>
	>
}

/** A physical device row of the device list. */
export type DeviceListDevice = Extract<DeviceListItem, { kind: 'device' }>

/** Every device of a device type, across all list pages. */
export async function fetch_all_devices_of_type(
	deviceTypeId: number,
): Promise<Result<DeviceListDevice[], Error>> {
	const rows = await fetch_all_pages((page) =>
		fetch_device_list({ device_type: deviceTypeId, kind: 'device', ...page }),
	)
	return rows.map((items) =>
		items.filter((row): row is DeviceListDevice => row.kind === 'device'),
	)
}

/** A device with the display names of its related rows (see `getDeviceDetail`). */
export async function fetch_device(id: number): Promise<Result<DeviceDetail, Error>> {
	const res = await client.devices[':id'].$get(by_id(id))
	return to_result<DeviceDetail>(res, failed.load('noun.device'))
}

/** Id of the device holding a device ID (the target of its QR code label). */
export async function fetch_device_by_device_id(
	deviceId: string,
): Promise<Result<{ id: number }, Error>> {
	const res = await client.devices['by-device-id'][':device_id'].$get({
		param: { device_id: deviceId },
	})
	return to_result<{ id: number }>(res, failed.load('noun.device'))
}

/** Lowest free device ID from the counter on (set in the global settings). */
export async function fetch_next_device_id(): Promise<Result<NextDeviceIdJson, Error>> {
	const res = await client.devices['next-device-id'].$get()
	return to_result<NextDeviceIdJson>(res, t('device.nextDeviceIdFailed'))
}

/**
 * Device create body. `status` stays optional here even though the shared
 * output type marks it required: the server defaults it to `active`.
 */
export type DeviceCreateInput = Omit<DeviceCreate, 'status'> & {
	status?: DeviceStatus
}

export async function create_device(input: DeviceCreateInput): Promise<Result<DeviceRow, Error>> {
	const res = await client.devices.$post({ json: input })
	return to_result<DeviceRow>(res, failed.create('noun.device'))
}

export async function update_device(
	id: number,
	patch: DeviceUpdate,
): Promise<Result<DeviceRow, Error>> {
	const res = await client.devices[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<DeviceRow>(res, failed.update('noun.device'))
}

/** Two mounted devices of one rack trade places (see `DeviceSwapSchema`). */
export async function swap_devices(
	id: number,
	otherId: number,
): Promise<Result<[DeviceRow, DeviceRow], Error>> {
	const res = await client.devices[':id'].swap.$post({
		...by_id(id),
		json: { other_id: otherId },
	})
	return to_result<[DeviceRow, DeviceRow]>(res, t('elevation.swapFailed'))
}

/** Hands the device's cables, placement, assignment and VMs to `input.target_id`; returns the new device. */
export async function migrate_device(
	id: number,
	input: DeviceMigrate,
): Promise<Result<DeviceRow, Error>> {
	const res = await client.devices[':id'].migrate.$post({ ...by_id(id), json: input })
	return to_result<DeviceRow>(res, t('device.migrate.failed'))
}

/** `opts.confirm` also deletes the device's floor-plan area (see `DeleteImpactError`). */
export async function delete_device(id: number): Promise<Result<unknown, Error>> {
	const res = await client.devices[':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.device'))
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export async function fetch_interfaces(deviceId: number): Promise<Result<DevicePortJson[], Error>> {
	const res = await client.devices[':id'].interfaces.$get(by_id(deviceId))
	return to_result<DevicePortJson[]>(res, failed.list('noun.interface'))
}

/** How a device's ports differ from its device type, or from `typeId` when switching to it. */
export async function fetch_template_sync(
	id: number,
	typeId?: number,
): Promise<Result<TemplateSyncPreview, Error>> {
	const res = await client.devices[':id']['template-sync'].$get({
		...by_id(id),
		query: to_query({ device_type_id: typeId }),
	})
	return to_result<TemplateSyncPreview>(res, failed.load('noun.device'))
}

export async function apply_template_sync(
	id: number,
	input: TemplateSyncApply,
): Promise<Result<InterfaceJson[], Error>> {
	const res = await client.devices[':id']['template-sync'].$post({ ...by_id(id), json: input })
	return to_result<InterfaceJson[]>(res, failed.update('noun.device'))
}

export async function update_interface(
	deviceId: number,
	ifaceId: number,
	input: InterfaceUpdate,
): Promise<Result<InterfaceJson, Error>> {
	const res = await client.devices[':id'].interfaces[':ifaceId'].$patch({
		param: { id: String(deviceId), ifaceId: String(ifaceId) },
		json: input,
	})
	return to_result<InterfaceJson>(res, failed.update('noun.interface'))
}

// ---------------------------------------------------------------------------
// Jacks (outlets of a patch panel grouped behind one faceplate)
// ---------------------------------------------------------------------------

export async function fetch_jacks(deviceId: number): Promise<Result<PanelJackJson[], Error>> {
	const res = await client.devices[':id'].jacks.$get(by_id(deviceId))
	return to_result<PanelJackJson[]>(res, failed.list('noun.jack'))
}

export async function create_jack(
	deviceId: number,
	input: PanelJackCreate,
): Promise<Result<PanelJackJson, Error>> {
	const res = await client.devices[':id'].jacks.$post({ ...by_id(deviceId), json: input })
	return to_result<PanelJackJson>(res, failed.create('noun.jack'))
}

export async function update_jack(
	deviceId: number,
	jackId: number,
	input: PanelJackUpdate,
): Promise<Result<PanelJackJson, Error>> {
	const res = await client.devices[':id'].jacks[':jackId'].$patch({
		param: { id: String(deviceId), jackId: String(jackId) },
		json: input,
	})
	return to_result<PanelJackJson>(res, failed.update('noun.jack'))
}

export async function delete_jack(
	deviceId: number,
	jackId: number,
): Promise<Result<PanelJackJson, Error>> {
	const res = await client.devices[':id'].jacks[':jackId'].$delete({
		param: { id: String(deviceId), jackId: String(jackId) },
	})
	return to_result<PanelJackJson>(res, failed.delete('noun.jack'))
}
