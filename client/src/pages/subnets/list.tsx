import { SUBNET_STATUSES } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import {
	delete_subnet,
	fetch_subnets,
	type SubnetListRow,
	type SubnetSort,
} from '../../api/subnets'
import { fetch_sites, fetch_tenants } from '../../api/tenancy'
import { fetch_vlans } from '../../api/vlans'
import { type DataTableColumn, descriptionColumn } from '../../components/data_table'
import {
	EntityListPage,
	idOptions,
	idsOf,
	selectedValues,
	useEntityList,
	useQueryFilter,
	useQueryFilterList,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { subnetStatusOptions } from '../../i18n/labels'
import { useNameOf } from '../../lib/lookup'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'
import { vlanOptions } from './options'
import { SubnetStatusBadge, SubnetUsage } from './usage'

/**
 * /subnets — subnet list in address order, nested ones indented. The search
 * takes an IP address too; site, VLAN, status and tenant filters are
 * deep-linkable.
 */
export function SubnetsPage(): JSX.Element {
	const [filterSite, setFilterSite] = useQueryFilterList('site')
	const [filterVlan, setFilterVlan] = useQueryFilterList('vlan')
	const [filterStatus, setFilterStatus] = useQueryFilterList('status')
	const [filterTenant] = useQueryFilter('tenant')
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)
	const list = useEntityList({
		noun: 'noun.subnet',
		sort: 'cidr' as SubnetSort,
		filters: () => ({
			site: idsOf(filterSite()),
			vlan: idsOf(filterVlan()),
			status: selectedValues(SUBNET_STATUSES, filterStatus()),
			...tenantFilters(),
		}),
		fetch: fetch_subnets,
		remove: delete_subnet,
	})
	const [sites] = createRowsFor(tenantFilters, fetch_sites, list.setError)
	const [vlans] = createRowsFor(tenantFilters, fetch_vlans, list.setError)
	const [tenants] = createRows(fetch_tenants, list.setError)
	const siteName = useNameOf(sites)
	const tenantName = useNameOf(tenants)
	const nested = (): boolean =>
		(list.sort() ?? 'cidr') === 'cidr' && list.order() === 'asc' && list.search() === ''

	const columns: DataTableColumn<SubnetListRow>[] = [
		{
			key: 'cidr',
			label: tp('entity.subnet', 1),
			sortable: true,
			getValue: (row: SubnetListRow): JSX.Element => (
				<a
					href={`/subnets/${row.id}`}
					style={{ 'margin-left': nested() ? `${row.depth * 1.25}rem` : undefined }}
				>
					{row.cidr}
				</a>
			),
		},
		{
			key: 'name',
			label: t('common.name'),
			sortable: true,
			getValue: (row: SubnetListRow): string => row.name ?? '—',
		},
		{
			key: 'vlan',
			label: tp('entity.vlan', 1),
			sortable: true,
			getValue: (row: SubnetListRow): JSX.Element =>
				row.vlan_id === null ? (
					'—'
				) : (
					<a href={`/vlans/${row.vlan_id}`}>{`${row.vlan_vid} ${row.vlan_name}`}</a>
				),
		},
		{
			key: 'site',
			label: tp('entity.site', 1),
			sortable: true,
			getValue: (row: SubnetListRow): string =>
				row.site_id === null ? t('subnet.allSites') : siteName(row.site_id),
		},
		{
			key: 'gateway',
			label: t('subnet.gateway'),
			getValue: (row: SubnetListRow): string => row.gateway ?? '—',
		},
		{
			key: 'usage',
			label: t('subnet.usage'),
			getValue: (row: SubnetListRow): JSX.Element => <SubnetUsage usage={row.usage} />,
		},
		{
			key: 'status',
			label: t('common.status'),
			sortable: true,
			getValue: (row: SubnetListRow): JSX.Element => (
				<SubnetStatusBadge status={row.status} />
			),
		},
		descriptionColumn(),
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (row: SubnetListRow): string => tenantName(row.tenant_id),
		},
	]

	return (
		<EntityListPage
			list={list}
			title={tp('entity.subnet', 2)}
			addHref="/subnets/add"
			filters={[
				{
					key: 'site',
					label: tp('entity.site', 1),
					options: idOptions(sites()),
					value: filterSite,
					onChange: setFilterSite,
				},
				{
					key: 'vlan',
					label: tp('entity.vlan', 1),
					options: vlanOptions(vlans()),
					value: filterVlan,
					onChange: setFilterVlan,
				},
				{
					key: 'status',
					label: t('common.status'),
					options: subnetStatusOptions(),
					value: filterStatus,
					onChange: setFilterStatus,
				},
			]}
			filtered={filterTenant() !== '' || tenantContext().kind !== 'all'}
			columns={columns}
			columnsKey="subnets"
			defaultColumns={['cidr', 'name', 'vlan', 'site', 'gateway', 'usage', 'status']}
			rowName={(row: SubnetListRow): string => row.cidr}
			editHref={(row: SubnetListRow): string => `/subnets/${row.id}/edit`}
			emptyText={t('subnet.empty')}
		/>
	)
}
