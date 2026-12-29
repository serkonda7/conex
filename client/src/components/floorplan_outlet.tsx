/**
 * Popover of an outlet marker (a patch-panel rear port, or a jack of
 * several, on a floor plan): per port the circuit through the panel, i.e.
 * what its front port is cabled to (switch side, through further panels)
 * and what the port itself is cabled to (end device), plus a connect
 * action for a free port.
 */
import { IconLinkPlus } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type {
	FloorplanOutletPortJson,
	FloorplanPortJson,
	TraceEndToEnd,
	TraceLink,
} from 'shared/src/types'
import { createResource, createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_trace } from '../api/cables'
import { fetch_interfaces, type InterfaceJson } from '../api/devices'
import type { FloorplanDrawingPlacementJson } from '../api/floorplan_drawings'
import { t } from '../i18n'
import { can } from '../lib/session'
import { ConnectPortDialog } from '../pages/devices/connect_port_dialog'
import { PortPeer } from '../pages/devices/trace_peer'
import { InlineError, Loading } from './feedback'
import { FloorplanPopover, type PopoverAnchor } from './floorplan_popover'

/** An outlet placement: its port details are set. */
export type OutletPlacement = FloorplanDrawingPlacementJson & {
	port: FloorplanPortJson
}

/** True when a placement is an outlet (a rear port or a jack). */
export function isOutlet(placement: FloorplanDrawingPlacementJson): placement is OutletPlacement {
	return placement.port !== null
}

/** The outlet's panel ports and cable peers. */
interface OutletCircuit {
	ports: InterfaceJson[]
	links: Map<number, TraceLink>
	endToEnd: (ifaceId: number | undefined) => TraceEndToEnd[]
}

/**
 * Open outlet popover in a layer over the plan at screen size.
 */
export function OutletPopover(props: PopoverAnchor & { placement: OutletPlacement }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [connecting, setConnecting] = createSignal<InterfaceJson | null>(null)
	const panelId = (): number => props.placement.port.device_id
	const isJack = (): boolean => props.placement.port.ports.length > 1

	const [circuit, { refetch }] = createResource(
		panelId,
		async (id: number): Promise<OutletCircuit | undefined> => {
			const [ports, trace] = await Promise.all([fetch_interfaces(id), fetch_trace(id, 1)])
			if (Result.isError(ports)) {
				setError(ports.error.message)
				return undefined
			}
			const value = Result.isError(trace) ? undefined : trace.value
			return {
				ports: ports.value,
				links: new Map((value?.links ?? []).map((link) => [link.local_interface.id, link])),
				endToEnd: (ifaceId: number | undefined): TraceEndToEnd[] =>
					(value?.end_to_end ?? []).filter((peer) => peer.local_interface_id === ifaceId),
			}
		},
	)

	return (
		<FloorplanPopover
			x={props.x}
			y={props.y}
			trigger={props.trigger}
			on_close={props.on_close}
			escape_blocked={connecting() !== null}
			label={props.placement.name}
			title={
				<>
					<strong>{props.placement.name}</strong>
					<a href={`/devices/${panelId()}`} title={t('floorplan.openPanel')}>
						{props.placement.port.device_name}
					</a>
				</>
			}
		>
			<Show when={!circuit.loading} fallback={<Loading message={t('common.loading')} />}>
				<Show when={circuit()}>
					{(loaded: () => OutletCircuit) => (
						<table class="floorplan-popover-ports">
							<thead>
								<tr>
									<Show when={isJack()}>
										<th scope="col" />
									</Show>
									<th scope="col">{t('floorplan.outletSwitchSide')}</th>
									<th scope="col">{t('floorplan.outletDeviceSide')}</th>
								</tr>
							</thead>
							<tbody>
								<For each={props.placement.port.ports}>
									{(item: FloorplanOutletPortJson) => (
										<OutletPortRow
											item={item}
											circuit={loaded()}
											jack={isJack()}
											on_connect={setConnecting}
										/>
									)}
								</For>
							</tbody>
						</table>
					)}
				</Show>
			</Show>
			<InlineError message={error()} />
			<Show when={connecting()}>
				{(iface: () => InterfaceJson) => (
					<ConnectPortDialog
						iface={iface()}
						on_connected={() => {
							setConnecting(null)
							void refetch()
						}}
						on_close={() => setConnecting(null)}
					/>
				)}
			</Show>
		</FloorplanPopover>
	)
}

/** One port of the outlet: its panel side and its outlet side, or a connect button while free. */
function OutletPortRow(props: {
	item: FloorplanOutletPortJson
	circuit: OutletCircuit
	/** The outlet is a jack: the row leads with the port's name. */
	jack: boolean
	on_connect: (iface: InterfaceJson) => void
}): JSX.Element {
	const rear = (): InterfaceJson | undefined =>
		props.circuit.ports.find((p) => p.id === props.item.id)
	/** Front port on the rear port's (only) position. */
	const front = (): InterfaceJson | undefined =>
		props.circuit.ports.find(
			(p) =>
				p.side === 'front' &&
				p.rear_port_id === props.item.id &&
				p.rear_port_position === 1,
		)
	const frontLink = (): TraceLink | undefined => {
		const id = front()?.id
		return id === undefined ? undefined : props.circuit.links.get(id)
	}
	const connectable = (): InterfaceJson | undefined => {
		const port = rear()
		return can('edit') && port?.patched && !port.connected ? port : undefined
	}
	return (
		<tr>
			<Show when={props.jack}>
				<th scope="row">
					<code>{props.item.name}</code>
				</th>
			</Show>
			<td>
				<PortPeer
					compact
					link={frontLink()}
					endToEnd={props.circuit.endToEnd(front()?.id)}
				/>
			</td>
			<td>
				<Show
					when={connectable()}
					fallback={
						<PortPeer
							compact
							link={props.circuit.links.get(props.item.id)}
							endToEnd={props.circuit.endToEnd(props.item.id)}
						/>
					}
				>
					{(port: () => InterfaceJson) => (
						<button
							type="button"
							class="icon-btn icon-btn-connect"
							title={t('device.connectCableFor', { name: props.item.name })}
							aria-label={t('device.connectCableFor', { name: props.item.name })}
							onClick={() => props.on_connect(port())}
						>
							<IconLinkPlus size={16} />
						</button>
					)}
				</Show>
			</td>
		</tr>
	)
}
