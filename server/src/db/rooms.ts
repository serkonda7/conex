/** What is in a room (a location and those below it), for the room one-pager. */
import { and, asc, eq, inArray, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { device_roles, devices, interfaces, locations, racks, shelves } from '../schema'
import { getDb } from './connection'
import { scopeCondition } from './list'

/** Names of the locations among `ids` the requester may see, by id. */
export async function locationNamesOf(
	ids: number[],
	scope: readonly number[] | undefined,
): Promise<Map<number, string>> {
	if (ids.length === 0) {
		return new Map()
	}
	const rows = await getDb()
		.select({ id: locations.id, name: locations.name })
		.from(locations)
		.where(and(inArray(locations.id, ids), scopeCondition(locations.tenant_id, scope)))
	return new Map(rows.map((row) => [row.id, row.name]))
}

/** Desks among `ids`, by name. */
export function listRoomDesks(
	ids: number[],
	scope: readonly number[] | undefined,
): Promise<{ id: number; name: string }[]> {
	return getDb()
		.select({ id: locations.id, name: locations.name })
		.from(locations)
		.where(
			and(
				inArray(locations.id, ids),
				eq(locations.type, 'desk'),
				scopeCondition(locations.tenant_id, scope),
			),
		)
		.orderBy(asc(locations.name), asc(locations.id))
}

/** Racks in the locations `ids`, by name. */
export function listRoomRacks(
	ids: number[],
	scope: readonly number[] | undefined,
): Promise<{ id: number; name: string }[]> {
	return getDb()
		.select({ id: racks.id, name: racks.name })
		.from(racks)
		.where(and(inArray(racks.location_id, ids), scopeCondition(racks.tenant_id, scope)))
		.orderBy(asc(racks.name), asc(racks.id))
}

export interface RoomDeviceRow {
	id: number
	name: string
	tenant_id: number | null
	role_name: string
	rack_id: number | null
	rack_name: string | null
	position_u: number | null
	shelf_position_u: number | null
	ports: { name: string; ip_addresses: string[] }[]
}

/** Devices in the locations `ids` or in the racks `rackIds`, by rack and name. */
export async function listRoomDevices(ids: number[], rackIds: number[]): Promise<RoomDeviceRow[]> {
	const shelfRack = alias(shelves, 'room_shelf')
	const rows = await getDb()
		.select({
			id: devices.id,
			name: devices.name,
			tenant_id: devices.tenant_id,
			role_name: device_roles.name,
			rack_id: devices.rack_id,
			rack_name: racks.name,
			position_u: devices.position_u,
			shelf_position_u: shelfRack.position_u,
		})
		.from(devices)
		.innerJoin(device_roles, eq(device_roles.id, devices.device_role_id))
		.leftJoin(racks, eq(racks.id, devices.rack_id))
		.leftJoin(shelfRack, eq(shelfRack.id, devices.shelf_id))
		.where(
			or(
				inArray(devices.location_id, ids),
				rackIds.length > 0 ? inArray(devices.rack_id, rackIds) : undefined,
			),
		)
		.orderBy(asc(racks.name), asc(devices.name), asc(devices.id))
	if (rows.length === 0) {
		return []
	}
	const ports = await getDb()
		.select({
			device_id: interfaces.device_id,
			name: interfaces.name,
			ip_addresses: interfaces.ip_addresses,
		})
		.from(interfaces)
		.where(
			inArray(
				interfaces.device_id,
				rows.map((row) => row.id),
			),
		)
		.orderBy(asc(interfaces.id))
	const byDevice = Map.groupBy(ports, (port) => port.device_id)
	return rows.map((row) => ({ ...row, ports: byDevice.get(row.id) ?? [] }))
}

/** Outlets (single-position rear ports) ending in the locations `ids`, by panel. */
export function listRoomOutlets(
	ids: number[],
	scope: readonly number[] | undefined,
): Promise<{ id: number; device_id: number; device_name: string }[]> {
	return getDb()
		.select({ id: interfaces.id, device_id: devices.id, device_name: devices.name })
		.from(interfaces)
		.innerJoin(devices, eq(devices.id, interfaces.device_id))
		.where(
			and(
				inArray(interfaces.location_id, ids),
				eq(interfaces.side, 'rear'),
				eq(interfaces.positions, 1),
				scopeCondition(devices.tenant_id, scope),
			),
		)
		.orderBy(asc(devices.name), asc(devices.id), asc(interfaces.id))
}
