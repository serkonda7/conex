/**
 * Device-role select options: the role's name as label and its ancestors
 * (`Server > …`) as muted detail, so nested roles stay distinguishable,
 * each with its own or inherited icon.
 */
import type { DeviceRoleListRow } from '../../api/device_roles'
import type { FormOption } from '../../components/form'
import { treeAncestors, treeIcons } from '../../components/tree_name'
import { deviceRoleLabel } from '../../i18n/labels'
import { deviceRoleIcon } from '../../lib/icons'

export function deviceRoleOptions(roles: readonly DeviceRoleListRow[]): FormOption[] {
	const ancestors = treeAncestors(roles, deviceRoleLabel)
	const icons = treeIcons(roles)
	return roles.map((role) => ({
		value: role.id,
		label: deviceRoleLabel(role),
		detail: (ancestors.get(role.id) ?? []).join(' > '),
		icon: deviceRoleIcon(icons.get(role.id)),
	}))
}
