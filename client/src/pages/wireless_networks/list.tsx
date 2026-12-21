import type { JSX } from 'solid-js'
import { fetch_sites, fetch_tenants } from '../../api/tenancy'
import {
	delete_wireless_network,
	fetch_wireless_networks,
	type WirelessNetworkListRow,
	type WirelessNetworkSort,
} from '../../api/wireless_networks'
import { type DataTableColumn, descriptionColumn, nameColumn } from '../../components/data_table'
import {
	EntityListPage,
	idOptions,
	idsOf,
	useEntityList,
	useQueryFilter,
	useQueryFilterList,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { wirelessBandLabel, wirelessSecurityLabel } from '../../i18n/labels'
import { useNameOf } from '../../lib/lookup'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'

/**
 * /wireless-networks — SSID list: search, sortable columns, site and tenant
 * filters (deep-linkable via `?site=<id>` / `?tenant=<id>`), access point
 * and client counts.
 */
export function WirelessNetworksPage(): JSX.Element {
	const [filterSite, setFilterSite] = useQueryFilterList('site')
	const [filterTenant] = useQueryFilter('tenant')
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)
	const list = useEntityList({
		noun: 'noun.wirelessNetwork',
		sort: 'name' as WirelessNetworkSort,
		filters: () => ({ site: idsOf(filterSite()), ...tenantFilters() }),
		fetch: fetch_wireless_networks,
		remove: delete_wireless_network,
	})
	const [sites] = createRowsFor(tenantFilters, fetch_sites, list.setError)
	const [tenants] = createRows(fetch_tenants, list.setError)
	const siteName = useNameOf(sites)
	const tenantName = useNameOf(tenants)

	const columns: DataTableColumn<WirelessNetworkListRow>[] = [
		nameColumn(t('wireless.ssid'), '/wireless-networks', { sortable: true }),
		{
			key: 'site',
			label: tp('entity.site', 1),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string =>
				w.site_id === null ? t('wireless.allSites') : siteName(w.site_id),
		},
		{
			key: 'security',
			label: t('wireless.security'),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string => wirelessSecurityLabel(w.security),
		},
		{
			key: 'bands',
			label: t('wireless.bands'),
			getValue: (w: WirelessNetworkListRow): string =>
				w.bands.map(wirelessBandLabel).join(', ') || '—',
		},
		{
			key: 'vlan',
			label: t('wireless.vlan'),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string =>
				w.vlan === null ? '—' : String(w.vlan),
		},
		{
			key: 'aps',
			label: t('wireless.accessPoints'),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string => String(w.aps),
		},
		{
			key: 'clients',
			label: t('wireless.clients'),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string => String(w.clients),
		},
		descriptionColumn(),
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (w: WirelessNetworkListRow): string => tenantName(w.tenant_id),
		},
	]

	return (
		<EntityListPage
			list={list}
			title={tp('entity.wirelessNetwork', 2)}
			addHref="/wireless-networks/add"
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
			columnsKey="wireless-networks"
			defaultColumns={['name', 'site', 'security', 'vlan', 'aps', 'clients']}
			rowName={(w: WirelessNetworkListRow): string => w.name}
			editHref={(w: WirelessNetworkListRow): string => `/wireless-networks/${w.id}/edit`}
			emptyText={t('wireless.empty')}
		/>
	)
}
