import type { JSX } from 'solid-js'
import {
	type ContactRoleRow,
	type ContactRoleSort,
	delete_contact_role,
	fetch_contact_roles,
} from '../../api/contact_roles'
import { descriptionColumn, nameColumn } from '../../components/data_table'
import { EntityListPage, type ListTab, useEntityList } from '../../components/list_page'
import { t, tp } from '../../i18n'

/** Employees ↔ contact roles tabs. */
export function employeeTabs(active: 'employees' | 'contact-roles'): ListTab[] {
	return [
		{ label: tp('entity.employee', 2), href: '/employees', active: active === 'employees' },
		{
			label: tp('entity.contactRole', 2),
			href: '/contact-roles',
			active: active === 'contact-roles',
		},
	]
}

/**
 * /contact-roles — roles of tenant contact persons: search, sortable
 * columns, and icon actions with delete in a row menu.
 */
export function ContactRolesPage(): JSX.Element {
	const list = useEntityList({
		noun: 'noun.contactRole',
		sort: 'name' as ContactRoleSort,
		fetch: fetch_contact_roles,
		remove: delete_contact_role,
	})

	return (
		<EntityListPage
			list={list}
			title={tp('entity.contactRole', 2)}
			tabs={employeeTabs('contact-roles')}
			addHref="/contact-roles/add"
			columns={[
				nameColumn<ContactRoleRow>(t('common.name'), '/contact-roles', { sortable: true }),
				descriptionColumn({ sortable: true }),
			]}
			columnsKey="contact-roles"
			rowName={(r: ContactRoleRow): string => r.name}
			editHref={(r: ContactRoleRow): string => `/contact-roles/${r.id}/edit`}
			emptyText={t('contactRole.empty')}
		/>
	)
}
