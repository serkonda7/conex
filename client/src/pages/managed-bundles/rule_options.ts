/**
 * Picker options and id → name lookups of the id fields of managed-bundle
 * rules (device role, device type, manufacturer, site). Every row is loaded,
 * not just the first page: stored rules may name any of them.
 */
import type { Result } from 'better-result'
import type { BundleRuleIdField } from 'shared/src/schemas'
import { createMemo } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { type DeviceRoleListRow, fetch_device_roles } from '../../api/device_roles'
import {
	type DeviceTypeListRow,
	fetch_all_device_types,
	fetch_manufacturers,
	type ManufacturerListRow,
} from '../../api/templates'
import { fetch_sites, fetch_tenants, type SiteRow, type TenantWithCounts } from '../../api/tenancy'
import type { FormOption } from '../../components/form'
import { treeIcons, treePaths } from '../../components/tree_name'
import { deviceRoleLabel } from '../../i18n/labels'
import { deviceRoleIcon } from '../../lib/icons'
import { useNameOf } from '../../lib/lookup'
import { createRows, type ErrorSink } from '../../lib/resource'

// Module-level loaders, so pages share their cached rows.
const loadRoles = (): Promise<Result<DeviceRoleListRow[], Error>> =>
	fetch_all_pages((page) => fetch_device_roles(page))
const loadManufacturers = (): Promise<Result<ManufacturerListRow[], Error>> =>
	fetch_all_pages((page) => fetch_manufacturers(page))
const loadDeviceTypes = (): Promise<Result<DeviceTypeListRow[], Error>> => fetch_all_device_types()
const loadSites = (): Promise<Result<SiteRow[], Error>> =>
	fetch_all_pages((page) => fetch_sites(page))
const loadTenants = (): Promise<Result<TenantWithCounts[], Error>> =>
	fetch_all_pages((page) => fetch_tenants(page))

export interface RuleOptions {
	/** Picker options of an id field. */
	options: (field: BundleRuleIdField) => FormOption[]
	/** Display name of an id; the raw id while loading or when unknown. */
	name: (field: BundleRuleIdField, id: number) => string
	/** Localized name of a device role (built-in roles), or undefined when unknown. */
	roleLabel: (id: number) => string | undefined
	/** Refetches the rows of a field (`MultiCombobox.onOpen`). */
	reload: (field: BundleRuleIdField) => Promise<void>
}

export function useRuleOptions(onError?: ErrorSink): RuleOptions {
	const [roles, { refetch: refetchRoles }] = createRows(loadRoles, onError)
	const [manufacturers, { refetch: refetchManufacturers }] = createRows(
		loadManufacturers,
		onError,
	)
	const [types, { refetch: refetchTypes }] = createRows(loadDeviceTypes, onError)
	const [sites, { refetch: refetchSites }] = createRows(loadSites, onError)
	const [tenants] = createRows(loadTenants, onError)
	const manufacturerName = useNameOf(manufacturers)
	const tenantName = useNameOf(tenants)

	const all = createMemo((): Record<BundleRuleIdField, FormOption[]> => {
		const roleRows = roles() ?? []
		const paths = treePaths(roleRows, deviceRoleLabel)
		const icons = treeIcons(roleRows)
		return {
			device_role: roleRows.map((role) => ({
				value: role.id,
				label: paths.get(role.id) ?? deviceRoleLabel(role),
				icon: deviceRoleIcon(icons.get(role.id)),
			})),
			device_type: (types() ?? []).map((type) => ({
				value: type.id,
				label: `${manufacturerName(type.manufacturer_id)} ${type.model}`,
			})),
			manufacturer: (manufacturers() ?? []).map((m) => ({ value: m.id, label: m.name })),
			// Sites of different tenants may share a name.
			site: (sites() ?? []).map((site) => ({
				value: site.id,
				label: site.name,
				detail: site.tenant_id === null ? '' : tenantName(site.tenant_id),
			})),
		}
	})
	const names = createMemo(
		(): Record<BundleRuleIdField, Map<number, string>> =>
			Object.fromEntries(
				Object.entries(all()).map(([field, options]) => [
					field,
					new Map(options.map((o) => [Number(o.value), o.label])),
				]),
			) as Record<BundleRuleIdField, Map<number, string>>,
	)
	const roleLabels = createMemo(
		() => new Map((roles() ?? []).map((role) => [role.id, deviceRoleLabel(role)])),
	)
	const refetch: Record<BundleRuleIdField, () => Promise<void>> = {
		device_role: refetchRoles,
		device_type: async () => {
			await Promise.all([refetchTypes(), refetchManufacturers()])
		},
		manufacturer: refetchManufacturers,
		site: refetchSites,
	}

	return {
		options: (field: BundleRuleIdField): FormOption[] => all()[field],
		name: (field: BundleRuleIdField, id: number): string =>
			names()[field].get(id) ?? String(id),
		roleLabel: (id: number): string | undefined => roleLabels().get(id),
		reload: (field: BundleRuleIdField): Promise<void> => refetch[field](),
	}
}
