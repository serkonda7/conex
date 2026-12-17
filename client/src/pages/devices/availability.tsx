import { SegmentedControl } from '@serkonda7/solid-components'
import { createSignal, type JSX } from 'solid-js'
import type { DeviceListDevice } from '../../api/devices'
import { ObjectSearch } from '../../components/object_selector'
import { t } from '../../i18n'

import { deviceLabel, deviceLoader } from './device_search'

export type DeviceScope = 'available' | 'all'

export function DeviceAvailability(props: {
	value: DeviceScope
	onChange: (scope: DeviceScope) => void
}): JSX.Element {
	return (
		<SegmentedControl
			class="device-availability"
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
	exclude: (device: DeviceListDevice) => boolean
	get_note: (device: DeviceListDevice) => JSX.Element
	on_select: (device: DeviceListDevice) => void
}): JSX.Element {
	const [scope, setScope] = createSignal<DeviceScope>('available')
	return (
		<>
			<DeviceAvailability value={scope()} onChange={setScope} />
			<ObjectSearch
				placeholder={t('rack.searchDevices')}
				load={deviceLoader(
					props.tenant,
					(device: DeviceListDevice) => !props.exclude(device),
					scope() === 'available',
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
