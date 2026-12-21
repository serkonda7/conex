import type { DeviceListItem } from '../../api/devices'
import { SAVED_FILTER_PARAM } from '../../components/data_table'

/** Detail route of a device or virtual machine list row. */
export function deviceListHref(row: DeviceListItem): string {
	return row.kind === 'vm' ? `/devices/vm/${row.id}` : `/devices/${row.id}`
}

/** Role groups of the device tiles on the tenant and site pages. */
export type DeviceRoleGroup = 'pc' | 'server' | 'network' | 'other'

/** Built-in saved device-list filters of the role groups (migration 0067). */
const ROLE_GROUP_FILTERS: Record<DeviceRoleGroup, string> = {
	pc: 'PCs',
	server: 'Server & VMs',
	network: 'Netzwerkkomponenten',
	other: 'Sonstige Geräte',
}

/**
 * Active devices of a role group within `scope` (e.g. `tenant=<id>`): the
 * group's saved filter, with the `roles` (the list adds their child roles)
 * as fallback should that filter be renamed or deleted.
 */
export function deviceGroupHref(scope: string, group: DeviceRoleGroup, roles: number[]): string {
	const filter = encodeURIComponent(ROLE_GROUP_FILTERS[group])
	return `/devices?${scope}&status=active&role=${roles.join(',')}&${SAVED_FILTER_PARAM}=${filter}`
}
