/** Device type and role choice of the import dialogs: the role follows the type's default. */
import { type Accessor, createEffect, createSignal, type JSX, on } from 'solid-js'
import { type DeviceRoleListRow, fetch_device_roles } from '../../api/device_roles'
import type { DeviceTypeListRow } from '../../api/templates'
import { SelectField } from '../../components/form'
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
 */
export function createTypeRoleChoice(
	initialType: (types: readonly DeviceTypeListRow[]) => number | null | undefined,
	setError: (message: string | null) => void,
): TypeRoleChoice {
	const [typeId, setTypeId] = createSignal(id_value(initialType([])))
	const [roleId, setRoleId] = createSignal('')
	const { types, options, reload } = useDeviceTypeOptions({}, setError)
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, setError)

	const defaultRoleOf = (id: string): string =>
		id_value((types() ?? []).find((type) => type.id === parseId(id))?.default_device_role_id)

	createEffect(
		on(types, (rows) => {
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
				options={options()}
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
				options={deviceRoleOptions(roles() ?? [])}
				emptyLabel={t('common.selectPlaceholder')}
				add={{ label: tp('entity.deviceRole', 1), href: '/device-roles/add' }}
				reload={refetchRoles}
			/>
		),
	}
}
