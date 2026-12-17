import { SegmentedControl } from '@serkonda7/solid-components'
import type { Result } from 'better-result'
import { createSignal, type JSX } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { type DeviceListDevice, fetch_devices } from '../../api/devices'
import { ObjectSearch } from '../../components/object_selector'
import { t } from '../../i18n'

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
	const loader =
		(value: DeviceScope) =>
		async (search: string): Promise<Result<DeviceListDevice[], Error>> => {
			const res = await fetch_all_pages((page) =>
				fetch_devices({
					...page,
					search,
					tenant: props.tenant ?? undefined,
					available: value === 'available' || undefined,
				}),
			)
			return res.map((devices) => devices.filter((device) => !props.exclude(device)))
		}
	return (
		<>
			<DeviceAvailability value={scope()} onChange={setScope} />
			<ObjectSearch
				placeholder={t('rack.searchDevices')}
				load={loader(scope())}
				get_label={(device: DeviceListDevice) => device.name}
				get_detail={(device: DeviceListDevice) => device.device_type_model}
				get_note={props.get_note}
				on_select={props.on_select}
			/>
		</>
	)
}
