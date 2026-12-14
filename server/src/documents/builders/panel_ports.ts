/** The ports of a patch panel with what each side leads to, from the trace. */
import { Result } from 'better-result'
import type { PanelPortCell, PanelPortSide } from 'shared/src/documents'
import type { TracePeerDevice, TracePeerInterface } from 'shared/src/types'
import { type DevicePortJson, listInterfaces } from '../../db/devices'
import { listJacks } from '../../db/jacks'
import { locationNamesOf } from '../../db/rooms'
import { getDeviceTrace } from '../../db/trace'

export interface PanelPort {
	/** Id of the rear port. */
	rearId: number
	cell: PanelPortCell
}

const label = (device: TracePeerDevice, port: TracePeerInterface): string =>
	`${device.name} ${port.name}`

/** Cells of the panel's rear ports (and each position of a multi-position one), in port order. */
export async function panelPorts(
	deviceId: number,
	scope: readonly number[] | undefined,
): Promise<Result<PanelPort[], Error>> {
	const [ports, trace, jacks] = await Promise.all([
		listInterfaces(deviceId),
		getDeviceTrace(deviceId, 1, scope),
		listJacks(deviceId),
	])
	if (Result.isError(ports)) {
		return ports
	}
	if (Result.isError(trace)) {
		return trace
	}
	if (Result.isError(jacks)) {
		return jacks
	}
	const rears = ports.value.filter((port) => port.side === 'rear')
	const rooms = await locationNamesOf(
		rears.flatMap((port) => port.location_id ?? []),
		scope,
	)
	const jackNames = new Map(jacks.value.map((jack) => [jack.id, jack.name]))
	const peers = new Map(
		trace.value.links.map((link) => [
			link.local_interface.id,
			label(link.peer_device, link.peer_interface),
		]),
	)
	const ends = Map.groupBy(trace.value.end_to_end, (end) => end.local_interface_id)

	function side(port: DevicePortJson): PanelPortSide {
		const reached = (ends.get(port.id) ?? []).flatMap((end) =>
			end.end_device && end.end_interface ? [label(end.end_device, end.end_interface)] : [],
		)
		return {
			name: port.name,
			peer: peers.get(port.id) ?? null,
			end: reached.length > 0 ? reached.join(', ') : null,
		}
	}

	/** The port the front side's circuit ends on; `null` when it ends inside a panel. */
	function switchPort(front: DevicePortJson): string | null {
		// Without further panels the direct peer is the end.
		return ends.has(front.id) ? side(front).end : (peers.get(front.id) ?? null)
	}

	return Result.ok(
		rears.flatMap((rear, index) =>
			Array.from({ length: rear.positions }, (_, offset): PanelPort => {
				const front = ports.value.find(
					(port) =>
						port.side === 'front' &&
						port.rear_port_id === rear.id &&
						(port.rear_port_position ?? 1) === offset + 1,
				)
				return {
					rearId: rear.id,
					cell: {
						number:
							rear.positions === 1 ? `${index + 1}` : `${index + 1}/${offset + 1}`,
						front: front ? side(front) : null,
						rear: side(rear),
						jack: rear.jack_id === null ? null : (jackNames.get(rear.jack_id) ?? null),
						room:
							rear.location_id === null
								? null
								: (rooms.get(rear.location_id) ?? null),
						switch_port: front ? switchPort(front) : null,
					},
				}
			}),
		),
	)
}
