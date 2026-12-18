/**
 * Picker options and id → name lookups of the id fields of managed-bundle
 * rules (device role, manufacturer). Every row is loaded, not just the
 * first page: stored rules may name any of them.
 */
import type { Result } from 'better-result'
import type { BundleRuleIdField } from 'shared/src/schemas'
import { createMemo } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { type DeviceRoleListRow, fetch_device_roles } from '../../api/device_roles'
import { fetch_manufacturers, type ManufacturerListRow } from '../../api/templates'
import type { FormOption } from '../../components/form'
import { treePaths } from '../../components/tree_name'
import { deviceRoleLabel } from '../../i18n/labels'
import { createRows, type ErrorSink } from '../../lib/resource'
import { deviceRoleOptions } from '../device-roles/options'

// Module-level loaders, so pages share their cached rows.
const loadRoles = (): Promise<Result<DeviceRoleListRow[], Error>> =>
	fetch_all_pages((page) => fetch_device_roles(page))
const loadManufacturers = (): Promise<Result<ManufacturerListRow[], Error>> =>
	fetch_all_pages((page) => fetch_manufacturers(page))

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

	const all = createMemo((): Record<BundleRuleIdField, FormOption[]> => {
		return {
			device_role: deviceRoleOptions(roles() ?? []),
			manufacturer: (manufacturers() ?? []).map((m) => ({ value: m.id, label: m.name })),
		}
	})
	// Rule summaries name a role by its full `parent > child` path, as they
	// show no picker detail.
	const names = createMemo(
		(): Record<BundleRuleIdField, Map<number, string>> => ({
			device_role: treePaths(roles() ?? [], deviceRoleLabel),
			manufacturer: new Map(all().manufacturer.map((o) => [Number(o.value), o.label])),
		}),
	)
	const roleLabels = createMemo(
		() => new Map((roles() ?? []).map((role) => [role.id, deviceRoleLabel(role)])),
	)
	const refetch: Record<BundleRuleIdField, () => Promise<void>> = {
		device_role: refetchRoles,
		manufacturer: refetchManufacturers,
	}

	return {
		options: (field: BundleRuleIdField): FormOption[] => all()[field],
		name: (field: BundleRuleIdField, id: number): string =>
			names()[field].get(id) ?? String(id),
		roleLabel: (id: number): string | undefined => roleLabels().get(id),
		reload: (field: BundleRuleIdField): Promise<void> => refetch[field](),
	}
}
