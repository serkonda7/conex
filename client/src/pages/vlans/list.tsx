import type { JSX } from 'solid-js'
import { fetch_sites, fetch_tenants } from '../../api/tenancy'
import { delete_vlan, fetch_vlans, type VlanListRow, type VlanSort } from '../../api/vlans'
import {
	CountLink,
	type DataTableColumn,
	descriptionColumn,
	nameColumn,
} from '../../components/data_table'
import {
	EntityListPage,
	idOptions,
	idsOf,
	useEntityList,
	useQueryFilter,
	useQueryFilterList,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { useNameOf } from '../../lib/lookup'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'

/** /vlans — VLAN list: search, site and tenant filters (deep-linkable), subnet counts. */
export function VlansPage(): JSX.Element {
	const [filterSite, setFilterSite] = useQueryFilterList('site')
	const [filterTenant] = useQueryFilter('tenant')
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)
	const list = useEntityList({
		noun: 'noun.vlan',
		sort: 'vid' as VlanSort,
		filters: () => ({ site: idsOf(filterSite()), ...tenantFilters() }),
		fetch: fetch_vlans,
		remove: delete_vlan,
	})
	const [sites] = createRowsFor(tenantFilters, fetch_sites, list.setError)
	const [tenants] = createRows(fetch_tenants, list.setError)
	const siteName = useNameOf(sites)
	const tenantName = useNameOf(tenants)

	const columns: DataTableColumn<VlanListRow>[] = [
		{
			key: 'vid',
			label: t('vlan.vid'),
			sortable: true,
			getValue: (row: VlanListRow): JSX.Element => <a href={`/vlans/${row.id}`}>{row.vid}</a>,
		},
		nameColumn(t('common.name'), '/vlans', { sortable: true }),
		{
			key: 'site',
			label: tp('entity.site', 1),
			sortable: true,
			getValue: (row: VlanListRow): string =>
				row.site_id === null ? t('subnet.allSites') : siteName(row.site_id),
		},
		{
			key: 'subnets',
			label: tp('entity.subnet', 2),
			sortable: true,
			getValue: (row: VlanListRow): JSX.Element => (
				<CountLink count={row.subnets} href={`/subnets?vlan=${row.id}`} />
			),
		},
		descriptionColumn(),
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (row: VlanListRow): string => tenantName(row.tenant_id),
		},
	]

	return (
		<EntityListPage
			list={list}
			title={tp('entity.vlan', 2)}
			addHref="/vlans/add"
			filters={[
				{
					key: 'site',
					label: tp('entity.site', 1),
					options: idOptions(sites()),
					value: filterSite,
					onChange: setFilterSite,
				},
			]}
			filtered={filterTenant() !== '' || tenantContext().kind !== 'all'}
			columns={columns}
			columnsKey="vlans"
			defaultColumns={['vid', 'name', 'site', 'subnets', 'description']}
			rowName={(row: VlanListRow): string => row.name}
			editHref={(row: VlanListRow): string => `/vlans/${row.id}/edit`}
			emptyText={t('vlan.empty')}
		/>
	)
}
