import type { JSX } from 'solid-js'
import {
	delete_site,
	fetch_site_groups,
	fetch_sites,
	fetch_tenants,
	type SiteListItem,
	type SiteRow,
	type SiteSort,
} from '../../api/tenancy'
import { type DataTableColumn, descriptionColumn, nameColumn } from '../../components/data_table'
import {
	EntityListPage,
	idOptions,
	idsOf,
	type ListTab,
	useEntityList,
	useQueryFilter,
	useQueryFilterList,
} from '../../components/list_page'
import { NameWithPlan, PlanButton } from '../../components/plan_tree'
import { t, tp } from '../../i18n'
import { yesNoOptions } from '../../i18n/labels'
import { useNameOf } from '../../lib/lookup'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'

/** Sites ↔ site groups tabs, carrying the `?tenant=` filter across. */
export function siteTabs(active: 'sites' | 'site-groups', tenant: string): ListTab[] {
	const suffix = tenant === '' ? '' : `?tenant=${encodeURIComponent(tenant)}`
	return [
		{ label: tp('entity.site', 2), href: `/sites${suffix}`, active: active === 'sites' },
		{
			label: tp('entity.siteGroup', 2),
			href: `/site-groups${suffix}`,
			active: active === 'site-groups',
		},
	]
}

/**
 * /sites — NetBox-style site list: search, sortable columns, site group
 * filter (deep-linkable via `?group=<id>`), floor plan filter and link,
 * tenant filter (deep-linkable via `?tenant=<id>`), and icon actions with
 * delete in a row menu.
 */
export function SitesPage(): JSX.Element {
	const [filterTenant] = useQueryFilter('tenant')
	const [filterGroup, setFilterGroup] = useQueryFilterList('group')
	const [filterPlan, setFilterPlan] = useQueryFilterList('has_floorplan')
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)
	const list = useEntityList({
		noun: 'noun.site',
		sort: 'name' as SiteSort,
		filters: () => ({
			group: idsOf(filterGroup()),
			// Both values chosen is the same as no filter.
			has_floorplan: filterPlan().length === 1 ? filterPlan()[0] === 'true' : undefined,
			...tenantFilters(),
		}),
		fetch: fetch_sites,
		remove: delete_site,
	})
	const [tenants] = createRows(fetch_tenants, list.setError)
	// Group options follow the tenant. A failed group lookup degrades to raw
	// ids rather than an error.
	const [groups] = createRowsFor(tenantFilters, fetch_site_groups)
	const tenantName = useNameOf(tenants)
	const groupName = useNameOf(groups)

	const columns: DataTableColumn<SiteListItem>[] = [
		{
			...nameColumn<SiteListItem>(tp('entity.site', 1), '/sites', { sortable: true }),
			getValue: (s: SiteListItem): JSX.Element => (
				<NameWithPlan
					name={<a href={`/sites/${s.id}`}>{s.name}</a>}
					plan={
						<PlanButton
							plan={s.floorplan_id === null ? null : { id: s.floorplan_id }}
						/>
					}
				/>
			),
		},
		descriptionColumn({ sortable: true }),
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (s: SiteListItem): string => tenantName(s.tenant_id),
		},
		{
			key: 'group',
			label: t('common.group'),
			sortable: true,
			getValue: (s: SiteListItem): string => groupName(s.site_group_id),
		},
	]

	return (
		<EntityListPage
			list={list}
			title={tp('entity.site', 2)}
			tabs={siteTabs('sites', filterTenant())}
			addHref="/sites/add"
			filters={[
				{
					key: 'group',
					label: tp('entity.siteGroup', 1),
					options: idOptions(groups()),
					value: filterGroup,
					onChange: setFilterGroup,
				},
				{
					key: 'has_floorplan',
					label: tp('entity.floorplan', 1),
					options: yesNoOptions(),
					value: filterPlan,
					onChange: setFilterPlan,
				},
			]}
			filtered={filterTenant() !== '' || tenantContext().kind !== 'all'}
			columns={columns}
			columnsKey="sites"
			defaultColumns={['name', 'description', 'group']}
			rowName={(s: SiteRow): string => s.name}
			editHref={(s: SiteRow): string => `/sites/${s.id}/edit`}
			emptyText={t('site.empty')}
		/>
	)
}
