import type {
	TraceEndToEnd,
	TraceLink,
	TracePanelPass,
	TracePeerDevice,
	TracePeerInterface,
} from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { t, tp } from '../../i18n'

/** `12`, or `MPO→LC2` when the signal leaves by a port of another name. */
function panelPassPorts(pass: TracePanelPass): string {
	const out = pass.out_interface
	return out && out.name !== pass.in_interface.name
		? `${pass.in_interface.name}→${out.name}`
		: pass.in_interface.name
}

/** One panel or injector on the way: "PP-A 12" or "INJ-1 PoE", the device linked. */
function PanelHop(props: { pass: TracePanelPass }): JSX.Element {
	return (
		<span class="trace-hop">
			<a href={`/devices/${props.pass.device.id}`}>{props.pass.device.name}</a>
			<code class="trace-hop-port">
				{props.pass.kind === 'injector'
					? t('device.trace.poe')
					: panelPassPorts(props.pass)}
			</code>
		</span>
	)
}

/**
 * The panels and PoE injectors a circuit passes as a chain, "[PP-A 12] → [PP-B 12]", ending in
 * "→ free" when no device is cabled behind the last one. `compact` folds the
 * chain into a button naming the panel count that unfolds it.
 */
function PanelChain(props: { peer: TraceEndToEnd; compact: boolean }): JSX.Element {
	const [open, setOpen] = createSignal(false)
	const chain = (): JSX.Element => (
		<>
			<For each={props.peer.via}>
				{(pass: TracePanelPass, i: () => number): JSX.Element => (
					<>
						<Show when={i() > 0}>
							<span class="trace-arrow" aria-hidden="true">
								→
							</span>
						</Show>
						<PanelHop pass={pass} />
					</>
				)}
			</For>
			<Show when={!props.peer.end_device}>
				<span class="panel-port-muted">{t('device.trace.openEnd')}</span>
			</Show>
		</>
	)
	return (
		<span class="trace-chain">
			<Show when={props.compact && !open()} fallback={chain()}>
				<button
					type="button"
					class="trace-panels-badge"
					title={t('device.trace.showPath')}
					onClick={(): void => {
						setOpen(true)
					}}
				>
					{props.peer.via.every((pass: TracePanelPass): boolean => pass.kind === 'panel')
						? tp('device.trace.panels', props.peer.via.length)
						: tp('device.trace.passes', props.peer.via.length)}
				</button>
				<Show when={!props.peer.end_device}>
					<span class="panel-port-muted">{t('device.trace.openEnd')}</span>
				</Show>
			</Show>
			<Show when={props.peer.split}>
				<span class="panel-port-muted">{t('device.trace.split')}</span>
			</Show>
		</span>
	)
}

/** A circuit behind patch panels or PoE injectors: the panel chain, "↳ far end" below it. */
function EndToEndPeer(props: { peer: TraceEndToEnd; compact: boolean }): JSX.Element {
	return (
		<span class="trace-end-to-end">
			<PanelChain peer={props.peer} compact={props.compact} />
			<Show when={props.peer.end_device}>
				{(end: () => TracePeerDevice): JSX.Element => (
					<span class="trace-far-end">
						<span class="trace-far-arrow" aria-hidden="true">
							↳
						</span>
						<a href={`/devices/${end().id}`}>{end().name}</a>
						<Show when={props.peer.end_interface}>
							{(port: () => TracePeerInterface): JSX.Element => (
								<>
									{' '}
									<code class="peer-port">{port().name}</code>
								</>
							)}
						</Show>
					</span>
				)}
			</Show>
		</span>
	)
}

/** Where a WAN port leads: "→ Internet (Telekom DSL 250)". */
function InternetEnd(props: { provider: string | null }): JSX.Element {
	return (
		<span>
			{props.provider
				? t('device.trace.internetVia', { provider: props.provider })
				: t('device.trace.internet')}
		</span>
	)
}

/**
 * Cable peer of a port. Behind patch panels and PoE injectors each circuit
 * shows those it passes and its far end below them; `compact` (narrow places
 * such as dialogs and popups) folds them into a count. A WAN port ends in the
 * internet.
 */
export function PortPeer(props: {
	link: TraceLink | undefined
	endToEnd: TraceEndToEnd[]
	/** The port, when it may be a WAN port. */
	iface?: { wan: boolean; wan_provider: string | null }
	/** Fold the panel chain into a panel count that unfolds on click. */
	compact?: boolean
}): JSX.Element {
	const wan = (): boolean => props.iface?.wan ?? false
	return (
		<Show
			when={props.link}
			fallback={
				<Show when={wan()} fallback={<span>—</span>}>
					<span class="port-peer">
						<InternetEnd provider={props.iface?.wan_provider ?? null} />
					</span>
				</Show>
			}
		>
			{(link: () => TraceLink): JSX.Element => (
				<span class="port-peer">
					{/* Behind a panel its circuits replace the direct peer, their chains starting with it. */}
					<Show
						when={props.endToEnd.length > 0}
						fallback={
							<span class="trace-far-end">
								<a href={`/devices/${link().peer_device.id}`}>
									{link().peer_device.name}
								</a>{' '}
								<code class="peer-port">{link().peer_interface.name}</code>
							</span>
						}
					>
						<For each={props.endToEnd}>
							{(peer: TraceEndToEnd): JSX.Element => (
								<EndToEndPeer peer={peer} compact={props.compact ?? false} />
							)}
						</For>
					</Show>
					<Show when={wan()}>
						<InternetEnd provider={props.iface?.wan_provider ?? null} />
					</Show>
				</span>
			)}
		</Show>
	)
}
