import { Result } from 'better-result'
import type { DeviceListQuery } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { type DeviceListDevice, fetch_devices } from '../../api/devices'
import { IconLabel } from '../../components/icon_label'
import type { ObjectSearchProps } from '../../components/object_selector'
import { deviceRoleIcon } from '../../lib/icons'

export type PickerSelection = Pick<
	DeviceListQuery,
	'role' | 'device_type' | 'mountable' | 'site' | 'status'
>

/** Tenant and port scope stay independent of the editable filters. */
export function devicePickerFilters(
	tenant: number | null | undefined,
	available: boolean,
	selection: PickerSelection,
	compatibleWith?: number,
): Pick<DeviceListQuery, 'tenant' | 'available' | 'compatible_with'> & PickerSelection {
	return {
		...selection,
		compatible_with: compatibleWith,
		tenant: tenant ?? undefined,
		available: available || undefined,
	}
}

/** Skip fully excluded pages so a filtered page never looks like the end of the list. */
export function deviceLoader(
	filters: ReturnType<typeof devicePickerFilters> & Pick<DeviceListQuery, 'pass_through'>,
	include: (device: DeviceListDevice) => boolean,
): ObjectSearchProps<DeviceListDevice>['load'] {
	return async (search: string, page: number) => {
		for (;;) {
			const res = await fetch_devices({
				search,
				page,
				limit: 30,
				...filters,
			})
			if (Result.isError(res)) {
				return Result.err(res.error)
			}
			const items = res.value.items.filter(include)
			const more = page * res.value.limit < res.value.total
			if (items.length || !more) {
				return Result.ok({ items, next: more ? page + 1 : undefined })
			}
			page++
		}
	}
}

export function deviceLabel(device: DeviceListDevice): JSX.Element {
	return <IconLabel icon={deviceRoleIcon(device.device_role_icon)}>{device.name}</IconLabel>
}
