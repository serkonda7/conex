import { SegmentedControl } from '@serkonda7/solid-components'
import { createSignal, type JSX } from 'solid-js'
import type { DeviceListDevice } from '../../api/devices'
import { ObjectSearch } from '../../components/object_selector'
import { t } from '../../i18n'
import {
	deviceLabel,
	deviceLoader,
	devicePickerFilters,
	type PickerSelection,
} from './device_search'
import { PickerToolbar } from './picker_filters'

export type DeviceScope = 'available' | 'all'

export function DeviceAvailability(props: {
	value: DeviceScope
	onChange: (scope: DeviceScope) => void
}): JSX.Element {
	return (
		<SegmentedControl
			name="device-availability"
			ariaLabel={t('device.availability')}
			options={[
				{ value: 'available', label: t('device.available') },
				{ value: 'all', label: t('device.allDevices') },
			]}
			value={props.value}
			onChange={props.onChange}
		/>
	)
}

export function DeviceAssignmentSearch(props: {
	tenant: number | null | undefined
	initialFilters?: PickerSelection
	compatibleWith?: number
	exclude: (device: DeviceListDevice) => boolean
	get_note: (device: DeviceListDevice) => JSX.Element
	on_select: (device: DeviceListDevice) => void
}): JSX.Element {
	const [selection, setSelection] = createSignal<PickerSelection>(props.initialFilters ?? {})
	const [scope, setScope] = createSignal<DeviceScope>('available')
	return (
		<>
			<PickerToolbar tenant={props.tenant} selection={selection()} onFilter={setSelection}>
				<DeviceAvailability value={scope()} onChange={setScope} />
			</PickerToolbar>
			<ObjectSearch
				placeholder={t('rack.searchDevices')}
				load={deviceLoader(
					devicePickerFilters(
						props.tenant,
						scope() === 'available',
						selection(),
						props.compatibleWith,
					),
					(device: DeviceListDevice) => !props.exclude(device),
				)}
				empty_message={(search: string) =>
					scope() === 'available'
						? t(search ? 'device.noAvailableMatches' : 'device.noneAvailable')
						: t(search ? 'device.noMatches' : 'device.noEligible')
				}
				empty_action={
					scope() === 'available' ? (
						<button type="button" onClick={() => setScope('all')}>
							{t('device.showAll')}
						</button>
					) : undefined
				}
				get_label={deviceLabel}
				get_detail={(device: DeviceListDevice) => device.device_type_model}
				get_note={props.get_note}
				on_select={props.on_select}
			/>
		</>
	)
}
