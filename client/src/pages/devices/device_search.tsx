import { Result } from 'better-result'
import type { JSX } from 'solid-js'
import { type DeviceListDevice, fetch_devices } from '../../api/devices'
import { IconLabel } from '../../components/icon_label'
import type { ObjectSearchProps } from '../../components/object_selector'
import { deviceRoleIcon } from '../../lib/icons'

/** Skip fully excluded pages so a filtered page never looks like the end of the list. */
export function deviceLoader(
	tenant: number | null | undefined,
	include: (device: DeviceListDevice) => boolean,
	available = false,
): ObjectSearchProps<DeviceListDevice>['load'] {
	return async (search: string, page: number) => {
		for (;;) {
			const res = await fetch_devices({
				search,
				page,
				limit: 30,
				tenant: tenant ?? undefined,
				available: available || undefined,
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
