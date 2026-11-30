/**
 * Markers of floor plans (racks, devices and outlets), shared by the 2D
 * view, the 3D view and the editor: the glyph, name label, tooltip, link
 * and state classes of a marker, and whether names are shown beside the
 * markers (kept per browser).
 */
import { IconBox, IconServer } from '@tabler/icons-solidjs'
import type { FloorplanOutletPortJson, FloorplanPortJson } from 'shared/src/types'
import { type Accessor, createSignal, For, type JSX, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { FloorplanDrawingPlacementJson } from '../api/floorplan_drawings'
import { t, tp } from '../i18n'
import { deviceStatusLabel } from '../i18n/labels'
import { deviceRoleIcon, type IconComponent, panelKindIcon } from '../lib/icons'
import { readStored, writeStored } from '../lib/storage'

const NAMES_STORAGE_KEY = 'conex:floorplan-marker-names'

const [markerNames, setMarkerNames] = createSignal(readStored(NAMES_STORAGE_KEY) === 'true')

/** Whether markers show their rack, device or outlet name beside them. */
export function markerNamesVisible(): boolean {
	return markerNames()
}

export function toggleMarkerNames(): void {
	const next = !markerNames()
	setMarkerNames(next)
	writeStored(NAMES_STORAGE_KEY, String(next))
}

/** Rack glyph for racks, the connector for outlets, the role glyph for devices (a generic one without). */
export function markerIcon(
	placement: Pick<FloorplanDrawingPlacementJson, 'rack_id' | 'port' | 'role_icon'>,
): IconComponent {
	if (placement.rack_id !== null) {
		return IconBox
	}
	if (placement.port !== null) {
		return outletIcon(placement.port)
	}
	return deviceRoleIcon(placement.role_icon) ?? IconServer
}

/** Connector glyph of an outlet: RJ-45 for copper, fiber for the rest (its first port's kind). */
function outletIcon(port: FloorplanPortJson): IconComponent {
	return panelKindIcon(port.ports[0]?.kind ?? '8p8c')
}

/** True when an outlet is a jack of several ports. */
function isJack(port: FloorplanPortJson | null): boolean {
	return port !== null && port.ports.length > 1
}

/** Jacks with more ports than this show one glyph and the port count instead of one glyph per port. */
const SPLIT_JACK_PORTS = 2

/** True when a jack shows one glyph per port. */
function isSplitJack(port: FloorplanPortJson | null): boolean {
	return isJack(port) && port !== null && port.ports.length <= SPLIT_JACK_PORTS
}

/** True when a jack shows one glyph with its port count. */
function isCompactJack(port: FloorplanPortJson | null): boolean {
	return port !== null && port.ports.length > SPLIT_JACK_PORTS
}

/** Cabling of an outlet: a single port's, or how many ports of a jack are cabled. */
function outletDetail(port: FloorplanPortJson): string {
	if (!isJack(port)) {
		return t(port.connected ? 'floorplan.outletCabled' : 'floorplan.outletFree')
	}
	return t('floorplan.jackCabled', {
		count: port.ports.length,
		cabled: port.ports.filter((p: FloorplanOutletPortJson) => p.connected).length,
	})
}

/** Tooltip of a marker: the name with the device status, "Rack", or the outlet's cabling. */
export function markerTitle(
	placement: Pick<FloorplanDrawingPlacementJson, 'name' | 'status' | 'port'>,
): string {
	const detail = placement.port
		? outletDetail(placement.port)
		: placement.status !== null
			? deviceStatusLabel(placement.status)
			: tp('entity.rack', 1)
	return t('floorplan.markerTitle', { name: placement.name, detail })
}

/**
 * Glyph inside a marker: the object's icon; for a jack of two ports one
 * connector per port, each coloured by its cabling; for a larger jack one
 * connector with the port count.
 */
export function MarkerGlyph(props: {
	placement: Pick<FloorplanDrawingPlacementJson, 'rack_id' | 'port' | 'role_icon'>
	size: number
}): JSX.Element {
	const port = (): FloorplanPortJson | null => props.placement.port
	return (
		<Show
			when={isSplitJack(port()) ? (port() ?? undefined) : undefined}
			fallback={
				<>
					<Dynamic component={markerIcon(props.placement)} size={props.size} />
					<Show when={isCompactJack(port()) ? port() : undefined}>
						{(jack: Accessor<FloorplanPortJson>) => (
							<span class="floorplan-jack-count">{jack().ports.length}</span>
						)}
					</Show>
				</>
			}
		>
			{(jack: Accessor<FloorplanPortJson>) => (
				<span class="floorplan-jack-ports">
					<For each={jack().ports}>
						{(item: FloorplanOutletPortJson) => (
							<span
								class="floorplan-jack-port"
								classList={{ 'floorplan-jack-port-cabled': item.connected }}
							>
								<Dynamic component={panelKindIcon(item.kind)} size={props.size} />
							</span>
						)}
					</For>
				</span>
			)}
		</Show>
	)
}

/** Name label right of a marker, while names are shown (`markerNamesVisible`). */
export function MarkerName(props: { placement: FloorplanDrawingPlacementJson }): JSX.Element {
	return (
		<Show when={markerNamesVisible()}>
			<span class="floorplan-marker-name" aria-hidden="true">
				{props.placement.name}
			</span>
		</Show>
	)
}

/** Page a marker links to: its rack or device; an outlet's panel. */
export function markerHref(placement: FloorplanDrawingPlacementJson): string {
	if (placement.port) {
		return `/devices/${placement.port.device_id}`
	}
	return placement.rack_id !== null
		? `/racks/${placement.rack_id}`
		: `/devices/${placement.device_id}`
}

/** Marker classes shared by the views and the editor. */
export function markerClasses(placement: FloorplanDrawingPlacementJson): Record<string, boolean> {
	return {
		'floorplan-marker-rack': placement.rack_id !== null,
		'floorplan-marker-outlet': placement.port !== null,
		'floorplan-marker-jack': isSplitJack(placement.port),
		'floorplan-marker-jack-compact': isCompactJack(placement.port),
		// Some but not all ports of a jack cabled.
		'floorplan-marker-partial':
			placement.port?.ports.some((port: FloorplanOutletPortJson) => port.connected) ===
				true &&
			!placement.port.ports.every((port: FloorplanOutletPortJson) => port.connected),
		// A jack only counts as cabled with all its ports cabled.
		'floorplan-marker-cabled':
			placement.port?.ports.every((port: FloorplanOutletPortJson) => port.connected) ===
				true && placement.port.ports.length > 0,
		'floorplan-marker-inactive': placement.status !== null && placement.status !== 'active',
	}
}
