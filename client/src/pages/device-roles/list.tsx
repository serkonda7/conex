import { IconCheck } from '@tabler/icons-solidjs'
import { type JSX, Show } from 'solid-js'
import {
	type DeviceRoleListRow,
	type DeviceRoleSort,
	delete_device_role,
	fetch_device_roles,
} from '../../api/device_roles'
import { descriptionColumn } from '../../components/data_table'
import { IconLabel } from '../../components/icon_label'
import { EntityListPage, useEntityList, useQueryFilterList } from '../../components/list_page'
import { TreeName } from '../../components/tree_name'
import { t, tp } from '../../i18n'
import { deviceRoleLabel } from '../../i18n/labels'
import { createCollapsedTree } from '../../lib/collapsed_tree'
import { deviceRoleIcon } from '../../lib/icons'
import { typeTabs } from '../device_types/list'

/**
 * /device-roles — device role list: search, sortable columns, nested roles
 * indented under their parent and collapsible, and icon actions with delete
 * in a row menu.
 */
export function DeviceRolesPage(): JSX.Element {
	const [filterCanHostVms, setFilterCanHostVms] = useQueryFilterList('can_host_vms')
	const tree = createCollapsedTree('device-roles')
	const list = useEntityList({
		noun: 'noun.deviceRole',
		sort: 'name' as DeviceRoleSort,
		filters: () => ({
			// Both values chosen is the same as no filter.
			can_host_vms:
				filterCanHostVms().length === 1 ? filterCanHostVms()[0] === 'true' : undefined,
		}),
		fetch: fetch_device_roles,
		remove: delete_device_role,
	})
	const isCollapsed = tree.isCollapsed
	const shown = (): DeviceRoleListRow[] => tree.visible(list.rows())

	return (
		<EntityListPage
			list={{ ...list, rows: shown }}
			title={tp('entity.deviceRole', 2)}
			tabs={typeTabs('device-roles')}
			addHref="/device-roles/add"
			filters={[
				{
					key: 'can_host_vms',
					label: t('deviceRole.canHostVms'),
					options: [
						{ value: 'true', label: t('common.yes') },
						{ value: 'false', label: t('common.no') },
					],
					value: filterCanHostVms,
					onChange: setFilterCanHostVms,
				},
			]}
			columns={[
				{
					key: 'name',
					label: t('common.name'),
					sortable: true,
					getValue: (r: DeviceRoleListRow): JSX.Element => (
						<TreeName
							depth={r.depth}
							toggle={{
								hasChildren: r.child_count > 0,
								collapsed: isCollapsed(r.id),
								label: t(isCollapsed(r.id) ? 'tree.expand' : 'tree.collapse', {
									name: deviceRoleLabel(r),
								}),
								onToggle: (): void => tree.toggle(r.id),
							}}
						>
							<span class="device-role-name">
								<IconLabel icon={deviceRoleIcon(r.icon)}>
									<a href={`/device-roles/${r.id}`}>{deviceRoleLabel(r)}</a>
								</IconLabel>
							</span>
						</TreeName>
					),
				},
				descriptionColumn({ sortable: true }),
				{
					key: 'can_host_vms',
					label: t('deviceRole.canHostVms'),
					sortable: true,
					getValue: (r: DeviceRoleListRow): JSX.Element => (
						<Show when={r.can_host_vms === 1} fallback="—">
							<IconCheck class="bool-yes" size={18} aria-label={t('common.yes')} />
						</Show>
					),
				},
				{
					key: 'devices',
					label: tp('entity.device', 2),
					getValue: (r: DeviceRoleListRow): string => String(r.device_count),
				},
			]}
			columnsKey="device-roles"
			rowName={(r: DeviceRoleListRow): string => deviceRoleLabel(r)}
			editHref={(r: DeviceRoleListRow): string => `/device-roles/${r.id}/edit`}
			deletable={(r: DeviceRoleListRow): boolean => r.key === null}
			emptyText={t('deviceRole.empty')}
		/>
	)
}
