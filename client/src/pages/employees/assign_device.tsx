import { IconMapPin, IconPlus, IconUsers } from '@tabler/icons-solidjs'
import { createSignal, type JSX, type Setter, Show } from 'solid-js'
import { type DeviceListDevice, update_device } from '../../api/devices'
import { IconLabel } from '../../components/icon_label'
import { Modal } from '../../components/modal'
import { t } from '../../i18n'
import { useAction } from '../../lib/resource'
import { DeviceAssignmentSearch } from '../devices/availability'

/** Where a picked device goes: to the employee personally, or to one of their desks. */
export type AssignTarget =
	{ kind: 'employee'; id: number; name: string } | { kind: 'desk'; id: number; name: string }

/** Show both kinds of existing commitments when browsing all devices. */
function currentNote(device: DeviceListDevice, target: AssignTarget): JSX.Element {
	const names = device.employees.map((employee) => employee.name)
	const path = [device.site_name, device.location_name, device.rack_name, device.floorplan_name]
		.filter(Boolean)
		.join(' › ')
	if (!path && !names.length) {
		return undefined
	}
	return (
		<>
			<Show when={names.length > 0}>
				<IconLabel icon={IconUsers}>
					{t('employee.assignedTo', { names: names.join(', ') })}
				</IconLabel>
			</Show>
			<Show when={path}>
				<IconLabel icon={IconMapPin}>
					{target.kind === 'desk' ? t('employee.moveFrom', { path }) : path}
				</IconLabel>
			</Show>
		</>
	)
}

/** Whether the device already is where `target` would put it. */
export function isAt(device: DeviceListDevice, target: AssignTarget): boolean {
	return target.kind === 'employee'
		? device.employee_ids.includes(target.id)
		: device.location_id === target.id && device.rack_id === null
}

/**
 * The patch that assigns the device: one more employee, or the desk as its
 * placement, which takes it out of a rack or off a shelf.
 */
export function assignPatch(
	device: DeviceListDevice,
	target: AssignTarget,
): Parameters<typeof update_device>[1] {
	return target.kind === 'employee'
		? { employee_ids: [...device.employee_ids, target.id] }
		: { location_id: target.id, rack_id: null, shelf_id: null, position_u: null, face: null }
}

/**
 * "Assign device" button of a device section: picks a device of `tenantId`
 * (edit permission only) and assigns it to the employee or desk.
 */
export function AssignDeviceButton(props: {
	target: AssignTarget
	tenantId: number | null | undefined
	setError: Setter<string | null>
}): JSX.Element {
	const [open, setOpen] = createSignal(false)
	const isDesk = (): boolean => props.target.kind === 'desk'
	const title = (): string =>
		t(isDesk() ? 'employee.moveDeviceTo' : 'employee.assignDeviceTo', {
			name: props.target.name,
		})
	const action = useAction(props.setError)
	const assign = async (device: DeviceListDevice): Promise<void> => {
		setOpen(false)
		await action.run(() => update_device(device.id, assignPatch(device, props.target)))
	}
	return (
		<>
			<button
				type="button"
				class="assign-device-button"
				aria-haspopup="dialog"
				aria-label={title()}
				disabled={
					props.tenantId === null || props.tenantId === undefined || action.pending()
				}
				onClick={() => setOpen(true)}
			>
				<IconLabel icon={IconPlus}>{t('employee.assignDevice')}</IconLabel>
			</button>
			<Show when={open()}>
				<Modal
					title={title()}
					class="object-selector"
					resizable
					on_close={() => setOpen(false)}
				>
					<DeviceAssignmentSearch
						tenant={props.tenantId}
						exclude={(device: DeviceListDevice) => isAt(device, props.target)}
						get_note={(device: DeviceListDevice) => currentNote(device, props.target)}
						on_select={(device: DeviceListDevice) => void assign(device)}
					/>
				</Modal>
			</Show>
		</>
	)
}
