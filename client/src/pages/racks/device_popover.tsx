/**
 * Popovers of the rack elevation. A device: key facts, IP addresses and
 * cabled ports, so it can be checked without leaving the rack. A shelf: all
 * its devices, for shelves too crowded to show them.
 */
import { IconInfoCircle, IconX } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { DevicePortJson } from 'server/src/db/devices'
import type {
	DeviceTraceResponse,
	ElevationDeviceRef,
	ElevationShelfDeviceRef,
	ElevationShelfRef,
	TraceEndToEnd,
	TraceLink,
} from 'shared/src/types'
import {
	type Accessor,
	createEffect,
	createSignal,
	For,
	type JSX,
	on,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { fetch_trace } from '../../api/cables'
import { fetch_interfaces } from '../../api/devices'
import { InlineError, Loading } from '../../components/feedback'
import { t, tp } from '../../i18n'
import { deviceStatusLabel } from '../../i18n/labels'
import { useDismiss } from '../../lib/dismiss'
import { createRecord } from '../../lib/resource'
import { PortPeer } from '../devices/trace_peer'
import { RoleIcon, role_label, shelf_name } from './elevation'

/** Distance (px) to the button and least distance to the viewport's edges. */
const ANCHOR_GAP = 6
const EDGE_GAP = 8
/** Least height (px) of the popover in a very low viewport. */
const MIN_HEIGHT = 120

interface DeviceCabling {
	ports: DevicePortJson[]
	trace: DeviceTraceResponse
}

// Module-level loader: its identity keys the query cache.
async function fetch_cabling(id: number): Promise<Result<DeviceCabling, Error>> {
	const [ports, trace] = await Promise.all([fetch_interfaces(id), fetch_trace(id, 1)])
	if (Result.isError(ports)) {
		return Result.err(ports.error)
	}
	if (Result.isError(trace)) {
		return Result.err(trace.error)
	}
	return Result.ok({ ports: ports.value, trace: trace.value })
}

/** Where a popover hangs. */
interface PopoverAnchor {
	/** `data-info-key` of the button. */
	anchor_key: string
	/** The button, looked up anew as a refetch redraws the elevation. */
	anchor: () => HTMLElement | null
	/** Elevation data: the popover follows its button when this changes. */
	revision: unknown
	on_close: () => void
}

/**
 * Non-modal dialog next to the button `anchor`; mount one per opened button.
 */
function ElevationPopover(
	props: PopoverAnchor & { label: string; title: JSX.Element; children: JSX.Element },
): JSX.Element {
	let popover!: HTMLDivElement

	/** Below or above the button, whichever has more room; the body scrolls. */
	function place(): void {
		const rect = props.anchor()?.getBoundingClientRect()
		// Button gone, hidden or scrolled out of view.
		if (!rect || rect.width === 0 || rect.bottom < 0 || rect.top > window.innerHeight) {
			props.on_close()
			return
		}
		const roomBelow = window.innerHeight - rect.bottom - ANCHOR_GAP - EDGE_GAP
		const roomAbove = rect.top - ANCHOR_GAP - EDGE_GAP
		const below = roomBelow >= roomAbove
		const maxLeft = document.documentElement.clientWidth - popover.offsetWidth - EDGE_GAP
		const style = popover.style
		style.left = `${Math.max(EDGE_GAP, Math.min(rect.right - popover.offsetWidth, maxLeft))}px`
		style.top = below ? `${rect.bottom + ANCHOR_GAP}px` : 'auto'
		style.bottom = below ? 'auto' : `${window.innerHeight - rect.top + ANCHOR_GAP}px`
		style.maxHeight = `${Math.max(below ? roomBelow : roomAbove, MIN_HEIGHT)}px`
	}

	/** Closes and hands the focus back to the button. */
	function dismiss(): void {
		props.anchor()?.focus({ preventScroll: true })
		props.on_close()
	}

	// The button counts as inside: pressing it again toggles instead of reopening.
	useDismiss(`.rack-device-popover, [data-info-key="${props.anchor_key}"]`, () =>
		props.on_close(),
	)

	onMount(() => {
		popover.showPopover()
		place()
		popover.focus({ preventScroll: true })
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && !e.defaultPrevented) {
				e.preventDefault()
				dismiss()
			}
		}
		const onScroll = (e: Event): void => {
			if (!(e.target instanceof Node && popover.contains(e.target))) {
				place()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('scroll', onScroll, true)
		window.addEventListener('resize', place)
		onCleanup(() => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('scroll', onScroll, true)
			window.removeEventListener('resize', place)
		})
	})
	// A frame later: the redrawn shelves first settle which devices fit.
	let frame = 0
	createEffect(
		on(
			() => props.revision,
			() => {
				cancelAnimationFrame(frame)
				frame = requestAnimationFrame(place)
			},
			{ defer: true },
		),
	)
	onCleanup(() => cancelAnimationFrame(frame))

	return (
		<div
			ref={popover}
			popover="manual"
			class="floorplan-popover rack-device-popover"
			role="dialog"
			aria-label={props.label}
			tabindex={-1}
		>
			<div class="floorplan-popover-header">
				<div class="floorplan-popover-title">{props.title}</div>
				<button
					type="button"
					class="icon-btn"
					aria-label={t('common.close')}
					title={t('common.close')}
					onClick={dismiss}
				>
					<IconX size={14} />
				</button>
			</div>
			<div class="floorplan-popover-body">{props.children}</div>
		</div>
	)
}

/** Details of one device. */
export function RackDevicePopover(
	props: PopoverAnchor & { device: ElevationDeviceRef | ElevationShelfDeviceRef },
): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [cabling] = createRecord(() => props.device.id, fetch_cabling, setError, {
		onFetch: () => setError(null),
	})
	const mounted = (): ElevationDeviceRef | undefined =>
		'position_u' in props.device ? props.device : undefined

	return (
		<ElevationPopover
			{...props}
			label={props.device.name}
			title={
				<>
					<RoleIcon icon={props.device.role_icon} />
					<a href={`/devices/${props.device.id}`}>{props.device.name}</a>
				</>
			}
		>
			<dl>
				<dt>{tp('entity.deviceRole', 1)}</dt>
				<dd>{role_label(props.device)}</dd>
				<dt>{tp('entity.deviceType', 1)}</dt>
				<dd>{props.device.device_type_model}</dd>
				<Show when={props.device.status !== 'active'}>
					<dt>{t('common.status')}</dt>
					<dd>
						<span class={`badge badge-${props.device.status}`}>
							{deviceStatusLabel(props.device.status)}
						</span>
					</dd>
				</Show>
				<Show when={mounted()}>
					{(device: Accessor<ElevationDeviceRef>): JSX.Element => (
						<>
							<dt>{t('common.position')}</dt>
							<dd>
								{t('common.unitPosition', { u: device().position_u })} ·{' '}
								{t('common.heightUnits', { count: device().u_height })}
							</dd>
						</>
					)}
				</Show>
			</dl>
			<Show
				when={cabling()}
				fallback={
					<Show when={cabling.loading}>
						<Loading message={t('common.loading')} />
					</Show>
				}
			>
				{(data: Accessor<DeviceCabling>): JSX.Element => <Cabling data={data()} />}
			</Show>
			<InlineError message={error()} alert />
		</ElevationPopover>
	)
}

/** All devices on a shelf. */
export function RackShelfPopover(
	props: PopoverAnchor & {
		shelf: ElevationShelfRef
		/** Shows a device's details in place of the list. */
		on_info: (device: ElevationShelfDeviceRef) => void
		/** Takes a device off the shelf; unset for read-only users. */
		on_remove?: (device: ElevationShelfDeviceRef) => void
	},
): JSX.Element {
	const title = (): string => t('elevation.devicesOnShelf', { name: shelf_name(props.shelf) })
	return (
		<ElevationPopover {...props} label={title()} title={title()}>
			<ul class="rack-shelf-list">
				<For each={props.shelf.devices}>
					{(device: ElevationShelfDeviceRef): JSX.Element => (
						<li>
							<RoleIcon icon={device.role_icon} />
							<span class="rack-shelf-list-device">
								<a href={`/devices/${device.id}`}>{device.name}</a>
								<span class="text-muted">{device.device_type_model}</span>
							</span>
							<Show when={device.status !== 'active'}>
								<span class={`badge badge-${device.status}`}>
									{deviceStatusLabel(device.status)}
								</span>
							</Show>
							<button
								type="button"
								class="icon-btn"
								aria-label={t('elevation.deviceInfo', { name: device.name })}
								title={t('elevation.deviceInfo', { name: device.name })}
								onClick={() => props.on_info(device)}
							>
								<IconInfoCircle size={14} />
							</button>
							<Show when={props.on_remove}>
								<button
									type="button"
									class="icon-btn"
									aria-label={t('elevation.removeFromShelf', {
										name: device.name,
									})}
									title={t('elevation.removeFromShelfTitle', {
										name: device.name,
									})}
									onClick={() => props.on_remove?.(device)}
								>
									<IconX size={14} />
								</button>
							</Show>
						</li>
					)}
				</For>
			</ul>
		</ElevationPopover>
	)
}

/** IP addresses and cabled ports of a device. */
function Cabling(props: { data: DeviceCabling }): JSX.Element {
	const addresses = (): { port: string; address: string }[] =>
		props.data.ports.flatMap((port) =>
			port.ip_addresses.map((address) => ({ port: port.name, address })),
		)
	const links = (): Map<number, TraceLink> =>
		new Map(props.data.trace.links.map((link) => [link.local_interface.id, link]))
	const cabled = (): DevicePortJson[] => props.data.ports.filter((port) => links().has(port.id))
	const endToEnd = (ifaceId: number): TraceEndToEnd[] =>
		props.data.trace.end_to_end.filter((peer) => peer.local_interface_id === ifaceId)
	return (
		<>
			<Show when={addresses().length > 0}>
				<div>
					<h5>{t('document.ipAddresses')}</h5>
					<dl>
						<For each={addresses()}>
							{(item: { port: string; address: string }): JSX.Element => (
								<>
									<dt>{item.port}</dt>
									<dd>{item.address}</dd>
								</>
							)}
						</For>
					</dl>
				</div>
			</Show>
			<div>
				<h5>{t('elevation.connections')}</h5>
				<Show
					when={cabled().length > 0}
					fallback={<span class="text-muted">{t('elevation.noConnections')}</span>}
				>
					<ul class="rack-device-connections">
						<For each={cabled()}>
							{(port: DevicePortJson): JSX.Element => (
								<li>
									<code class="peer-port">{port.name}</code>
									<PortPeer
										compact
										link={links().get(port.id)}
										endToEnd={endToEnd(port.id)}
									/>
								</li>
							)}
						</For>
					</ul>
				</Show>
			</div>
		</>
	)
}
