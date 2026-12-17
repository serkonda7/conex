import { Result } from 'better-result'
import type { JSX } from 'solid-js'
import { createMemo, createResource, createSignal } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { type DeviceRow, fetch_devices } from '../../api/devices'
import { Combobox } from '../../components/combobox'
import { InlineError } from '../../components/feedback'
import type { FormOption } from '../../components/form'
import { Modal, ModalFormActions } from '../../components/modal'
import { t, tp } from '../../i18n'
import { deviceRoleIcon } from '../../lib/icons'
import { useAction } from '../../lib/resource'
import { DeviceAvailability, type DeviceScope } from '../devices/availability'
import { devicePickerFilters, type PickerSelection } from '../devices/device_search'
import { PickerToolbar } from '../devices/picker_filters'

export interface RackDeviceDialogProps {
	title: string
	/** Rack tenant: only its devices are candidates. */
	tenant_id: number | null | undefined
	/** Start U mounting with the rack-mountable filter selected. */
	mountable: boolean
	/** Where a candidate already sits (e.g. its rack placement), shown as detail. */
	get_note: (device: DeviceRow) => string | undefined
	/** Places the device; the dialog stays open on error. */
	on_select: (device: DeviceRow) => Promise<Result<unknown, Error>>
	on_close: () => void
}

/**
 * Picks an existing device to place at a free U or onto a shelf of the rack:
 * a searchable device dropdown, then Save.
 */
export function RackDeviceDialog(props: RackDeviceDialogProps): JSX.Element {
	const [selection, setSelection] = createSignal<PickerSelection>({
		mountable: props.mountable || undefined,
	})
	const [scope, setScope] = createSignal<DeviceScope>('available')
	const [deviceId, setDeviceId] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)

	const [devices] = createResource(
		() => devicePickerFilters(props.tenant_id, scope() === 'available', selection()),
		async (filters) => {
			const res = await fetch_all_pages((page) =>
				fetch_devices({
					...page,
					...filters,
				}),
			)
			if (Result.isError(res)) {
				setError(res.error.message)
				return []
			}
			return res.value
		},
	)
	/** Device type and the current placement, each in its own detail column. */
	const options = createMemo((): FormOption[] =>
		(devices() ?? []).map((device) => ({
			value: device.id,
			label: device.name,
			icon: deviceRoleIcon(device.device_role_icon),
			detail: [device.device_type_model, props.get_note(device) ?? ''],
		})),
	)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const device = (devices() ?? []).find((row) => String(row.id) === deviceId())
		if (!device) {
			return
		}
		if (await save.run(() => props.on_select(device))) {
			props.on_close()
		}
	}

	return (
		<Modal title={props.title} class="rack-device-dialog" on_close={props.on_close}>
			<PickerToolbar
				tenant={props.tenant_id}
				selection={selection()}
				onFilter={(filters: PickerSelection) => {
					setDeviceId('')
					setError(null)
					setSelection(filters)
				}}
			>
				<DeviceAvailability
					value={scope()}
					onChange={(value: DeviceScope) => {
						setDeviceId('')
						setError(null)
						setScope(value)
					}}
				/>
			</PickerToolbar>
			<form class="form-stacked" onSubmit={handleSave}>
				<Combobox
					id="rack-place-device"
					ariaLabel={tp('entity.device', 1)}
					required
					autofocus
					value={deviceId()}
					onChange={setDeviceId}
					options={devices.loading ? [] : options()}
					placeholder={t('rack.searchDevices')}
				/>
				<ModalFormActions
					disabled={deviceId() === '' || save.pending()}
					on_close={props.on_close}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
