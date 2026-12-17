import {
	COPPER_PASS_THROUGH_TYPES,
	GENERAL_PORT_KINDS,
	NETBOX_INTERFACE_TYPES,
	OTHER_PORT_KINDS,
	PASS_THROUGH_PORT_TYPES,
	POWER_INPUT_KINDS,
	POWER_OUTLET_KINDS,
	type PortSide,
	SERIAL_PORT_KINDS,
	USB_PORT_KINDS,
} from './schemas'

export { OTHER_PORT_KINDS }

const POWER_OUTPUTS = new Set<string>(['power-outlet', ...POWER_OUTLET_KINDS])

const POWER_PORT_KINDS = new Set<string>(['power', ...POWER_INPUT_KINDS, ...POWER_OUTPUTS])

/** Patch-panel connectors (fiber, …) that only cable to their own kind; copper cables like ethernet. */
const SAME_KIND_PASS_THROUGH = new Set<string>(
	Object.keys(PASS_THROUGH_PORT_TYPES).filter(
		(k) => !(COPPER_PASS_THROUGH_TYPES as readonly string[]).includes(k),
	),
)

const COPPER_PASS_THROUGH = new Set<string>(COPPER_PASS_THROUGH_TYPES)

/** Transceiver interfaces (SFP, QSFP, …); fiber patch-panel ports cable to them. */
export const TRANSCEIVER_KINDS = new Set<string>(
	Object.keys(NETBOX_INTERFACE_TYPES).filter((k) => k.includes('sfp')),
)

export const WIFI_KINDS = new Set<string>(
	Object.keys(NETBOX_INTERFACE_TYPES).filter((k) => k.startsWith('ieee802.11')),
)

export const CELLULAR_KINDS = new Set<string>(['lte', '5g'])

/** Provider line ports (DSL, fiber PON); WAN side of a modem or ONT. */
export const DSL_KINDS = new Set<string>(['xdsl'])
export const PON_KINDS = new Set<string>(['gpon', 'xgs-pon'])

/** Wireless interface families; they only pair within their own family, never with wired ports. */
const WIRELESS_FAMILIES: Set<string>[] = [WIFI_KINDS, CELLULAR_KINDS]

/** Connector families cabled across connectors (rollover, USB-A to USB-C, …). */
const PORT_FAMILIES = [new Set<string>(SERIAL_PORT_KINDS), new Set<string>(USB_PORT_KINDS)]

/** The port fields compatibility depends on. */
export interface PortShape {
	id: number
	kind: string
	side: PortSide | null
	rear_port_id: number | null
}

/**
 * Pass-through group of a panel port: a rear port and the front ports mapped
 * onto it share the rear port's id (a rear port uses its own id); `null` for
 * ports without one.
 */
export function passThroughGroup(port: PortShape): number | null {
	if (port.side === 'rear') {
		return port.id
	}
	return port.side === 'front' ? port.rear_port_id : null
}

function isGeneralPort(kind: string): boolean {
	return kind === 'port' || (GENERAL_PORT_KINDS as readonly string[]).includes(kind)
}

/**
 * Wired network ports pair with wired network ports, wireless ones only within
 * their family (WLAN, cellular); a power port pairs with a power port
 * or outlet of any connector (never outlet to outlet); general ports pair within their
 * connector family, a plain `port` with any general port; display only with
 * the same kind; fiber panel ports with the same kind, a transceiver (SFP, …)
 * or a PON port; line ports (DSL, PON) with their own family and, DSL, copper
 * panel ports (TAE, APL).
 */
export function portKindsCompatible(local: string, peer: string): boolean {
	if (SAME_KIND_PASS_THROUGH.has(local) || SAME_KIND_PASS_THROUGH.has(peer)) {
		return (
			local === peer ||
			TRANSCEIVER_KINDS.has(local) ||
			TRANSCEIVER_KINDS.has(peer) ||
			PON_KINDS.has(local) ||
			PON_KINDS.has(peer)
		)
	}
	if (PON_KINDS.has(local) || PON_KINDS.has(peer)) {
		return PON_KINDS.has(local) && PON_KINDS.has(peer)
	}
	if (DSL_KINDS.has(local) || DSL_KINDS.has(peer)) {
		return [local, peer].every((kind) => DSL_KINDS.has(kind) || COPPER_PASS_THROUGH.has(kind))
	}
	if (WIRELESS_FAMILIES.some((f) => f.has(local) || f.has(peer))) {
		return WIRELESS_FAMILIES.some((f) => f.has(local) && f.has(peer))
	}
	if (POWER_PORT_KINDS.has(local) && POWER_PORT_KINDS.has(peer)) {
		return !(POWER_OUTPUTS.has(local) && POWER_OUTPUTS.has(peer))
	}
	if (isGeneralPort(local) && isGeneralPort(peer)) {
		return (
			local === 'port' ||
			peer === 'port' ||
			PORT_FAMILIES.some((f) => f.has(local) && f.has(peer))
		)
	}
	if (OTHER_PORT_KINDS.has(local) || OTHER_PORT_KINDS.has(peer)) {
		return local === peer
	}
	return true
}

/** Kinds compatible, and not two ports of one pass-through. */
export function portsCompatible(local: PortShape, peer: PortShape): boolean {
	const group = passThroughGroup(local)
	if (group !== null && group === passThroughGroup(peer)) {
		return false
	}
	return portKindsCompatible(local.kind, peer.kind)
}
