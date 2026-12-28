import { IconGripVertical } from '@tabler/icons-solidjs'
import { createSignal, type JSX, Show } from 'solid-js'
import { type DeviceListDevice, type DeviceListItem, update_device } from '../../api/devices'
import { t } from '../../i18n'
import { drag_inside } from '../../lib/drag'
import { useAction } from '../../lib/resource'
import { deviceListHref } from '../devices/links'
import { type AssignTarget, assignPatch, isAt } from './assign_device'

/** Where devices are dragged from and dropped: the employee or one of their desks. */
export interface DevicePlace {
	target: AssignTarget
	/** Tenants whose devices may go there. */
	tenantIds: number[]
	/** Names of these tenants, as far as the user can see them. */
	tenantNames: string[]
}

/** Drag and drop of devices between the device sections of an employee page. */
export interface DeviceDrag {
	/** Whether devices can be moved on this page at all. */
	enabled: () => boolean
	/** Whether the device can be dragged. */
	movable: (device: DeviceListItem) => boolean
	/** Whether the device is being dragged out of the section of `from`. */
	dragging: (device: DeviceListItem, from: DevicePlace | undefined) => boolean
	start: (e: DragEvent, device: DeviceListItem, from: DevicePlace | undefined) => void
	end: () => void
	/** Whether the dragged device may be dropped at `place`. */
	accepts: (place: DevicePlace | undefined) => boolean
	/** Whether only its tenant keeps the dragged device out of `place`. */
	wrongTenant: (place: DevicePlace | undefined) => boolean
	/** Whether the dragged device is over `place`, so a drop moves it there. */
	isOver: (place: DevicePlace | undefined) => boolean
	over: (e: DragEvent, place: DevicePlace | undefined) => void
	leave: (e: DragEvent) => void
	drop: (e: DragEvent, place: DevicePlace | undefined) => void
}

function samePlace(a: DevicePlace | undefined, b: DevicePlace | undefined): boolean {
	return a?.target.kind === b?.target.kind && a?.target.id === b?.target.id
}

/**
 * The patch that moves a device: the assignment or placement at `to`, without
 * the one at `from`. Other employees keep the device.
 */
function movePatch(
	device: DeviceListDevice,
	from: AssignTarget,
	to: AssignTarget,
): Parameters<typeof update_device>[1] {
	const patch = isAt(device, to) ? {} : assignPatch(device, to)
	if (from.kind === to.kind) {
		return patch
	}
	return from.kind === 'employee'
		? { ...patch, employee_ids: device.employee_ids.filter((id) => id !== from.id) }
		: {
				...patch,
				location_id: null,
				rack_id: null,
				shelf_id: null,
				position_u: null,
				face: null,
			}
}

/** Drag state of the page; `enabled` tells whether devices can be moved at all. */
export function createDeviceDrag(
	enabled: () => boolean,
	setError: (message: string | null) => void,
): DeviceDrag {
	const [item, setItem] = createSignal<{ device: DeviceListDevice; from: DevicePlace } | null>(
		null,
	)
	const [target, setTarget] = createSignal<DevicePlace | null>(null)
	const action = useAction(setError)
	const movable = (device: DeviceListItem): device is DeviceListDevice =>
		enabled() && device.kind === 'device' && !action.pending()
	const isElsewhere = (place: DevicePlace | undefined): place is DevicePlace => {
		const dragged = item()
		return dragged !== null && place !== undefined && !samePlace(dragged.from, place)
	}
	const tenantFits = (place: DevicePlace): boolean => {
		const tenant = item()?.device.tenant_id
		return typeof tenant === 'number' && place.tenantIds.includes(tenant)
	}
	const accepts = (place: DevicePlace | undefined): place is DevicePlace =>
		isElsewhere(place) && tenantFits(place)
	const end = (): void => {
		setItem(null)
		setTarget(null)
	}
	return {
		enabled,
		accepts,
		// Without names the tenants are still loading.
		wrongTenant: (place: DevicePlace | undefined): boolean =>
			isElsewhere(place) && !tenantFits(place) && place.tenantNames.length > 0,
		movable,
		dragging: (device: DeviceListItem, from: DevicePlace | undefined): boolean => {
			const dragged = item()
			return (
				dragged !== null &&
				device.kind === 'device' &&
				dragged.device.id === device.id &&
				samePlace(dragged.from, from)
			)
		},
		start: (e: DragEvent, device: DeviceListItem, from: DevicePlace | undefined): void => {
			if (!from || !movable(device)) {
				return
			}
			if (e.dataTransfer) {
				e.dataTransfer.effectAllowed = 'move'
				e.dataTransfer.setData('text/plain', device.name)
				const row = (e.currentTarget as HTMLElement).closest('tr')
				if (row) {
					const rect = row.getBoundingClientRect()
					e.dataTransfer.setDragImage(row, e.clientX - rect.left, e.clientY - rect.top)
				}
			}
			setItem({ device, from })
		},
		end,
		isOver: (place: DevicePlace | undefined): boolean =>
			target() !== null && samePlace(target() ?? undefined, place),
		over: (e: DragEvent, place: DevicePlace | undefined): void => {
			if (!accepts(place)) {
				return
			}
			e.preventDefault()
			if (e.dataTransfer) {
				e.dataTransfer.dropEffect = 'move'
			}
			setTarget(place)
		},
		leave: (e: DragEvent): void => {
			if (!drag_inside(e, e.currentTarget as HTMLElement)) {
				setTarget(null)
			}
		},
		drop: (e: DragEvent, place: DevicePlace | undefined): void => {
			const dragged = item()
			const accepted = accepts(place)
			end()
			if (!dragged || !accepted) {
				return
			}
			e.preventDefault()
			const patch = movePatch(dragged.device, dragged.from.target, place.target)
			void action.run(() => update_device(dragged.device.id, patch))
		},
	}
}

/**
 * Name of a listed device, linking to it, behind a drag handle where devices
 * can be moved; rows that cannot be dragged keep the handle's space.
 */
export function DeviceNameLink(props: {
	device: DeviceListItem
	from: DevicePlace | undefined
	drag: DeviceDrag
}): JSX.Element {
	const movable = (): boolean => props.drag.movable(props.device)
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only drag; "Assign device" is the keyboard way.
		<span
			class="device-drag"
			classList={{
				'device-movable': movable(),
				'device-dragging': props.drag.dragging(props.device, props.from),
			}}
			title={movable() ? t('employee.deviceDragHint') : undefined}
			draggable={movable() ? true : undefined}
			onDragStart={(e: DragEvent) => props.drag.start(e, props.device, props.from)}
			onDragEnd={() => props.drag.end()}
		>
			<Show when={props.drag.enabled()}>
				<span class="device-drag-handle" aria-hidden="true">
					<IconGripVertical size={16} />
				</span>
			</Show>
			<a href={deviceListHref(props.device)}>{props.device.name}</a>
		</span>
	)
}

/**
 * Device section of the page that takes devices dragged from the other
 * sections; marked and labelled as a drop area while one is dragged, in gray
 * with the reason when the tenant of the device does not fit.
 */
export function DeviceDropSection(props: {
	id: string
	/** The label of the section's heading. */
	label: string
	place: DevicePlace | undefined
	drag: DeviceDrag
	children: JSX.Element
}): JSX.Element {
	const target = (): string =>
		props.place?.target.kind === 'desk' ? props.place.target.name : props.label
	return (
		<section
			class="component-section flat-table device-drop"
			id={props.id}
			aria-label={props.label}
			onDragOver={(e: DragEvent) => props.drag.over(e, props.place)}
			onDragLeave={(e: DragEvent) => props.drag.leave(e)}
			onDrop={(e: DragEvent) => props.drag.drop(e, props.place)}
		>
			{props.children}
			<Show when={props.drag.accepts(props.place)}>
				<div
					class="device-drop-area"
					classList={{ 'device-drop-over': props.drag.isOver(props.place) }}
				>
					<span>{t('employee.dropDevice', { name: target() })}</span>
				</div>
			</Show>
			<Show when={props.drag.wrongTenant(props.place)}>
				<div class="device-drop-area device-drop-blocked">
					<span>
						{t('employee.dropWrongTenant', {
							tenant: props.place?.tenantNames.join(' / ') ?? '',
						})}
					</span>
				</div>
			</Show>
		</section>
	)
}
