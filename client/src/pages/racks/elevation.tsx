import { IconInfoCircle } from '@tabler/icons-solidjs'
import { type RackSpan, spansConflict, swapTargets } from 'shared/src/rack_spans'
import { shelfBlockedRange } from 'shared/src/shelves'
import type {
	DeviceFace,
	ElevationDeviceRef,
	ElevationShelfDeviceRef,
	ElevationShelfRef,
	ElevationUnit,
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
import { Dynamic } from 'solid-js/web'
import { t } from '../../i18n'
import { deviceRoleLabel, deviceStatusLabel, faceLabel } from '../../i18n/labels'
import { drag_inside } from '../../lib/drag'
import { deviceRoleIcon, type IconComponent } from '../../lib/icons'

export type RackFace = DeviceFace

const FACES: RackFace[] = ['front', 'rear']

/** `HE12` / `U12` style unit reference. */
function u_label(u: number | undefined): string {
	return t('common.unitPosition', { u: u ?? '' })
}

/** Display name of a shelf, falling back to the generic noun. */
export function shelf_name(shelf: ElevationShelfRef | undefined): string {
	return shelf?.name || t('elevation.unnamedShelf')
}

/** Localized role name of an elevation device. */
export function role_label(device: { role_name: string; role_key: string | null }): string {
	return deviceRoleLabel({ name: device.role_name, key: device.role_key })
}

/** Decorative role glyph before a device name; nothing for roles without one. */
export function RoleIcon(props: { icon: string | null }): JSX.Element {
	return (
		<Show when={deviceRoleIcon(props.icon)}>
			{(icon: Accessor<IconComponent>): JSX.Element => (
				<span class="rack-role-icon" aria-hidden="true">
					<Dynamic component={icon()} />
				</span>
			)}
		</Show>
	)
}

/** Info buttons of mounted and shelved devices. */
export interface DeviceInfo {
	/** Key of the button whose popover is open. */
	open: string | null
	toggle: (device_id: number, key: string) => void
	/** Opens or closes the list of all devices on a shelf. */
	toggle_shelf: (shelf_id: number, key: string) => void
}

/** Value of `data-info-key`: a device can show on both faces. */
function info_key(face: RackFace, device_id: number): string {
	return `${face}:${device_id}`
}

/** Cancels a drag from a button, which would otherwise move the block around it. */
function cancel_drag(e: DragEvent): void {
	e.preventDefault()
	e.stopPropagation()
}

/** Opens the device popover; a sibling of the device link. */
function InfoButton(props: {
	info: DeviceInfo
	face: RackFace
	device: { id: number; name: string }
}): JSX.Element {
	const key = (): string => info_key(props.face, props.device.id)
	const label = (): string => t('elevation.deviceInfo', { name: props.device.name })
	return (
		<button
			type="button"
			class="rack-info-btn"
			data-info-key={key()}
			aria-label={label()}
			title={label()}
			aria-haspopup="dialog"
			aria-expanded={props.info.open === key()}
			draggable={true}
			onDragStart={cancel_drag}
			onClick={() => props.info.toggle(props.device.id, key())}
		>
			<IconInfoCircle size={14} aria-hidden="true" />
		</button>
	)
}

/** Rounding tolerance (px) when comparing edges. */
const EDGE_SLACK = 1

/**
 * Hides the chips of `list` that do not fit its shelf area, leaving room for
 * the `more` button, and returns how many are hidden. An area one line high
 * gets the `rack-shelf-devices-line` class: its chips shrink before any hides.
 */
function fit_chips(list: HTMLElement, more: HTMLElement): number {
	const area = list.parentElement
	const chips = [...list.querySelectorAll<HTMLElement>(':scope > .rack-shelf-device')]
	for (const chip of chips) {
		chip.hidden = false
	}
	more.hidden = true
	const last = chips.at(-1)
	if (!area || !last) {
		return 0
	}
	const bottom = area.getBoundingClientRect().bottom + EDGE_SLACK
	const room = bottom - list.getBoundingClientRect().top
	list.classList.toggle('rack-shelf-devices-line', room < 2 * last.offsetHeight)
	const fits = (item: HTMLElement): boolean => {
		const rect = item.getBoundingClientRect()
		return (
			rect.bottom <= bottom && rect.right <= list.getBoundingClientRect().right + EDGE_SLACK
		)
	}
	if (fits(last)) {
		return 0
	}
	more.hidden = false
	let shown = chips.length
	do {
		shown -= 1
		;(chips[shown] as HTMLElement).hidden = true
	} while (shown > 0 && !fits(more))
	return chips.length - shown
}

/** Mounted or shelved device of the elevation by id. */
export function elevation_device(
	units: ElevationUnit[],
	shelves: ElevationShelfRef[],
	id: number,
): ElevationDeviceRef | ElevationShelfDeviceRef | undefined {
	const matches = (device: { id: number }): boolean => device.id === id
	return (
		units.flatMap(unit_devices).find(matches) ??
		shelves.flatMap((shelf) => shelf.devices).find(matches)
	)
}

/** Inclusive U span helper. */
interface USpan {
	first: number
	last: number
}

function covers(span: USpan, u: number): boolean {
	return u >= span.first && u <= span.last
}

/** Full footprint of a shelf: mount plus reserved height. */
function shelf_footprint(shelf: ElevationShelfRef): USpan {
	return {
		first: shelf.position_u,
		last: shelf.position_u + shelf.mount_height + shelf.reserved_height - 1,
	}
}

/** Blocked U range of a shelf as an inclusive `{first, last}` span. */
function shelf_blocked(shelf: ElevationShelfRef): USpan | null {
	const blocked = shelfBlockedRange(shelf)
	if (blocked === null) {
		return null
	}
	return { first: blocked.position_u, last: blocked.position_u + blocked.height_u - 1 }
}

/** Mount hardware span of a shelf. */
function shelf_mount(shelf: ElevationShelfRef): USpan {
	return { first: shelf.position_u, last: shelf.position_u + shelf.mount_height - 1 }
}

/** Whether a shelf renders on this face (half-depth shelves only on their own). */
function shelf_on_face(shelf: ElevationShelfRef, face: RackFace): boolean {
	return shelf.face === null || shelf.face === face || shelf.is_full_depth
}

/**
 * Allocate the two visual shelf sections in proportion to their HE counts.
 * A block that only spans the reserve (mount rows render on their own) is
 * a single section.
 */
function shelf_display_rows(shelf: ElevationShelfRef, plate: boolean): string {
	if (!plate) {
		return 'minmax(0, 1fr)'
	}
	if (shelf.reserved_height > 0) {
		return `minmax(0, ${shelf.reserved_height}fr) minmax(0, ${shelf.mount_height}fr)`
	}
	return `minmax(0, ${shelf.mount_height}fr)`
}

type RowKind = 'free' | 'device'

/** Devices occupying a unit on either face. */
function unit_devices(unit: ElevationUnit): ElevationDeviceRef[] {
	return unit.devices ?? (unit.device ? [unit.device] : [])
}

function device_for_face(unit: ElevationUnit, face: RackFace): ElevationDeviceRef | undefined {
	const devices = unit_devices(unit)
	return devices.find((device) => device.face === face || device.face === null) ?? devices[0]
}

function row_kind(unit: ElevationUnit, face: RackFace): RowKind {
	const device = device_for_face(unit, face)
	if (!device) {
		return 'free'
	}
	return device.face === null || device.face === face || device.is_full_depth ? 'device' : 'free'
}

/** True when `face` shows the back side of a full-depth device. */
function is_rear_view(device: ElevationDeviceRef, face: RackFace): boolean {
	return device.face !== null && device.face !== face
}

/** First shelf blocking this unit on the given face. */
function shelf_for_face(unit: ElevationUnit, face: RackFace): ElevationShelfRef | undefined {
	const shelves = unit.shelves ?? (unit.shelf ? [unit.shelf] : [])
	return shelves.find((shelf) => shelf_on_face(shelf, face))
}

/**
 * Rendered block span of a shelf on one face. An usable mount renders like
 * any other shelf (reserve plus plate over the full footprint) while its
 * mount rows are empty; once a device is U-mounted there (or the shelf
 * belongs to the opposite face) the block shrinks to the blocked reserve so
 * the mount rows can show what occupies them.
 */
function shelf_block_span(
	shelf: ElevationShelfRef,
	units: ElevationUnit[],
	face: RackFace,
): USpan | null {
	if (!shelf.mount_usable) {
		return shelf_footprint(shelf)
	}
	const mount = shelf_mount(shelf)
	const mount_taken =
		!shelf_on_face(shelf, face) ||
		units.some((unit) => covers(mount, unit.u) && unit_devices(unit).length > 0)
	return mount_taken ? shelf_blocked(shelf) : shelf_footprint(shelf)
}

/**
 * Whether two mounts may share a U: only half-depth ones on opposite faces
 * (mirrors the server's overlap check).
 */
function mounts_conflict(
	a: { face: RackFace | null; is_full_depth: boolean },
	b: { face: RackFace | null; is_full_depth: boolean },
): boolean {
	return (
		a.face === null ||
		b.face === null ||
		a.face === b.face ||
		a.is_full_depth ||
		b.is_full_depth
	)
}

/**
 * Whether `device` fits at `position_u` on `face`: inside the rack, clear of
 * other devices and of shelf blockers. The server re-validates the move.
 */
function can_place(
	units: ElevationUnit[],
	shelves: ElevationShelfRef[],
	device: ElevationDeviceRef,
	position_u: number,
	face: RackFace | null,
): boolean {
	// 0 U devices only sit on shelves.
	if (device.u_height < 1) {
		return false
	}
	const span: USpan = { first: position_u, last: position_u + device.u_height - 1 }
	const top = units[0]?.u ?? 0
	if (span.first < 1 || span.last > top) {
		return false
	}
	const moved = { face, is_full_depth: device.is_full_depth }
	for (const unit of units) {
		if (!covers(span, unit.u)) {
			continue
		}
		for (const other of unit_devices(unit)) {
			if (other.id !== device.id && mounts_conflict(moved, other)) {
				return false
			}
		}
	}
	return !shelves.some((shelf) => {
		const blocked = shelf_blocked(shelf)
		return blocked !== null && spans_overlap(blocked, span) && mounts_conflict(moved, shelf)
	})
}

function spans_overlap(a: USpan, b: USpan): boolean {
	return a.first <= b.last && b.first <= a.last
}

function device_span(device: ElevationDeviceRef): RackSpan {
	return {
		position_u: device.position_u,
		height_u: device.u_height,
		face: device.face,
		is_full_depth: device.is_full_depth,
	}
}

/**
 * Whether two mounted devices can trade places: both targets inside the rack,
 * clear of each other, of other devices and of shelf blockers (mirrors the
 * server's `swapDevices`, which re-validates).
 */
function can_swap(
	units: ElevationUnit[],
	shelves: ElevationShelfRef[],
	device: ElevationDeviceRef,
	other: ElevationDeviceRef,
): boolean {
	const top = units[0]?.u ?? 0
	const [a, b] = swapTargets(device_span(device), device_span(other))
	const rest: RackSpan[] = units
		.flatMap(unit_devices)
		.filter((d) => d.id !== device.id && d.id !== other.id)
		.map(device_span)
	for (const shelf of shelves) {
		const blocked = shelfBlockedRange(shelf)
		if (blocked) {
			rest.push({ ...blocked, face: shelf.face, is_full_depth: shelf.is_full_depth })
		}
	}
	const fits = (span: RackSpan): boolean =>
		span.position_u >= 1 &&
		span.position_u + span.height_u - 1 <= top &&
		rest.every((taken) => !spansConflict(span, taken))
	return fits(a) && fits(b) && !spansConflict(a, b)
}

/**
 * Whether `shelf` fits at `position_u` on `face`: mount and blocked range
 * inside the rack, the blocked range clear of devices and other shelves
 * (mirrors the server's `checkShelfMount`, which re-validates the move).
 */
function can_place_shelf(
	units: ElevationUnit[],
	shelves: ElevationShelfRef[],
	shelf: ElevationShelfRef,
	position_u: number,
	face: RackFace | null,
): boolean {
	const top = units[0]?.u ?? 0
	const moved = { ...shelf, position_u, face }
	const mount = shelf_mount(moved)
	if (mount.first < 1 || mount.last > top) {
		return false
	}
	const blocked = shelf_blocked(moved)
	if (blocked === null) {
		return true
	}
	if (blocked.first < 1 || blocked.last > top) {
		return false
	}
	for (const unit of units) {
		if (covers(blocked, unit.u) && unit_devices(unit).some((d) => mounts_conflict(moved, d))) {
			return false
		}
	}
	return !shelves.some((other) => {
		const span = other.id === shelf.id ? null : shelf_blocked(other)
		return span !== null && spans_overlap(span, blocked) && mounts_conflict(moved, other)
	})
}

/** What is being dragged. */
export type DragItem =
	| {
			kind: 'device'
			device: ElevationDeviceRef
			/** Elevation face the drag started on; null: from outside the rack. */
			face: RackFace | null
			/** Rows between the device's top U and the grabbed row. */
			grab: number
	  }
	| {
			kind: 'shelf'
			shelf: ElevationShelfRef
			face: RackFace
			/** Rows between the shelf's top U and the grabbed row. */
			grab: number
	  }
	/** A device sitting on a shelf. */
	| { kind: 'shelved'; device: ElevationShelfDeviceRef; shelf: ElevationShelfRef }

/** Where a drop would put the dragged item. */
export type DropTarget =
	| {
			kind: 'move'
			/** Elevation face under the pointer. */
			face: RackFace
			position_u: number
			/** Mount face the item ends up with. */
			mount_face: RackFace | null
			valid: boolean
	  }
	| { kind: 'swap'; face: RackFace; other: ElevationDeviceRef; valid: boolean }
	/** Onto a shelf. */
	| { kind: 'shelf'; face: RackFace; shelf: ElevationShelfRef }
	/** Out of the rack (a drop zone outside the elevation). */
	| { kind: 'unrack' }

/** Drag state shared by both faces of one elevation and outside drop zones. */
export interface RackDrag {
	item: Accessor<DragItem | null>
	target: Accessor<DropTarget | null>
	start: (item: DragItem) => void
	over: (target: DropTarget | null) => void
	end: () => void
}

export function createRackDrag(): RackDrag {
	const [item, setItem] = createSignal<DragItem | null>(null)
	const [target, setTarget] = createSignal<DropTarget | null>(null)
	return {
		item,
		target,
		start: (next: DragItem): void => {
			setItem(next)
			setTarget(null)
		},
		over: (next: DropTarget | null): void => {
			setTarget(next)
		},
		end: (): void => {
			setItem(null)
			setTarget(null)
		},
	}
}

/** U rows the dragged item occupies once mounted. */
function item_height(item: DragItem): number {
	switch (item.kind) {
		case 'device':
			return item.device.u_height
		case 'shelf':
			return item.shelf.mount_height + item.shelf.reserved_height
		case 'shelved':
			return 0
	}
}

/**
 * Starts a drag on the block under `e`: row of `rows` that was grabbed,
 * with the block itself as drag image.
 */
function grab_block(e: DragEvent, rows: number, label: string): number {
	const block = e.currentTarget as HTMLElement
	const rect = block.getBoundingClientRect()
	const rowHeight = rect.height / Math.max(1, rows)
	const grab = Math.min(rows - 1, Math.max(0, Math.floor((e.clientY - rect.top) / rowHeight)))
	if (e.dataTransfer) {
		e.dataTransfer.effectAllowed = 'move'
		// Firefox only starts a drag that carries data.
		e.dataTransfer.setData('text/plain', label)
		e.dataTransfer.setDragImage(block, e.clientX - rect.left, e.clientY - rect.top)
	}
	return grab
}

type Segment =
	| { kind: 'free'; u: number }
	| {
			kind: 'device'
			device: ElevationDeviceRef
			rows: number
			shelf?: ElevationShelfRef
			/** Back side of a full-depth device mounted on the other face. */
			rear: boolean
	  }
	| {
			kind: 'shelf'
			shelf: ElevationShelfRef
			first_u: number
			last_u: number
			rows: number
			/** True when the block covers the mount hardware (plate row shown). */
			plate: boolean
	  }
	| {
			kind: 'mount'
			shelf: ElevationShelfRef
			u: number
			/** Topmost row of a shelf without reserve: carries the shelf label. */
			label: boolean
	  }

/**
 * Groups top-down units into block segments for one face. Shelf blocks span
 * their full footprint (see `shelf_block_span` for usable mounts that are
 * taken); a leftover free row of a taken usable mount renders as a mount
 * bar.
 */
function segments_for_face(
	units: ElevationUnit[],
	shelves: ElevationShelfRef[],
	face: RackFace,
): Segment[] {
	const segments: Segment[] = []
	let i = 0
	while (i < units.length) {
		const unit = units[i] as ElevationUnit
		const candidates = [
			shelf_for_face(unit, face),
			...shelves.filter((s) => s.mount_usable && shelf_on_face(s, face)),
		]
		let shelf: ElevationShelfRef | undefined
		let blocked: USpan | null = null
		for (const candidate of candidates) {
			const span = candidate ? shelf_block_span(candidate, units, face) : null
			if (candidate && span && covers(span, unit.u)) {
				shelf = candidate
				blocked = span
				break
			}
		}
		if (shelf && blocked) {
			// Consume every unit inside this shelf's blocked range (units are
			// contiguous, one per U) as one block.
			let rows = 0
			while (
				i + rows < units.length &&
				covers(blocked, (units[i + rows] as ElevationUnit).u)
			) {
				rows += 1
			}
			segments.push({
				kind: 'shelf',
				shelf,
				first_u: blocked.first,
				last_u: blocked.last,
				rows,
				plate: shelf.mount_height > 0 && blocked.first === shelf.position_u,
			})
			i += rows
			continue
		}
		const kind = row_kind(unit, face)
		const device = device_for_face(unit, face)
		if (kind === 'free' || !device) {
			// An usable shelf mount without a device renders as a thin bar.
			const mount = shelves.find(
				(s) => s.mount_usable && shelf_on_face(s, face) && covers(shelf_mount(s), unit.u),
			)
			if (mount) {
				segments.push({
					kind: 'mount',
					shelf: mount,
					u: unit.u,
					label: mount.reserved_height === 0 && unit.u === shelf_mount(mount).last,
				})
				i += 1
				continue
			}
			segments.push({ kind: 'free', u: unit.u })
			i += 1
			continue
		}
		const deviceShelf = shelves.find(
			(s) =>
				s.mount_usable &&
				shelf_on_face(s, face) &&
				covers(shelf_mount(s), device.position_u),
		)
		segments.push({
			kind: 'device',
			device,
			rows: device.u_height,
			shelf: deviceShelf,
			rear: is_rear_view(device, face),
		})
		i += device.u_height
	}
	return segments
}

/** Gutter cells for the U range a block spans (top-down from `topU`). */
function BlockGutters(props: { topU: number; row: number; rows: number }): JSX.Element {
	return (
		<For each={Array.from({ length: props.rows }, (_, k) => props.topU - k)}>
			{(u: number, k: () => number): JSX.Element => (
				<li
					class="rack-u-gutter-row"
					style={{ 'grid-row': `${props.row + k()}`, 'grid-column': '1' }}
					aria-hidden="true"
				>
					<span class="rack-u-gutter">{u}</span>
				</li>
			)}
		</For>
	)
}

/** Callbacks for placing devices on / taking them off a shelf. */
interface ShelfDeviceActions {
	on_add_shelf_device: (shelf: ElevationShelfRef) => void
	on_select_shelf_device: (shelf: ElevationShelfRef) => void
	on_remove_shelf_device: (device: ElevationShelfDeviceRef, shelf: ElevationShelfRef) => void
}

/**
 * Devices sitting on a shelf as removable chips, plus a hover action to select
 * an existing device to put on it. With `info`, chips that do not fit give way
 * to a "+N" button that lists all devices.
 */
function ShelfDevices(props: {
	shelf: ElevationShelfRef
	actions: ShelfDeviceActions
	/** Only the chips; the host row renders its own actions. */
	chips_only?: boolean
	/** Extra hover actions (U-mounting into an usable mount). */
	mount_actions?: JSX.Element
	/** Hide the remove / add / select actions. */
	readonly?: boolean
	/** Makes the chips draggable onto other shelves. */
	drag?: RackDrag
	face: RackFace
	info?: DeviceInfo
}): JSX.Element {
	const label = (): string => shelf_name(props.shelf)
	function startDrag(e: DragEvent, device: ElevationShelfDeviceRef): void {
		// The shelf block around the chip is draggable too.
		e.stopPropagation()
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move'
			e.dataTransfer.setData('text/plain', device.name)
		}
		props.drag?.start({ kind: 'shelved', device, shelf: props.shelf })
	}
	function shelvedTitle(device: ElevationShelfDeviceRef): string {
		const base = t('elevation.shelvedTitle', {
			name: device.name,
			model: device.device_type_model,
			role: role_label(device),
		})
		return props.drag ? `${base}\n${t('elevation.shelvedDragHint')}` : base
	}

	const [hiddenCount, setHiddenCount] = createSignal(0)
	const moreKey = (): string => `${props.face}:shelf:${props.shelf.id}`
	const moreLabel = (): string => t('elevation.showShelfDevices', { name: label() })
	let list!: HTMLUListElement
	let more: HTMLLIElement | undefined
	function fit(): void {
		if (more) {
			setHiddenCount(fit_chips(list, more))
		}
	}
	onMount(() => {
		if (!more || !list.parentElement) {
			return
		}
		const observer = new ResizeObserver(fit)
		observer.observe(list.parentElement)
		onCleanup(() => observer.disconnect())
	})
	createEffect(on(() => props.shelf.devices, fit))

	return (
		<ul
			ref={list}
			class="rack-shelf-devices"
			aria-label={t('elevation.devicesOnShelf', { name: label() })}
		>
			<For each={props.shelf.devices}>
				{(device: ElevationShelfDeviceRef): JSX.Element => (
					<li
						class="rack-shelf-device"
						classList={{
							'rack-u-movable': props.drag !== undefined,
							'rack-u-dragging': chip_dragged(props.drag, device),
						}}
						title={shelvedTitle(device)}
						draggable={props.drag !== undefined}
						onDragStart={(e: DragEvent): void => startDrag(e, device)}
						onDragEnd={(e: DragEvent): void => {
							e.stopPropagation()
							props.drag?.end()
						}}
					>
						<a href={`/devices/${device.id}`} class="rack-shelf-device-link">
							<span class="rack-shelf-device-name">
								<RoleIcon icon={device.role_icon} />
								{device.name}
							</span>
							<span class="rack-shelf-device-model">{device.device_type_model}</span>
						</a>
						<Show when={props.info}>
							{(info: Accessor<DeviceInfo>): JSX.Element => (
								<InfoButton info={info()} face={props.face} device={device} />
							)}
						</Show>
						<Show when={props.readonly !== true}>
							<button
								type="button"
								class="rack-shelf-device-remove"
								aria-label={t('elevation.removeFromShelf', { name: device.name })}
								title={t('elevation.removeFromShelfTitle', { name: device.name })}
								onClick={() =>
									props.actions.on_remove_shelf_device(device, props.shelf)
								}
							>
								×
							</button>
						</Show>
					</li>
				)}
			</For>
			<Show when={props.info}>
				{(info: Accessor<DeviceInfo>): JSX.Element => (
					<li ref={more} class="rack-shelf-more" hidden>
						<button
							type="button"
							data-info-key={moreKey()}
							aria-label={moreLabel()}
							title={moreLabel()}
							aria-haspopup="dialog"
							aria-expanded={info().open === moreKey()}
							draggable={true}
							onDragStart={cancel_drag}
							onClick={() => info().toggle_shelf(props.shelf.id, moreKey())}
						>
							+{hiddenCount()}
						</button>
					</li>
				)}
			</Show>
			<Show when={!props.chips_only && props.readonly !== true}>
				<li class="rack-shelf-device-actions">
					<button
						type="button"
						class="rack-free-btn"
						aria-label={t('elevation.addDeviceToShelf')}
						title={t('elevation.addDeviceToShelfTitle', { name: label() })}
						onClick={() => props.actions.on_add_shelf_device(props.shelf)}
					>
						{t('elevation.addDeviceShort')}
					</button>
					<button
						type="button"
						class="rack-free-btn"
						aria-label={t('elevation.selectDeviceForShelf')}
						title={t('elevation.selectDeviceForShelfTitle', { name: label() })}
						onClick={() => props.actions.on_select_shelf_device(props.shelf)}
					>
						{t('elevation.select')}
					</button>
					{props.mount_actions}
				</li>
			</Show>
		</ul>
	)
}

/** Callbacks and state of `RackElevation`, shared by its row components. */
interface ElevationProps {
	units: ElevationUnit[]
	shelves: ElevationShelfRef[]
	selected_u: number | null
	selected_face: RackFace | null
	on_select_u: (u: number, face: RackFace) => void
	on_select_device: (u: number, face: RackFace) => void
	on_add_device: (u: number, face: RackFace) => void
	on_add_shelf: (u: number, face: RackFace) => void
	shelf_actions: ShelfDeviceActions
	/** Read-only session: no add / select / remove actions. */
	readonly?: boolean
	/** Drag state shared with drop zones outside the elevation (e.g. unracked devices). */
	drag?: RackDrag
	/**
	 * Drag and drop: mounts a device (racked or from outside) so its bottom U
	 * is `position_u` on the mount face `face`. Without it devices are not
	 * draggable.
	 */
	on_move_device?: (device: ElevationDeviceRef, position_u: number, face: RackFace | null) => void
	/** Drop onto another mounted device: the two trade places. */
	on_swap_devices?: (device: ElevationDeviceRef, other: ElevationDeviceRef) => void
	/** Drag and drop of a shelf to bottom U `position_u`. Without it shelves are not draggable. */
	on_move_shelf?: (shelf: ElevationShelfRef, position_u: number, face: RackFace | null) => void
	/** Drop of a device onto a shelf. Without it shelf chips are not draggable. */
	on_shelve_device?: (device_id: number, shelf: ElevationShelfRef) => void
	/** Adds info buttons to devices (not in print). */
	device_info?: DeviceInfo
}

/** Whether the elevation allows dragging with `handler` set. */
function can_drag(elevation: ElevationProps, handler: unknown): boolean {
	return elevation.readonly !== true && handler !== undefined
}

/** Drag state for shelf chips, when they may be dragged. */
function chip_drag(elevation: ElevationProps, drag: RackDrag): RackDrag | undefined {
	return can_drag(elevation, elevation.on_shelve_device) ? drag : undefined
}

/** Whether the pending drop goes onto `shelf` shown on `face`. */
function shelf_targeted(drag: RackDrag, shelf: ElevationShelfRef, face: RackFace): boolean {
	const target = drag.target()
	return target?.kind === 'shelf' && target.face === face && target.shelf.id === shelf.id
}

/** Whether the shelved `device` is the item being dragged. */
function chip_dragged(drag: RackDrag | undefined, device: ElevationShelfDeviceRef): boolean {
	const item = drag?.item()
	return item?.kind === 'shelved' && item.device.id === device.id
}

/** Whether `shelf` is the item being dragged. */
function shelf_dragged(drag: RackDrag, shelf: ElevationShelfRef): boolean {
	const item = drag.item()
	return item?.kind === 'shelf' && item.shelf.id === shelf.id
}

/** Top U of a shelf's footprint. */
function shelf_top(shelf: ElevationShelfRef): number {
	return shelf_footprint(shelf).last
}

/** Props of one segment row: the elevation, its face and the grid row. */
interface RowProps<S extends Segment['kind']> {
	elevation: ElevationProps
	drag: RackDrag
	face: RackFace
	segment: Extract<Segment, { kind: S }>
	row: number
}

/** Hover action button of a free or mount row; `text` defaults to the label. */
function RowAction(props: {
	label: string
	text?: string
	title: string
	onClick: () => void
}): JSX.Element {
	return (
		<button
			type="button"
			class="rack-free-btn"
			aria-label={props.label}
			title={props.title}
			onClick={() => props.onClick()}
		>
			{props.text ?? props.label}
		</button>
	)
}

/** Grid placement of a block in the device column. */
function blockStyle(row: number, rows: number): JSX.CSSProperties {
	return { 'grid-row': rows === 1 ? `${row}` : `${row} / span ${rows}`, 'grid-column': '2' }
}

/** An empty unit: select, add a device or add a shelf there. */
function FreeRow(props: RowProps<'free'>): JSX.Element {
	const u = (): number => props.segment.u
	const at = (): { unit: string; face: string } => ({
		unit: u_label(u()),
		face: faceLabel(props.face),
	})
	const e = (): ElevationProps => props.elevation
	return (
		<>
			<BlockGutters topU={u()} row={props.row} rows={1} />
			<li
				class="rack-u rack-u-free"
				classList={{
					'rack-u-selected': e().selected_u === u() && e().selected_face === props.face,
				}}
				data-u={u()}
				style={blockStyle(props.row, 1)}
			>
				<span class="rack-u-body">
					<Show when={e().readonly !== true}>
						<div class="rack-free-actions">
							<RowAction
								label={t('elevation.selectDevice')}
								title={t('elevation.selectDeviceAt', at())}
								onClick={() => {
									e().on_select_u(u(), props.face)
									e().on_select_device(u(), props.face)
								}}
							/>
							<RowAction
								label={t('elevation.addDevice')}
								title={t('elevation.addDeviceAt', at())}
								onClick={() => e().on_add_device(u(), props.face)}
							/>
							<RowAction
								label={t('elevation.addShelf')}
								title={t('elevation.addShelfAt', at())}
								onClick={() => e().on_add_shelf(u(), props.face)}
							/>
						</div>
					</Show>
				</span>
			</li>
		</>
	)
}

/** A free unit inside an usable shelf mount: U-mount a device or shelve one. */
function MountRow(props: RowProps<'mount'>): JSX.Element {
	const s = (): ElevationShelfRef => props.segment.shelf
	const u = (): number => props.segment.u
	const e = (): ElevationProps => props.elevation
	const at = (): { unit: string; face: string } => ({
		unit: u_label(u()),
		face: faceLabel(props.face),
	})
	const movable = (): boolean => can_drag(e(), e().on_move_shelf)
	return (
		<>
			<BlockGutters topU={u()} row={props.row} rows={1} />
			<li
				class="rack-block rack-u-shelf-mount"
				classList={{
					'rack-u-movable': movable(),
					'rack-u-dragging': shelf_dragged(props.drag, s()),
					'rack-drop-onto': shelf_targeted(props.drag, s(), props.face),
				}}
				data-u={u()}
				data-shelf-id={s().id}
				style={blockStyle(props.row, 1)}
				title={t('elevation.mountFreeTitle', {
					mount: u_label(s().position_u),
					unit: u_label(u()),
				})}
				draggable={movable()}
				onDragStart={(ev: DragEvent): void => {
					grab_block(ev, 1, shelf_name(s()))
					props.drag.start({
						kind: 'shelf',
						shelf: s(),
						face: props.face,
						grab: shelf_top(s()) - u(),
					})
				}}
				onDragEnd={() => props.drag.end()}
			>
				<Show
					when={props.segment.label}
					fallback={<span class="rack-mount-slot">{t('elevation.mountFree')}</span>}
				>
					<a href={`/shelves/${s().id}/edit`} class="rack-shelf-plate">
						<span class="rack-dev-name">▤ {shelf_name(s())}</span>
						<span class="rack-dev-meta">{t('shelf.mountUsable')}</span>
					</a>
					<ShelfDevices
						shelf={s()}
						readonly={e().readonly}
						actions={e().shelf_actions}
						drag={chip_drag(e(), props.drag)}
						face={props.face}
						info={e().device_info}
						chips_only
					/>
				</Show>
				<Show when={e().readonly !== true}>
					<div class="rack-mount-actions">
						<RowAction
							label={t('elevation.addChildDevice')}
							text={t('elevation.addDevice')}
							title={t('elevation.addChildDeviceTitle', at())}
							onClick={() => e().on_add_device(u(), props.face)}
						/>
						<RowAction
							label={t('elevation.selectChildDevice')}
							text={t('elevation.selectDevice')}
							title={t('elevation.selectChildDeviceTitle', at())}
							onClick={() => e().on_select_device(u(), props.face)}
						/>
						<RowAction
							label={t('elevation.selectDeviceForShelf')}
							text={t('elevation.onShelf')}
							title={t('elevation.selectDeviceForShelfTitle', {
								name: shelf_name(s()),
							})}
							onClick={() => e().shelf_actions.on_select_shelf_device(s())}
						/>
					</div>
				</Show>
			</li>
		</>
	)
}

/** A shelf over its blocked range: hatched reserve above the mount plate. */
function ShelfBlock(props: RowProps<'shelf'> & { topU: number }): JSX.Element {
	const s = (): ElevationShelfRef => props.segment.shelf
	const e = (): ElevationProps => props.elevation
	const spans = (): { mount: string; mountHeight: number; reserved: number } => ({
		mount: u_label(s().position_u),
		mountHeight: s().mount_height,
		reserved: s().reserved_height,
	})
	const devices = (): JSX.Element => (
		<ShelfDevices
			shelf={s()}
			readonly={e().readonly}
			actions={e().shelf_actions}
			drag={chip_drag(e(), props.drag)}
			face={props.face}
			info={e().device_info}
		/>
	)
	const reserved = (): string => t('elevation.reserved', { count: s().reserved_height })
	const movable = (): boolean => can_drag(e(), e().on_move_shelf)
	/** Link title, with the drag hint when the shelf can be moved. */
	const hinted = (title: string): string =>
		movable() ? `${title}\n${t('elevation.shelfDragHint')}` : title
	function startDrag(ev: DragEvent): void {
		const row = grab_block(ev, props.segment.rows, shelf_name(s()))
		props.drag.start({
			kind: 'shelf',
			shelf: s(),
			face: props.face,
			grab: shelf_top(s()) - props.topU + row,
		})
	}
	return (
		<>
			<BlockGutters topU={props.topU} row={props.row} rows={props.segment.rows} />
			<li
				class="rack-block rack-u-shelf"
				classList={{
					'rack-u-movable': movable(),
					'rack-u-dragging': shelf_dragged(props.drag, s()),
					'rack-drop-onto': shelf_targeted(props.drag, s(), props.face),
				}}
				data-shelf-id={s().id}
				draggable={movable()}
				onDragStart={startDrag}
				onDragEnd={() => props.drag.end()}
				style={{
					...blockStyle(props.row, props.segment.rows),
					'grid-template-rows': shelf_display_rows(s(), props.segment.plate),
				}}
				aria-label={t('elevation.shelfBlock', {
					mount: u_label(s().position_u),
					first: u_label(props.segment.first_u),
					last: u_label(props.segment.last_u),
				})}
			>
				<Show
					when={props.segment.plate}
					fallback={
						<div
							class="rack-shelf-clearance"
							classList={{ 'rack-shelf-clearance-compact': props.segment.rows === 1 }}
						>
							<a
								href={`/shelves/${s().id}/edit`}
								class="rack-shelf-clearance-link"
								title={hinted(t('elevation.clearanceTitle', spans()))}
							>
								<span class="rack-dev-name">▤ {shelf_name(s())}</span>
								<span class="rack-shelf-caption">{reserved()}</span>
							</a>
							{devices()}
						</div>
					}
				>
					<Show when={s().reserved_height > 0}>
						<div
							class="rack-shelf-clearance"
							classList={{
								'rack-shelf-clearance-compact': s().reserved_height === 1,
							}}
							title={reserved()}
						>
							<span class="rack-shelf-caption">{reserved()}</span>
							{devices()}
						</div>
					</Show>
					<div
						class="rack-shelf-plate-row"
						classList={{ 'rack-shelf-plate-usable': s().mount_usable }}
					>
						<a
							href={`/shelves/${s().id}/edit`}
							class="rack-shelf-plate"
							title={hinted(
								t(
									s().reserved_height > 0
										? 'elevation.plateTitleReserved'
										: 'elevation.plateTitle',
									spans(),
								),
							)}
						>
							<span class="rack-dev-name">▤ {shelf_name(s())}</span>
							<Show when={s().mount_usable}>
								<span class="rack-dev-meta">{t('shelf.mountUsable')}</span>
							</Show>
						</a>
						<Show when={s().reserved_height === 0}>{devices()}</Show>
					</div>
				</Show>
			</li>
		</>
	)
}

/** A device spanning its U height, linking to its detail page. */
function DeviceBlock(props: RowProps<'device'> & { topU: number }): JSX.Element {
	const device = (): ElevationDeviceRef => props.segment.device
	const shelfUnit = (): string => u_label(props.segment.shelf?.position_u)
	const movable = (): boolean => can_drag(props.elevation, props.elevation.on_move_device)
	const title = (): string => {
		const base = t('elevation.deviceTitle', {
			name: device().name,
			model: device().device_type_model,
			role: role_label(device()),
			height: device().u_height,
		})
		return movable() ? `${base}\n${t('elevation.dragHint')}` : base
	}
	/** Validity of a pending swap onto this block; undefined: not targeted. */
	const swapTarget = (): boolean | undefined => {
		const target = props.drag.target()
		return target?.kind === 'swap' &&
			target.face === props.face &&
			target.other.id === device().id
			? target.valid
			: undefined
	}
	function startDrag(e: DragEvent): void {
		const grab = grab_block(e, props.segment.rows, device().name)
		props.drag.start({ kind: 'device', device: device(), face: props.face, grab })
	}
	const dragging = (): boolean => {
		const item = props.drag.item()
		return item?.kind === 'device' && item.device.id === device().id
	}
	return (
		<>
			<BlockGutters topU={props.topU} row={props.row} rows={props.segment.rows} />
			<li
				class="rack-block rack-u-device"
				classList={{
					'rack-u-device-rear': props.segment.rear,
					'rack-u-movable': movable(),
					'rack-u-dragging': dragging(),
					'rack-drop-swap': swapTarget() === true,
					'rack-drop-swap-invalid': swapTarget() === false,
				}}
				style={blockStyle(props.row, props.segment.rows)}
				data-device-id={device().id}
				draggable={movable()}
				onDragStart={startDrag}
				onDragEnd={() => props.drag.end()}
			>
				<DeviceLabel {...props} title={title()} shelfUnit={shelfUnit()} />
				<Show when={props.elevation.device_info}>
					{(info: Accessor<DeviceInfo>): JSX.Element => (
						<InfoButton info={info()} face={props.face} device={device()} />
					)}
				</Show>
			</li>
		</>
	)
}

/** Name, model and markers of a device block. */
function DeviceLabel(
	props: RowProps<'device'> & { title: string; shelfUnit: string },
): JSX.Element {
	const device = (): ElevationDeviceRef => props.segment.device
	const status = (): string => device().status ?? 'active'
	const shelfUnit = (): string => props.shelfUnit
	return (
		<a href={`/devices/${device().id}`} class="rack-dev" title={props.title}>
			<RoleIcon icon={device().role_icon} />
			<span class="rack-dev-name">{device().name}</span>
			<span class="rack-dev-meta">{device().device_type_model}</span>
			<Show when={props.segment.rear}>
				<span class="visually-hidden">{t('elevation.rearSide')}</span>
			</Show>
			<Show when={props.segment.shelf}>
				<span
					class="rack-child-shelf"
					title={t('elevation.onShelfTitle', {
						name: props.segment.shelf?.name || '',
						unit: shelfUnit(),
					})}
				>
					▤
					<span class="visually-hidden">
						{t('elevation.shelfUnit', { unit: shelfUnit() })}
					</span>
				</span>
			</Show>
			<Show when={status() !== 'active'}>
				<span class={`badge badge-${device().status}`}>{deviceStatusLabel(status())}</span>
			</Show>
		</a>
	)
}

/** One face of the rack: the unit grid with its segments. */
function ElevationFace(props: {
	elevation: ElevationProps
	drag: RackDrag
	face: RackFace
}): JSX.Element {
	const units = (): ElevationUnit[] => props.elevation.units
	const topU = (): number => (units().length > 0 ? (units()[0] as ElevationUnit).u : 0)
	const placed = (): { segment: Segment; row: number }[] => {
		let cursor = 1
		return segments_for_face(units(), props.elevation.shelves, props.face).map((segment) => {
			const row = cursor
			cursor += segment.kind === 'free' || segment.kind === 'mount' ? 1 : segment.rows
			return { segment, row }
		})
	}

	function render(placement: { segment: Segment; row: number }): JSX.Element {
		const { segment, row } = placement
		const common = { elevation: props.elevation, drag: props.drag, face: props.face, row }
		// Blocks count their gutter down from the U at their top row.
		const blockTop = topU() - (row - 1)
		switch (segment.kind) {
			case 'free':
				return <FreeRow {...common} segment={segment} />
			case 'mount':
				return <MountRow {...common} segment={segment} />
			case 'shelf':
				return <ShelfBlock {...common} segment={segment} topU={blockTop} />
			case 'device':
				return <DeviceBlock {...common} segment={segment} topU={blockTop} />
		}
	}

	/** Mounted device by id, for the block under the pointer. */
	function deviceById(id: number): ElevationDeviceRef | undefined {
		for (const unit of units()) {
			const found = unit_devices(unit).find((device) => device.id === id)
			if (found) {
				return found
			}
		}
		return undefined
	}

	/** Shelf of the block under the pointer. */
	function shelfAt(e: DragEvent): ElevationShelfRef | undefined {
		const block = (e.target as Element | null)?.closest<HTMLElement>('[data-shelf-id]')
		const id = block ? Number(block.dataset.shelfId) : undefined
		return props.elevation.shelves.find((shelf) => shelf.id === id)
	}

	/** Mount target for a device or shelf: the U under the pointer. */
	function moveTarget(
		e: DragEvent,
		item: Extract<DragItem, { kind: 'device' | 'shelf' }>,
	): DropTarget | null {
		const list = e.currentTarget as HTMLElement
		const count = units().length
		if (count === 0) {
			return null
		}
		const rect = list.getBoundingClientRect()
		const row = Math.floor(
			((e.clientY - rect.top - list.clientTop) / list.clientHeight) * count,
		)
		const pointerU = topU() - Math.min(count - 1, Math.max(0, row))
		const position_u = pointerU + item.grab - item_height(item) + 1
		// Within its face column an item keeps its mount face; dropped on the
		// other column (or from outside the rack) it is mounted on that face.
		const current = item.kind === 'device' ? item.device.face : item.shelf.face
		const mount_face = item.face === props.face ? current : props.face
		const { units: all, shelves } = props.elevation
		return {
			kind: 'move',
			face: props.face,
			position_u,
			mount_face,
			valid:
				item.kind === 'device'
					? can_place(all, shelves, item.device, position_u, mount_face)
					: can_place_shelf(all, shelves, item.shelf, position_u, mount_face),
		}
	}

	/** What dropping the dragged item at the pointer would do. */
	function dropTarget(e: DragEvent, item: DragItem): DropTarget | null {
		const shelf = shelfAt(e)
		const onto: DropTarget | null =
			shelf &&
			props.elevation.on_shelve_device !== undefined &&
			item.kind !== 'shelf' &&
			!(item.kind === 'shelved' && item.shelf.id === shelf.id)
				? { kind: 'shelf', face: props.face, shelf }
				: null
		if (item.kind === 'shelved') {
			return onto
		}
		if (item.kind === 'device' && item.face !== null) {
			const block = (e.target as Element | null)?.closest<HTMLElement>('[data-device-id]')
			const other = block ? deviceById(Number(block.dataset.deviceId)) : undefined
			if (other && other.id !== item.device.id) {
				const { units: all, shelves } = props.elevation
				const valid = can_swap(all, shelves, item.device, other)
				return { kind: 'swap', face: props.face, other, valid }
			}
		}
		const move = moveTarget(e, item)
		// A device that cannot mount there goes onto the shelf under the pointer.
		return move?.kind === 'move' && !move.valid && onto ? onto : move
	}

	function onDragOver(e: DragEvent): void {
		const item = props.drag.item()
		if (!item) {
			return
		}
		const target = dropTarget(e, item)
		props.drag.over(target)
		if (target && !('valid' in target && !target.valid)) {
			e.preventDefault()
			if (e.dataTransfer) {
				e.dataTransfer.dropEffect = 'move'
			}
		}
	}

	function onDragLeave(e: DragEvent): void {
		if (!drag_inside(e, e.currentTarget as HTMLElement)) {
			props.drag.over(null)
		}
	}

	function onDrop(e: DragEvent): void {
		const item = props.drag.item()
		const target = item ? dropTarget(e, item) : null
		props.drag.end()
		if (!item || !target) {
			return
		}
		e.preventDefault()
		const elevation = props.elevation
		if (target.kind === 'swap' && item.kind === 'device') {
			if (target.valid) {
				elevation.on_swap_devices?.(item.device, target.other)
			}
			return
		}
		if (target.kind === 'shelf' && item.kind !== 'shelf') {
			elevation.on_shelve_device?.(item.device.id, target.shelf)
			return
		}
		if (target.kind !== 'move' || !target.valid) {
			return
		}
		if (item.kind === 'device') {
			const unchanged =
				target.position_u === item.device.position_u &&
				target.mount_face === item.device.face
			if (!unchanged) {
				elevation.on_move_device?.(item.device, target.position_u, target.mount_face)
			}
		} else if (item.kind === 'shelf') {
			const unchanged =
				target.position_u === item.shelf.position_u && target.mount_face === item.shelf.face
			if (!unchanged) {
				elevation.on_move_shelf?.(item.shelf, target.position_u, target.mount_face)
			}
		}
	}

	/** Grid rows the move preview covers, clipped to the rack. */
	const preview = (): { row: number; rows: number; valid: boolean } | null => {
		const target = props.drag.target()
		const item = props.drag.item()
		if (!item || target?.kind !== 'move' || target.face !== props.face) {
			return null
		}
		const height = Math.max(1, item_height(item))
		const first = Math.max(1, topU() - (target.position_u + height - 1) + 1)
		const last = Math.min(units().length, topU() - target.position_u + 1)
		return first > last ? null : { row: first, rows: last - first + 1, valid: target.valid }
	}

	return (
		<section
			class="rack-elev-face"
			aria-label={t('elevation.section', { face: faceLabel(props.face) })}
		>
			<h4 class="rack-face-title">{faceLabel(props.face)}</h4>
			<ol
				class="rack-elev"
				style={{ 'grid-template-rows': `repeat(${units().length}, var(--rack-row-h))` }}
				onDragOver={onDragOver}
				onDragLeave={onDragLeave}
				onDrop={onDrop}
			>
				<For each={placed()}>{render}</For>
				<Show when={preview()}>
					{(at: () => { row: number; rows: number; valid: boolean }): JSX.Element => (
						<li
							class="rack-drop-preview"
							classList={{ 'rack-drop-invalid': !at().valid }}
							style={blockStyle(at().row, at().rows)}
							aria-hidden="true"
						/>
					)}
				</Show>
			</ol>
		</section>
	)
}

/**
 * The elevation for printing: no hover, selection, drag, add or edit actions.
 * `rowHeight` is a CSS length per U, so tall racks still fit the page.
 */
export function StaticRackElevation(props: {
	units: ElevationUnit[]
	shelves: ElevationShelfRef[]
	faces?: RackFace[]
	rowHeight?: string
}): JSX.Element {
	const ignore = (): void => {}
	return (
		<div class="rack-elev-static" style={{ '--print-row-h': props.rowHeight }}>
			<RackElevation
				units={props.units}
				shelves={props.shelves}
				faces={props.faces}
				readonly
				selected_u={null}
				selected_face={null}
				on_select_u={ignore}
				on_select_device={ignore}
				on_add_device={ignore}
				on_add_shelf={ignore}
				shelf_actions={{
					on_add_shelf_device: ignore,
					on_select_shelf_device: ignore,
					on_remove_shelf_device: ignore,
				}}
			/>
		</div>
	)
}

/**
 * NetBox-like visual rack elevation with front and rear side by side.
 * Block layout: one gutter cell per U, devices span their U height, shelves
 * span their blocked range (mount plate plus hatched reserve above).
 */
export function RackElevation(props: ElevationProps & { faces?: RackFace[] }): JSX.Element {
	const drag = props.drag ?? createRackDrag()
	return (
		<div class="rack-elev-dual" data-testid="rack-elevation">
			<For each={props.faces ?? FACES}>
				{(face: RackFace): JSX.Element => (
					<ElevationFace elevation={props} drag={drag} face={face} />
				)}
			</For>
		</div>
	)
}
