/**
 * Creates a conex device for the device UniFi sees on a switch port when
 * conex does not know it (an unknown neighbor in `port_peers.ts`). It gets the
 * switch's tenant and site and the neighbor's MAC on its port, and is cabled to
 * the switch port. A neighbor that is a UniFi device of the console is linked.
 *
 * No cable is created when the switch port already has one, or when UniFi does
 * not name the neighbor's port and the device type has several: the report then
 * offers the connection.
 */
import { Result } from 'better-result'
import { eq, isNull } from 'drizzle-orm'
import type { NeighborImport } from 'shared/src/schemas'
import { connectCable } from '../db/cables'
import { withTransaction } from '../db/connection'
import { createDevice, type DeviceRow, updateInterface } from '../db/devices'
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from '../db/errors'
import { tryWrite } from '../db/list'
import { devices } from '../schema'
import { linkOf, listLinks, setLink } from './links'
import { normalizeSerial } from './match'
import { macKey, macLabel, peerInterface } from './port_peers'
import { localDevices, localPortStates } from './report'
import { readDevice, readDevices } from './snapshot'

/** Value of `result`; its error is thrown, to roll back the import. */
function unwrap<T>(result: Result<T, Error>): T {
	if (Result.isError(result)) {
		throw result.error
	}
	return result.value
}

export async function importNeighbor(
	input: NeighborImport,
	userId: number,
): Promise<Result<DeviceRow, Error>> {
	const [local] = await localDevices(eq(devices.id, input.device_id))
	const link = await linkOf('unifi', 'device', input.device_id)
	const external = link && (await readDevice('unifi', link.external_id))
	const switchPort = (await localPortStates([input.device_id])).get(input.device_id)?.[
		input.port_number - 1
	]
	if (!local || !external || !switchPort) {
		return Result.err(new NotFoundError('Switch port not found'))
	}
	const neighbor = external.port_neighbors?.[input.port_number]
	if (neighbor?.mac !== input.mac) {
		return Result.err(new ConflictError('UniFi sees another device on the port by now'))
	}
	const tenantDevices = await localDevices(
		local.tenant_id === null
			? isNull(devices.tenant_id)
			: eq(devices.tenant_id, local.tenant_id),
	)
	const existing = tenantDevices.find(
		(device) =>
			normalizeSerial(device.serial) === neighbor.mac ||
			device.macs.some((mac) => macKey(mac) === neighbor.mac),
	)
	if (existing) {
		return Result.err(new DuplicateError(`Device already exists in conex: ${existing.name}`))
	}
	// Set when the neighbor is a UniFi device of the same console itself.
	const unifiDevice = (await readDevices('unifi', [external.external_tenant_id])).find(
		(device) => device.serial !== null && macKey(device.serial) === neighbor.mac,
	)
	const unifiLinks = unifiDevice
		? [
				...(await listLinks('unifi', 'device')),
				...(await listLinks('unifi', 'virtual_machine')),
			].filter((row) => row.external_id === unifiDevice.external_id)
		: []
	if (unifiLinks.some((row) => row.state === 'linked')) {
		return Result.err(new DuplicateError(`${unifiDevice?.name} is already linked`))
	}
	return tryWrite(() =>
		withTransaction(async () => {
			const created = unwrap(
				await createDevice({
					device_type_id: input.device_type_id,
					device_role_id: input.device_role_id,
					name: input.name,
					status: unifiDevice?.active === false ? 'inactive' : 'active',
					serial: unifiDevice?.serial ?? undefined,
					tenant_id: local.tenant_id ?? undefined,
					site_id: local.site_id ?? undefined,
					employee_ids: [],
				}),
			)
			const ports = (await localPortStates([created.id])).get(created.id) ?? []
			const peerPort = peerInterface(ports, neighbor.port)
			const macPort = peerPort ?? ports[0]
			if (!macPort) {
				throw new ValidationError('The device type has no network port')
			}
			unwrap(await updateInterface(created.id, macPort.id, { mac: macLabel(neighbor.mac) }))
			const cablePort = peerPort ?? (ports.length === 1 ? macPort : null)
			if (cablePort && !switchPort.connected) {
				unwrap(
					await connectCable({
						a_interface_id: switchPort.id,
						b_interface_id: cablePort.id,
						status: 'connected',
					}),
				)
			}
			// An ignored UniFi device stays ignored.
			if (unifiDevice && unifiLinks.length === 0) {
				unwrap(
					await setLink(
						'unifi',
						{
							entity_type: 'device',
							entity_id: created.id,
							external_id: unifiDevice.external_id,
							external_tenant_id: unifiDevice.external_tenant_id,
						},
						'manual',
						userId,
					),
				)
			}
			return created
		}),
	)
}
