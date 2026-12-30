/**
 * Plans the cables between a port and a peer device, optionally through
 * patch panels and PoE injectors. Cabling that exists is followed from both
 * ends to where it is open, so only the missing cables are planned. The pass
 * rules mirror the server's traces (`server/src/db/trace.ts`).
 */
import { Result } from 'better-result'
import { OTHER_PORT_KINDS, portKindsCompatible, portsCompatible } from 'shared/src/ports'
import type { TraceLink } from 'shared/src/types'
import { type CableCreateInput, fetch_trace } from '../../api/cables'
import { type DevicePortJson, fetch_device, fetch_interfaces } from '../../api/devices'
import { t } from '../../i18n'

/** Bound on devices passed (guards cabling loops). */
const MAX_PASSES = 32

export interface PathDevice {
	id: number
	name: string
	injector: boolean
	ports: DevicePortJson[]
	/** Visible cables by local port id. */
	links: Map<number, TraceLink>
}

/** One patch panel or PoE injector on the way, seen from the start port. */
export interface PathPass {
	device: PathDevice
	/** Null while not picked, like `out`. */
	in: DevicePortJson | null
	out: DevicePortJson | null
	/** Several ways on from port `arrival_id`: the user picks one of `ports`. */
	pick: { arrival_id: number; ports: DevicePortJson[]; port_id: number | null } | null
}

/** A panel or injector added by the user, with the port the path enters by. */
export interface PathStop {
	device_id: number
	name: string
	port_id: number | null
}

export interface PathInput {
	device_id: number
	port_id: number
	stops: readonly PathStop[]
	/** Picked way out by arrival port id (see `PathPass.pick`). */
	exits: Readonly<Record<number, number>>
	peer_device_id: number
	peer_port_id: number | null
}

export interface PathPlan {
	start: { device: PathDevice; port: DevicePortJson }
	/** Existing cabling behind the start port. */
	start_passes: PathPass[]
	stops: {
		/** Ports the path can enter by. */
		ports: DevicePortJson[]
		/** The stop itself, then what existing cabling adds behind it. */
		passes: PathPass[]
	}[]
	/** Existing cabling behind the peer port, in the direction of the path. */
	end_passes: PathPass[]
	peer: PathDevice
	/** The given peer port, or the only one that fits. */
	peer_port: DevicePortJson | null
	/** Ports of the peer that can be picked. */
	peer_ports: DevicePortJson[]
	/** Open port the path goes on from; null when nothing can be added. */
	open_port: DevicePortJson | null
	/** Cables to create; empty while the path is incomplete. */
	cables: CableCreateInput[]
	/** Why the path cannot be connected; null while it only lacks a pick. */
	problem: string | null
}

type LoadDevice = (id: number) => Promise<Result<PathDevice, Error>>

/** Loads each device once per dialog. */
export function pathDeviceLoader(): LoadDevice {
	const loaded = new Map<number, ReturnType<LoadDevice>>()
	const load: LoadDevice = async (id: number) => {
		const [device, ports, trace] = await Promise.all([
			fetch_device(id),
			fetch_interfaces(id),
			fetch_trace(id, 1),
		])
		if (Result.isError(device)) {
			return device
		}
		if (Result.isError(ports)) {
			return ports
		}
		return trace.map(({ links }) => ({
			id,
			name: device.value.name,
			injector: device.value.device_role_key === 'poe-injector',
			ports: ports.value,
			links: new Map(links.map((link) => [link.local_interface.id, link])),
		}))
	}
	return async (id: number) => {
		const known = loaded.get(id) ?? load(id)
		loaded.set(id, known)
		const result = await known
		if (Result.isError(result)) {
			// The next change of the path tries again.
			loaded.delete(id)
		}
		return result
	}
}

interface End {
	device: PathDevice
	port: DevicePortJson
}

/** Where a walk stops. */
type WalkEnd =
	/** Uncabled port the path can go on from. */
	| ({ kind: 'open' } & End)
	/** Port of a device that is neither panel nor injector. */
	| ({ kind: 'device' } & End)
	/** Waits for a pick (see `PathPass.pick`). */
	| { kind: 'pick' }
	| { kind: 'problem'; message: string }

interface Walk {
	passes: PathPass[]
	end: WalkEnd
}

const isNetworkPort = (port: DevicePortJson): boolean =>
	port.side === null && !OTHER_PORT_KINDS.has(port.kind)

const trailingNumber = (name: string): string | null => /(\d+)\s*$/.exec(name)?.[1] ?? null

/** Ways out of an injector: its other network port, among several the one with the same number. */
function injectorExits(device: PathDevice, arrival: DevicePortJson): DevicePortJson[] {
	const others = device.ports.filter((port) => port.id !== arrival.id && isNetworkPort(port))
	const number = trailingNumber(arrival.name)
	const paired = others.filter((port) => trailingNumber(port.name) === number)
	return number !== null && paired.length === 1 ? paired : others
}

/** Ways out of a panel port; `stack` holds the positions of the front ports passed so far. */
function panelExits(
	device: PathDevice,
	arrival: DevicePortJson,
	stack: number[],
): DevicePortJson[] {
	if (arrival.side === 'front') {
		stack.push(arrival.rear_port_position ?? 1)
		return device.ports.filter((port) => port.id === arrival.rear_port_id)
	}
	const position = stack.pop()
	return device.ports.filter(
		(port) =>
			port.side === 'front' &&
			port.rear_port_id === arrival.id &&
			(position === undefined || (port.rear_port_position ?? 1) === position),
	)
}

/** Picked way out for `arrival`; a pick also holds for the way back. */
function pickedExit(exits: PathInput['exits'], arrival: DevicePortJson): number | undefined {
	const back = Object.entries(exits).find(([, out]) => out === arrival.id)
	return exits[arrival.id] ?? (back && Number(back[0]))
}

/**
 * Follows the existing and `planned` cables (peer port and device by port id)
 * from a port. The fibers behind a trunk's rear port can only be picked with
 * `split`: traces from the start port cannot tell them apart.
 */
async function walk(
	load: LoadDevice,
	start: End,
	planned: ReadonlyMap<number, { device_id: number; port_id: number }>,
	exits: PathInput['exits'],
	split = false,
): Promise<Walk> {
	const passes: PathPass[] = []
	const stack: number[] = []
	const stop = (end: WalkEnd): Walk => ({ passes, end })
	let { device, port } = start
	for (;;) {
		const link = device.links.get(port.id)
		const next =
			planned.get(port.id) ??
			(link && { device_id: link.peer_device.id, port_id: link.peer_interface.id })
		const dead = (): Walk =>
			stop({
				kind: 'problem',
				message: t('connectPath.deadEnd', { device: device.name, port: port.name }),
			})
		if (!next) {
			// Cabled, but the cable is not visible to this user.
			return port.connected ? dead() : stop({ kind: 'open', device, port })
		}
		const loaded = await load(next.device_id)
		if (Result.isError(loaded)) {
			return stop({ kind: 'problem', message: loaded.error.message })
		}
		const arrival = loaded.value.ports.find((p) => p.id === next.port_id)
		if (!arrival || passes.length >= MAX_PASSES) {
			return dead()
		}
		device = loaded.value
		port = arrival
		if (arrival.side === null && !device.injector) {
			return stop({ kind: 'device', device, port })
		}
		const ways =
			arrival.side === null
				? injectorExits(device, arrival)
				: panelExits(device, arrival, stack)
		const pickable = ways.length > 1 && (device.injector || split)
		const picked = pickable ? pickedExit(exits, arrival) : undefined
		const out = ways.length === 1 ? ways[0] : ways.find((way) => way.id === picked)
		passes.push({
			device,
			in: arrival,
			out: out ?? null,
			pick: pickable
				? { arrival_id: arrival.id, ports: ways, port_id: out?.id ?? null }
				: null,
		})
		if (!out) {
			return pickable ? stop({ kind: 'pick' }) : dead()
		}
		port = out
	}
}

const isFree = (port: DevicePortJson): boolean => port.enabled && port.patched && !port.connected

export async function planPath(
	load: LoadDevice,
	input: PathInput,
): Promise<Result<PathPlan, Error>> {
	const [own, peer] = await Promise.all([load(input.device_id), load(input.peer_device_id)])
	if (Result.isError(own)) {
		return own
	}
	if (Result.isError(peer)) {
		return peer
	}
	const port = own.value.ports.find((p) => p.id === input.port_id)
	if (!port) {
		return Result.err(new Error(t('api.loadTraceFailed')))
	}
	const start = { device: own.value, port }
	const cables: CableCreateInput[] = []
	const planned = new Map<number, { device_id: number; port_id: number }>()
	const connect = (a: End, b: End): void => {
		cables.push({ a_interface_id: a.port.id, b_interface_id: b.port.id })
		planned.set(a.port.id, { device_id: b.device.id, port_id: b.port.id })
		planned.set(b.port.id, { device_id: a.device.id, port_id: a.port.id })
	}

	let near = await walk(load, start, planned, input.exits)
	const peerPorts = peer.value.ports.filter(
		(p) => isNetworkPort(p) && portKindsCompatible(port.kind, p.kind),
	)
	const peerPort =
		input.peer_port_id === null
			? peerPorts.length === 1
				? peerPorts[0]
				: undefined
			: peer.value.ports.find((p) => p.id === input.peer_port_id)
	const plan: PathPlan = {
		start,
		start_passes: near.passes,
		stops: [],
		end_passes: [],
		peer: peer.value,
		peer_port: peerPort ?? null,
		peer_ports: peerPorts,
		open_port: null,
		cables: [],
		problem: null,
	}
	const fail = (problem: string): Result<PathPlan, Error> => Result.ok({ ...plan, problem })

	for (const stop of input.stops) {
		const before = near
		const device = await load(stop.device_id)
		if (Result.isError(device)) {
			return device
		}
		const open = before.end.kind === 'open' ? before.end : null
		const ports = device.value.ports.filter(
			(p) =>
				open !== null &&
				isFree(p) &&
				!planned.has(p.id) &&
				p.id !== open.port.id &&
				(p.side !== null || isNetworkPort(p)) &&
				// The fibers of a trunk cannot be told apart from its rear port.
				(p.side !== 'rear' || p.positions === 1) &&
				portsCompatible(open.port, p),
		)
		const entry = ports.find((p) => p.id === stop.port_id)
		if (open && entry) {
			connect(open, { device: device.value, port: entry })
			near = await walk(load, start, planned, input.exits)
		}
		plan.stops.push({
			ports,
			passes: near.passes.slice(before.passes.length),
		})
		if (!entry && open) {
			// Later stops and the peer wait for this pick.
			for (const _ of input.stops.slice(plan.stops.length)) {
				plan.stops.push({ ports: [], passes: [] })
			}
			return Result.ok(plan)
		}
	}

	const { end } = near
	if (end.kind === 'problem') {
		return fail(end.message)
	}
	if (end.kind === 'pick') {
		return Result.ok(plan)
	}
	if (end.kind === 'device') {
		// An added panel can already be cabled to the peer.
		return cables.length > 0 && end.port.id === peerPort?.id
			? Result.ok({ ...plan, cables })
			: fail(t('connectPath.leadsTo', { device: end.device.name, port: end.port.name }))
	}
	plan.open_port = end.port
	if (!end.port.patched) {
		return fail(t('connectPath.notPatched', { device: end.device.name, port: end.port.name }))
	}
	if (!peerPort) {
		return Result.ok(plan)
	}

	const far = await walk(
		load,
		{ device: peer.value, port: peerPort },
		new Map(),
		input.exits,
		true,
	)
	plan.end_passes = far.passes
		.map((pass) => ({ ...pass, in: pass.out, out: pass.in }))
		.toReversed()
	if (far.end.kind === 'problem') {
		return fail(far.end.message)
	}
	if (far.end.kind === 'pick') {
		return Result.ok(plan)
	}
	if (far.end.kind === 'device') {
		return fail(
			t('connectPath.leadsTo', { device: far.end.device.name, port: far.end.port.name }),
		)
	}
	if (!far.end.port.patched) {
		return fail(
			t('connectPath.notPatched', { device: far.end.device.name, port: far.end.port.name }),
		)
	}
	if (!portsCompatible(end.port, far.end.port)) {
		return fail(
			t('connectPath.incompatible', {
				from: `${end.device.name} ${end.port.name}`,
				to: `${far.end.device.name} ${far.end.port.name}`,
			}),
		)
	}
	connect(end, far.end)
	// Fibers of a trunk only match when the whole path arrives at the peer port.
	const whole = await walk(load, start, planned, input.exits)
	return whole.end.kind === 'device' && whole.end.port.id === peerPort.id
		? Result.ok({ ...plan, cables })
		: fail(t('connectPath.wrongEnd', { device: peer.value.name }))
}
