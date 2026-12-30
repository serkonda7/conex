/** Device type and role choice of the import dialogs: the role follows the type's default. */
import { type Accessor, createEffect, createMemo, createSignal, type JSX, on } from 'solid-js'
import { type DeviceRoleListRow, fetch_device_roles } from '../../api/device_roles'
import type { DeviceTypeListRow } from '../../api/templates'
import { type FormOption, SelectField } from '../../components/form'
import { treeSubtrees } from '../../components/tree_name'
import { t, tp } from '../../i18n'
import { id_value } from '../../lib/form'
import { createRows } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { useDeviceTypeOptions } from '../device_types/options'
import { deviceRoleOptions } from '../device-roles/options'

export interface TypeRoleChoice {
	typeId: Accessor<string>
	roleId: Accessor<string>
	roles: Accessor<DeviceRoleListRow[] | undefined>
	TypeField: () => JSX.Element
	RoleField: () => JSX.Element
}

/**
 * Starts with the type `initialType` picks from the loaded types (a value
 * already known shows right away) and that type's default role.
 *
 * `scopeRoleIds` limits the choice to these roles and their descendants, and
 * to types whose default role is one of them. Types without a default role
 * and the initial type stay available; empty: no limit.
 */
export function createTypeRoleChoice(
	initialType: (types: readonly DeviceTypeListRow[]) => number | null | undefined,
	setError: (message: string | null) => void,
	scopeRoleIds: Accessor<readonly number[]> = () => [],
): TypeRoleChoice {
	const [typeId, setTypeId] = createSignal(id_value(initialType([])))
	const [roleId, setRoleId] = createSignal('')
	const { types, options, reload } = useDeviceTypeOptions({}, setError)
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, setError)

	/** Selectable roles; null without a limit. */
	const scope = createMemo((): Set<number> | null =>
		scopeRoleIds().length === 0 ? null : treeSubtrees(roles() ?? [], scopeRoleIds()),
	)
	const inScope = (id: number): boolean => scope()?.has(id) ?? true

	const roleOptions = createMemo((): FormOption[] =>
		// Built from all roles, so ancestors outside the scope still label theirs.
		deviceRoleOptions(roles() ?? []).filter((option) => inScope(option.value as number)),
	)
	const typeOptions = createMemo((): FormOption[] => {
		const rows = types() ?? []
		const initial = initialType(rows)
		const suitable = new Set(
			rows
				.filter(
					(type) =>
						type.id === initial ||
						type.default_device_role_id === null ||
						inScope(type.default_device_role_id),
				)
				.map((type) => type.id),
		)
		return options().filter((option) => suitable.has(option.value as number))
	})

	/** Default role of the type; empty when it has none or it is not selectable. */
	function defaultRoleOf(id: string): string {
		const type = (types() ?? []).find((row) => row.id === parseId(id))
		const role = type?.default_device_role_id ?? null
		return role !== null && inScope(role) ? id_value(role) : ''
	}

	createEffect(
		// Whether a default role is selectable may show only once the roles are loaded.
		on([types, scope], ([rows]) => {
			if (typeId() === '') {
				setTypeId(id_value(initialType(rows ?? [])))
			}
			if (roleId() === '') {
				setRoleId(defaultRoleOf(typeId()))
			}
		}),
	)

	function handleTypeChange(value: string): void {
		const previous = defaultRoleOf(typeId())
		setTypeId(value)
		const next = defaultRoleOf(value)
		if (next && (!roleId() || roleId() === previous)) {
			setRoleId(next)
		}
	}

	return {
		typeId,
		roleId,
		roles,
		TypeField: () => (
			<SelectField
				id="import-device-type"
				label={tp('entity.deviceType', 1)}
				required
				autofocus
				value={typeId()}
				onChange={handleTypeChange}
				options={typeOptions()}
				emptyLabel={t('common.selectPlaceholder')}
				add={{ label: tp('entity.deviceType', 1), href: '/device-types/import' }}
				reload={reload}
			/>
		),
		RoleField: () => (
			<SelectField
				id="import-device-role"
				label={tp('entity.deviceRole', 1)}
				required
				value={roleId()}
				onChange={setRoleId}
				options={roleOptions()}
				emptyLabel={t('common.selectPlaceholder')}
				add={{ label: tp('entity.deviceRole', 1), href: '/device-roles/add' }}
				reload={refetchRoles}
			/>
		),
	}
}
