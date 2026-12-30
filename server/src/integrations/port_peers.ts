/**
 * UniFi port connections: compares the device UniFi sees on a switch port
 * (LLDP, wired uplink or wired client, `port_neighbors`) with the far end of the port's
 * cable in conex, through patch panels and PoE injectors. A neighbor is known when its MAC
 * belongs to a conex device: a linked UniFi device (whose serial is its MAC)
 * or a device with that MAC on one of its ports. An unknown neighbor is always
 * a mismatch and can be imported (`import_neighbor.ts`). Wireless neighbors are not in `port_neighbors`. A port with
 * several wired clients (`port_client_counts`) warns of an unmanaged switch,
 * unless its conex cable already ends at a device with several ports.
 */
import { Result } from 'better-result'
import { and, eq, inArray } from 'drizzle-orm'
import type { ExternalDeviceJson, FieldComparison } from 'shared/src/schemas'
import { getDb } from '../db/connection'
import { getDeviceTrace, INJECTOR_ROLE_KEY } from '../db/trace'
import { device_roles, devices } from '../schema'
import { deviceTypeMatcher } from './import_device'
import type { LocalDeviceRow, LocalPortState } from './report'
import { localPortStates } from './report'

/** Upper-case hex without separators, as UniFi neighbors carry it. */
export function macKey(raw: string): string | null {
	const hex = raw.replace(/[^0-9a-f]/gi, '').toUpperCase()
	return hex.length === 12 ? hex : null
}

/** `AA:BB:CC:DD:EE:FF` form of a neighbor MAC, for display. */
export function macLabel(key: string): string {
	return (key.match(/../g) ?? [key]).join(':')
}

/** A linked switch whose ports are compared. */
export interface PortPeerSource {
	device: LocalDeviceRow
	external: ExternalDeviceJson
}

/** End of a conex port's cable: the far device and port, null when uncabled or open. */
interface CableEnd {
	device_id: number
	device_name: string
	interface_id: number
	interface_name: string
}

/** Far ends of the cabled ports of `deviceId`, by local interface id (patch panels passed). */
async function cableEnds(deviceId: number): Promise<Map<number, CableEnd | null>> {
	const out = new Map<number, CableEnd | null>()
	const trace = await getDeviceTrace(deviceId, 1)
	if (Result.isError(trace)) {
		return out
	}
	for (const link of trace.value.links) {
		out.set(link.local_interface.id, {
			device_id: link.peer_device.id,
			device_name: link.peer_device.name,
			interface_id: link.peer_interface.id,
			interface_name: link.peer_interface.name,
		})
	}
	// A port cabled to a patch panel ends where the panel's circuit ends.
	for (const e2e of trace.value.end_to_end) {
		out.set(
			e2e.local_interface_id,
			e2e.end_device && e2e.end_interface && !e2e.split
				? {
						device_id: e2e.end_device.id,
						device_name: e2e.end_device.name,
						interface_id: e2e.end_interface.id,
						interface_name: e2e.end_interface.name,
					}
				: null,
		)
	}
	return out
}

/**
 * The cable already leads to a device. An injector counts as the end only
 * while its way out is ambiguous, e.g. when the port's own output is uncabled.
 */
async function occupied(end: CableEnd | null | undefined): Promise<boolean> {
	if (!end) {
		return false
	}
	const injector = await getDb()
		.select({ id: devices.id })
		.from(devices)
		.innerJoin(device_roles, eq(device_roles.id, devices.device_role_id))
		.where(and(eq(devices.id, end.device_id), eq(device_roles.key, INJECTOR_ROLE_KEY)))
	return injector.length === 0
}

/**
 * `port_peer` comparisons per conex device of `sources`. `externalDevices`
 * and `deviceOfExternal` resolve neighbor MACs to linked devices, `locals`
 * to devices by port MAC (the last one wins); both only within `locals`. A connection between two compared switches is
 * reported once.
 */
export async function comparePortPeers(
	sources: PortPeerSource[],
	externalDevices: readonly ExternalDeviceJson[],
	deviceOfExternal: ReadonlyMap<string, number>,
	locals: readonly Pick<LocalDeviceRow, 'id' | 'macs'>[],
): Promise<Map<number, FieldComparison[]>> {
	const out = new Map<number, FieldComparison[]>()
	const withNeighbors = sources.filter(
		(s) =>
			s.external.port_neighbors !== undefined || s.external.port_client_counts !== undefined,
	)
	if (withNeighbors.length === 0) {
		return out
	}
	const deviceByMac = new Map<string, number>()
	const externalByMac = new Map<string, ExternalDeviceJson>()
	const typeOf = await deviceTypeMatcher()
	for (const local of locals) {
		for (const mac of local.macs) {
			const key = macKey(mac)
			if (key !== null) {
				deviceByMac.set(key, local.id)
			}
		}
	}
	// Linked UniFi devices win: their MAC is the one LLDP announces. Only
	// devices of the report count, so no name from another tenant shows.
	const inReport = new Set(locals.map((local) => local.id))
	for (const external of externalDevices) {
		const deviceId = deviceOfExternal.get(external.external_id)
		const key = external.serial === null ? null : macKey(external.serial)
		if (key !== null) {
			externalByMac.set(key, external)
		}
		if (deviceId !== undefined && inReport.has(deviceId) && key !== null) {
			deviceByMac.set(key, deviceId)
		}
	}
	const peerIds = new Set<number>()
	for (const { external } of withNeighbors) {
		for (const neighbor of Object.values(external.port_neighbors ?? {})) {
			const id = deviceByMac.get(neighbor.mac)
			if (id !== undefined) {
				peerIds.add(id)
			}
		}
	}
	const ports = await localPortStates([
		...new Set([...withNeighbors.map((s) => s.device.id), ...peerIds]),
	])
	const names = new Map(
		peerIds.size === 0
			? []
			: (
					await getDb()
						.select({ id: devices.id, name: devices.name })
						.from(devices)
						.where(inArray(devices.id, [...peerIds]))
				).map((row) => [row.id, row.name]),
	)
	const endsByDevice = new Map<number, ReturnType<typeof cableEnds>>()
	const endsOf = (deviceId: number): ReturnType<typeof cableEnds> => {
		const ends = endsByDevice.get(deviceId) ?? cableEnds(deviceId)
		endsByDevice.set(deviceId, ends)
		return ends
	}
	const loaded = await Promise.all(
		withNeighbors.map(async ({ device, external }) => {
			const own = ports.get(device.id) ?? []
			const ends = await endsOf(device.id)
			return {
				device,
				external,
				own,
				ends,
				several: await severalClients(external, own, ends),
			}
		}),
	)
	const reported = new Set<string>()
	for (const { device, external, own, ends, several } of loaded) {
		const fields: FieldComparison[] = []
		for (const [key, neighbor] of Object.entries(external.port_neighbors ?? {})) {
			const portNumber = Number(key)
			const port = own[portNumber - 1]
			const peerId = deviceByMac.get(neighbor.mac)
			if (!port || peerId === device.id) {
				continue
			}
			const end = ends.get(port.id) ?? null
			const local = end === null ? null : `${end.device_name}: ${end.interface_name}`
			if (peerId === undefined) {
				const mac = macLabel(neighbor.mac)
				const known = externalByMac.get(neighbor.mac)
				fields.push({
					field: 'port_peer',
					port_number: portNumber,
					peer: {
						interface_id: port.id,
						cabled: port.connected,
						peer_device_id: null,
						peer_interface_id: null,
						blocked: false,
						neighbor: {
							mac: neighbor.mac,
							name: neighbor.name,
							device_type_id: known === undefined ? null : typeOf(known),
						},
					},
					local,
					remote: neighbor.name === null ? mac : `${neighbor.name} (${mac})`,
					equal: false,
				})
				continue
			}
			const peerPorts = ports.get(peerId) ?? []
			const peerPort = peerInterface(peerPorts, neighbor.port)
			const pair = [port.id, peerPort?.id ?? `device:${peerId}`].sort().join('-')
			if (reported.has(pair)) {
				continue
			}
			reported.add(pair)
			const peerName = names.get(peerId) ?? neighbor.name ?? neighbor.mac
			const equal =
				end !== null &&
				end.device_id === peerId &&
				(peerPort === null || end.interface_id === peerPort.id)
			fields.push({
				field: 'port_peer',
				port_number: portNumber,
				peer: {
					interface_id: port.id,
					cabled: port.connected,
					peer_device_id: peerId,
					peer_interface_id: peerPort?.id ?? null,
					blocked:
						!equal &&
						((await occupied(end)) ||
							(peerPort?.connected === true &&
								(await occupied((await endsOf(peerId)).get(peerPort.id))))),
				},
				local,
				remote: peerPort === null ? peerName : `${peerName}: ${peerPort.name}`,
				equal,
			})
		}
		fields.push(...several)
		out.set(device.id, fields)
	}
	return out
}

/**
 * Warnings for ports of `external` where UniFi sees several wired clients:
 * likely an unmanaged switch. Quiet when the conex cable already ends at a
 * device with several network ports (the switch is modeled).
 */
async function severalClients(
	external: ExternalDeviceJson,
	own: LocalPortState[],
	ends: ReadonlyMap<number, CableEnd | null>,
): Promise<FieldComparison[]> {
	const counts = Object.entries(external.port_client_counts ?? {}).flatMap(([key, count]) => {
		const portNumber = Number(key)
		const port = own[portNumber - 1]
		return port ? [{ portNumber, port, count, end: ends.get(port.id) ?? null }] : []
	})
	if (counts.length === 0) {
		return []
	}
	const endPorts = await localPortStates([
		...new Set(counts.flatMap(({ end }) => (end === null ? [] : [end.device_id]))),
	])
	return counts.map(({ portNumber, port, count, end }) => ({
		field: 'port_peer',
		port_number: portNumber,
		peer: {
			interface_id: port.id,
			cabled: port.connected,
			peer_device_id: null,
			peer_interface_id: null,
			blocked: false,
			clients: count,
		},
		local: end === null ? null : `${end.device_name}: ${end.interface_name}`,
		remote: null,
		equal: end !== null && (endPorts.get(end.device_id)?.length ?? 0) > 1,
	}))
}

/**
 * conex port of the neighbor: its one-based port number, or its only
 * network port when UniFi does not say (a server or access point).
 */
export function peerInterface(ports: LocalPortState[], port: number | null): LocalPortState | null {
	if (port !== null) {
		return ports[port - 1] ?? null
	}
	return ports.length === 1 ? (ports[0] ?? null) : null
}
