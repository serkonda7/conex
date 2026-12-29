/**
 * Popovers of the floor plan's racks, devices, rooms and desks (outlets:
 * `floorplan_outlet`), and `PlanPopover` picking the popover of a clicked
 * item. Details load when a popover opens; empty sections are left out.
 */
import { Result } from 'better-result'
import type { DeviceDetail } from 'server/src/db/devices'
import type { DeviceTraceResponse, Page, TraceEndToEnd, TraceLink } from 'shared/src/types'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_trace } from '../api/cables'
import {
	type DeviceListDevice,
	type DevicePortJson,
	fetch_device,
	fetch_devices,
	fetch_interfaces,
} from '../api/devices'
import {
	type FloorplanDrawingJson,
	type FloorplanDrawingPlacementJson,
	type FloorplanOccupantsJson,
	type FloorplanRoom,
	fetch_drawing_occupants,
} from '../api/floorplan_drawings'
import { fetch_rack, type RackRow } from '../api/racks'
import { t } from '../i18n'
import { deviceRoleLabel } from '../i18n/labels'
import type { FloorplanFocus } from '../lib/floorplan_link'
import { DeviceStatusBadge } from '../pages/devices/status'
import { PortPeer } from '../pages/devices/trace_peer'
import type { PlanLabel } from './drawn_plan'
import { deskLocationsIn, placementFocus, placementsIn } from './drawn_plan_search_index'
import { InlineError, Loading } from './feedback'
import { isOutlet, type OutletPlacement, OutletPopover } from './floorplan_outlet'
import { FloorplanPopover, type PopoverAnchor, settled } from './floorplan_popover'

/** An item of the plan a popover shows. */
export type PlanTarget =
	| { kind: 'outlet'; placement: OutletPlacement }
	| { kind: 'rack' | 'device'; placement: FloorplanDrawingPlacementJson }
	/** `key`: the room's label key, `room:<index>`. */
	| { kind: 'room'; key: string; location_id: number; name: string }
	| { kind: 'desk'; location_id: number; name: string }

/** The popover of a marker. */
export function placementTarget(placement: FloorplanDrawingPlacementJson): PlanTarget {
	return isOutlet(placement)
		? { kind: 'outlet', placement }
		: { kind: placement.rack_id !== null ? 'rack' : 'device', placement }
}

/** The popover of a room's or desk's label; `null` without a visible location (inert). */
export function labelTarget(label: PlanLabel): PlanTarget | null {
	const { key, kind, location_id, text: name } = label
	if (location_id === null) {
		return null
	}
	return kind === 'room' ? { kind, key, location_id, name } : { kind, location_id, name }
}

/** A click that opens the popover; modified clicks follow the link instead. */
export function isPlainClick(e: MouseEvent): boolean {
	return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey
}

/** Entries a list shows before "+n more". */
const LIST_MAX = 6

/** Loads `load` when shown: a loading note, the error, or `children` of the value. */
function Loaded<T>(props: {
	load: () => Promise<Result<T, Error>>
	children: (value: T) => JSX.Element
}): JSX.Element {
	// A signal, not a resource: reading a loading one would suspend the 3D view.
	const [result, setResult] = createSignal<Result<T, Error>>()
	void settled(() => props.load()).then((loaded) => setResult(() => loaded))
	return (
		<Show when={result()} fallback={<Loading message={t('common.loading')} />}>
			{(loaded: () => Result<T, Error>) => {
				const value = loaded()
				return Result.isError(value) ? (
					<InlineError message={value.error.message} />
				) : (
					props.children(value.value)
				)
			}}
		</Show>
	)
}

/** A titled list, capped with "+n more"; nothing without items. */
function Section<T>(props: {
	title: string
	items: T[]
	/** All there are, when `items` holds only the first ones. */
	total?: number
	children: (item: T) => JSX.Element
}): JSX.Element {
	const rest = (): number =>
		(props.total ?? props.items.length) - Math.min(props.items.length, LIST_MAX)
	return (
		<Show when={props.items.length > 0}>
			<section class="floorplan-popover-section">
				<h4>{props.title}</h4>
				<ul>
					<For each={props.items.slice(0, LIST_MAX)}>
						{(item: T) => <li>{props.children(item)}</li>}
					</For>
				</ul>
				<Show when={rest() > 0}>
					<span class="floorplan-popover-more">
						{t('drawnPlan.moreItems', { count: rest() })}
					</span>
				</Show>
			</section>
		</Show>
	)
}

/** The link to the item's full page, below the details. */
function PageLink(props: { href: string; label: string }): JSX.Element {
	return (
		<a class="floorplan-popover-page" href={props.href}>
			{props.label}
		</a>
	)
}

function Shell(
	props: PopoverAnchor & { name: string; kind?: string; children: JSX.Element },
): JSX.Element {
	return (
		<FloorplanPopover
			x={props.x}
			y={props.y}
			trigger={props.trigger}
			on_close={props.on_close}
			label={props.name}
			title={
				<>
					<strong title={props.name}>{props.name}</strong>
					<Show when={props.kind}>
						<span class="floorplan-popover-kind">{props.kind}</span>
					</Show>
				</>
			}
		>
			{props.children}
		</FloorplanPopover>
	)
}

/** A rack and its first devices. */
interface RackData {
	rack: RackRow
	devices: Result<Page<DeviceListDevice>, Error>
}

function RackDetails(props: { id: number }): JSX.Element {
	const load = async (): Promise<Result<RackData, Error>> => {
		const [rack, devices] = await Promise.all([
			fetch_rack(props.id),
			fetch_devices({ rack: [props.id], limit: LIST_MAX }),
		])
		if (Result.isError(rack)) {
			return Result.err(rack.error)
		}
		return Result.ok({ rack: rack.value, devices })
	}
	return (
		<Loaded load={load}>
			{({ rack, devices }: RackData) => (
				<>
					<Show when={rack.height_u > 0}>
						<dl class="floorplan-popover-facts">
							<dt>{t('drawnPlan.rackHeight')}</dt>
							<dd>{t('drawnPlan.rackUnits', { count: rack.height_u })}</dd>
						</dl>
					</Show>
					{Result.isError(devices) ? (
						<InlineError message={devices.error.message} />
					) : (
						<Section
							title={t('drawnPlan.popoverDevices')}
							items={devices.value.items}
							total={devices.value.total}
						>
							{(device: DeviceListDevice) => (
								<a href={`/devices/${device.id}`}>{device.name}</a>
							)}
						</Section>
					)}
				</>
			)}
		</Loaded>
	)
}

/** A device, its ports and cables. */
interface DeviceData {
	device: DeviceDetail
	ports: Result<DevicePortJson[], Error>
	trace: Result<DeviceTraceResponse, Error>
}

type Employee = FloorplanOccupantsJson['employees'][number]

function DeviceDetails(props: { id: number }): JSX.Element {
	const load = async (): Promise<Result<DeviceData, Error>> => {
		const [device, ports, trace] = await Promise.all([
			fetch_device(props.id),
			fetch_interfaces(props.id),
			fetch_trace(props.id, 1),
		])
		if (Result.isError(device)) {
			return Result.err(device.error)
		}
		return Result.ok({ device: device.value, ports, trace })
	}
	return (
		<Loaded load={load}>
			{({ device, ports, trace }: DeviceData) => {
				const addresses = Result.isError(ports)
					? []
					: ports.value.flatMap((port) => port.ip_addresses)
				const links = Result.isError(trace) ? [] : trace.value.links
				const endToEnd = (id: number): TraceEndToEnd[] =>
					Result.isError(trace)
						? []
						: trace.value.end_to_end.filter((peer) => peer.local_interface_id === id)
				return (
					<>
						<dl class="floorplan-popover-facts">
							<dt>{t('common.status')}</dt>
							<dd>
								<DeviceStatusBadge status={device.status} />
							</dd>
							<dt>{t('drawnPlan.popoverRole')}</dt>
							<dd>
								{deviceRoleLabel({
									name: device.device_role_name,
									key: device.device_role_key,
								})}
							</dd>
							<Show when={addresses[0]}>
								<dt>{t('drawnPlan.popoverIp')}</dt>
								<dd>
									<code>{addresses[0]}</code>
									<Show when={addresses.length > 1}>
										{' '}
										<span class="floorplan-popover-more">
											{t('drawnPlan.moreItems', {
												count: addresses.length - 1,
											})}
										</span>
									</Show>
								</dd>
							</Show>
						</dl>
						<Section title={t('drawnPlan.popoverCabled')} items={links}>
							{(link: TraceLink) => (
								<>
									<code>{link.local_interface.name}</code>
									<PortPeer
										compact
										link={link}
										endToEnd={endToEnd(link.local_interface.id)}
									/>
								</>
							)}
						</Section>
						<InlineError
							message={
								Result.isError(ports)
									? ports.error.message
									: Result.isError(trace)
										? trace.error.message
										: null
							}
						/>
					</>
				)
			}}
		</Loaded>
	)
}

/** Employees of `occupants`, each once. */
function EmployeeSection(props: { employees: FloorplanOccupantsJson['employees'] }): JSX.Element {
	const unique = createMemo(() => [
		...new Map(props.employees.map((employee) => [employee.id, employee])).values(),
	])
	return (
		<Section title={t('drawnPlan.popoverEmployees')} items={unique()}>
			{(employee: Employee) => <a href={`/employees/${employee.id}`}>{employee.name}</a>}
		</Section>
	)
}

function DeskDetails(props: { drawing: FloorplanDrawingJson; location_id: number }): JSX.Element {
	return (
		<Loaded load={() => fetch_drawing_occupants(props.drawing.id)}>
			{(occupants: FloorplanOccupantsJson) => {
				const outletIds = new Set(
					occupants.outlets
						.filter((outlet) => outlet.location_id === props.location_id)
						.map((outlet) => outlet.placement_id),
				)
				return (
					<>
						<EmployeeSection
							employees={occupants.employees.filter((employee) =>
								employee.within.includes(props.location_id),
							)}
						/>
						<Section
							title={t('drawnPlan.popoverOutlets')}
							items={props.drawing.placements.filter((p) => outletIds.has(p.id))}
						>
							{(outlet: FloorplanDrawingPlacementJson) => <span>{outlet.name}</span>}
						</Section>
					</>
				)
			}}
		</Loaded>
	)
}

function RoomDetails(props: {
	drawing: FloorplanDrawingJson
	room_key: string
	location_id: number
	on_select: (focus: FloorplanFocus) => void
}): JSX.Element {
	const room = (): FloorplanRoom | undefined =>
		props.drawing.rooms[Number(props.room_key.split(':')[1])]
	const inside = createMemo(() => {
		const shape = room()
		return shape ? placementsIn(props.drawing, shape) : []
	})
	return (
		<>
			<Loaded load={() => fetch_drawing_occupants(props.drawing.id)}>
				{(occupants: FloorplanOccupantsJson) => {
					// Also the desks drawn inside the room, however they are linked.
					const shape = room()
					const desks = shape ? deskLocationsIn(props.drawing, shape) : []
					const locations = [props.location_id, ...desks]
					return (
						<EmployeeSection
							employees={occupants.employees.filter((employee) =>
								employee.within.some((id) => locations.includes(id)),
							)}
						/>
					)
				}}
			</Loaded>
			<Section title={t('drawnPlan.popoverInRoom')} items={inside()}>
				{(placement: FloorplanDrawingPlacementJson) => (
					<button
						type="button"
						class="floorplan-popover-select"
						title={t('drawnPlan.showOnPlan', { name: placement.name })}
						onClick={() => props.on_select(placementFocus(placement))}
					>
						{placement.name}
					</button>
				)}
			</Section>
		</>
	)
}

/** The popover of `target`. */
export function PlanPopover(
	props: PopoverAnchor & {
		drawing: FloorplanDrawingJson
		target: PlanTarget
		/** Zooms to an item listed in a room's popover. */
		on_select: (focus: FloorplanFocus) => void
	},
): JSX.Element {
	const anchor = {
		get x(): number {
			return props.x
		},
		get y(): number {
			return props.y
		},
		get trigger(): HTMLElement | undefined {
			return props.trigger
		},
		on_close: (): void => props.on_close(),
	}
	// Fixed per popover: the owner renders it keyed by target.
	const target = props.target
	switch (target.kind) {
		case 'outlet':
			return <OutletPopover {...anchor} placement={target.placement} />
		case 'rack':
			return (
				<Shell {...anchor} name={target.placement.name} kind={t('drawnPlan.kindRack')}>
					<RackDetails id={target.placement.rack_id ?? 0} />
					<PageLink
						href={`/racks/${target.placement.rack_id}`}
						label={t('drawnPlan.openRack')}
					/>
				</Shell>
			)
		case 'device':
			return (
				<Shell {...anchor} name={target.placement.name} kind={t('drawnPlan.kindDevice')}>
					<DeviceDetails id={target.placement.device_id ?? 0} />
					<PageLink
						href={`/devices/${target.placement.device_id}`}
						label={t('drawnPlan.openDevice')}
					/>
				</Shell>
			)
		case 'room':
			return (
				<Shell {...anchor} name={target.name} kind={t('drawnPlan.kindRoom')}>
					<RoomDetails
						drawing={props.drawing}
						room_key={target.key}
						location_id={target.location_id}
						on_select={props.on_select}
					/>
					<PageLink
						href={`/locations/${target.location_id}`}
						label={t('drawnPlan.openRoom')}
					/>
				</Shell>
			)
		case 'desk':
			return (
				<Shell {...anchor} name={target.name} kind={t('drawnPlan.kindDesk')}>
					<DeskDetails drawing={props.drawing} location_id={target.location_id} />
					<PageLink
						href={`/locations/${target.location_id}`}
						label={t('drawnPlan.openDesk')}
					/>
				</Shell>
			)
	}
}
