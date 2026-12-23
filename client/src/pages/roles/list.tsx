import { Pill } from '@serkonda7/solid-components'
import { PERMISSIONS } from 'shared/src/schemas'
import type { Permission } from 'shared/src/types'
import { For, type JSX, Show } from 'solid-js'
import { delete_role, fetch_roles, type RoleJson, type RoleSort } from '../../api/roles'
import { CountLink, descriptionColumn } from '../../components/data_table'
import { EntityListPage, useEntityList } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { objectAccessLabel, permissionLabel, permissionShortLabel } from '../../i18n/labels'
import { userTabs } from '../users/list'
import {
	BILLING_PERMISSIONS,
	billingAccess,
	INTEGRATION_PERMISSIONS,
	integrationAccess,
	OBJECT_PERMISSIONS,
	objectAccess,
	TICKET_PERMISSIONS,
	ticketAccess,
} from './object_access'

/**
 * /roles — role list (`users.manage`): search, sortable columns plus
 * per-row edit/delete.
 * Permissions are picked on the add/edit pages; roles still assigned to
 * users cannot be deleted (the server answers 409).
 */
export function RolesPage(): JSX.Element {
	const list = useEntityList({
		noun: 'noun.role',
		sort: 'name' as RoleSort,
		manage: 'users.manage',
		fetch: fetch_roles,
		remove: delete_role,
	})

	return (
		<EntityListPage
			list={list}
			title={tp('entity.role', 2)}
			addHref="/roles/add"
			tabs={userTabs('roles')}
			columns={[
				{
					key: 'name',
					label: t('common.name'),
					sortable: true,
					getValue: (r: RoleJson): JSX.Element => (
						<a href={`/roles/${r.id}/edit`}>{r.name}</a>
					),
				},
				descriptionColumn({ sortable: true }),
				{
					key: 'permissions',
					label: t('role.permissions'),
					getValue: (r: RoleJson): JSX.Element => (
						<PermissionPills list={r.permissions} />
					),
				},
				{
					key: 'users',
					label: tp('entity.user', 2),
					sortable: true,
					getValue: (r: RoleJson): JSX.Element => (
						<CountLink count={r.user_count} href={`/users?role=${r.id}`} />
					),
				},
			]}
			columnsKey="roles"
			rowName={(r: RoleJson): string => r.name}
			editHref={(r: RoleJson): string => `/roles/${r.id}/edit`}
			emptyText={t('role.empty')}
		/>
	)
}

/**
 * Permissions as short pills (full label as tooltip): view/edit/delete
 * collapse to one object access pill, the integration, ticket and billing
 * permissions to one access pill each, matching the role form, and a role
 * granting every permission to a single "All permissions" pill.
 */
function PermissionPills(props: { list: Permission[] }): JSX.Element {
	if (props.list.length === 0) {
		return <span class="text-muted">{t('role.noPermissions')}</span>
	}
	if (props.list.length === PERMISSIONS.length) {
		return <Pill>{t('role.allPermissions')}</Pill>
	}
	const level = (): string => objectAccess(props.list)
	const integrations = (): string => integrationAccess(props.list)
	const tickets = (): string => ticketAccess(props.list)
	const billing = (): string => billingAccess(props.list)
	const others = (): Permission[] =>
		props.list.filter(
			(p) =>
				!OBJECT_PERMISSIONS.includes(p) &&
				!INTEGRATION_PERMISSIONS.includes(p) &&
				!TICKET_PERMISSIONS.includes(p) &&
				!BILLING_PERMISSIONS.includes(p),
		)
	return (
		<ul class="pill-list">
			<Show when={level() !== ''}>
				<li>
					<Pill variant="neutral">
						{t('role.objectAccessBadge', { level: objectAccessLabel(level()) })}
					</Pill>
				</li>
			</Show>
			<Show when={integrations() !== ''}>
				<li>
					<Pill variant="neutral">
						{t('role.integrationAccessBadge', {
							level: objectAccessLabel(integrations()),
						})}
					</Pill>
				</li>
			</Show>
			<Show when={tickets() !== ''}>
				<li>
					<Pill variant="neutral">
						{t('role.ticketAccessBadge', { level: objectAccessLabel(tickets()) })}
					</Pill>
				</li>
			</Show>
			<Show when={billing() !== ''}>
				<li>
					<Pill variant="neutral">
						{t('role.billingAccessBadge', { level: objectAccessLabel(billing()) })}
					</Pill>
				</li>
			</Show>
			<For each={others()}>
				{(p: Permission): JSX.Element => (
					<li>
						<Pill variant="neutral" title={permissionLabel(p)}>
							{permissionShortLabel(p)}
						</Pill>
					</li>
				)}
			</For>
		</ul>
	)
}
