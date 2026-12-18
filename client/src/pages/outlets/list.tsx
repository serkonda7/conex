import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_outlets, type OutletJson, type OutletSort } from '../../api/outlets'
import { fetch_locations, fetch_sites } from '../../api/tenancy'
import { type DataTableColumn, FilterTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import {
	emptyListText,
	idOptions,
	idsOf,
	ListLoading,
	useListFilters,
	useQueryFilter,
	useQueryFilterList,
	useSort,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { yesNoOptions } from '../../i18n/labels'
import { usePagedList } from '../../lib/paged_list'
import { createRowsFor } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'
import { locationOptions } from '../locations/options'

/**
 * /outlets — read-only list of outlets (patch-panel rear ports with a
 * location): search, sortable columns, site / location / cabled filters
 * (location deep-linkable via `?location=<id>`, matching its descendants
 * too). Outlets are edited on their patch panel.
 */
export function OutletsPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [search, setSearch] = createSignal('')
	const [filterSite, setFilterSite] = useQueryFilterList('site')
	const [filterLocation, setFilterLocation] = useQueryFilterList('location')
	const [filterCabled, setFilterCabled] = useQueryFilterList('connected')
	const [filterTenant] = useQueryFilter('tenant')
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)

	// Site options follow the tenant; location options follow the site filter.
	const [sites] = createRowsFor(tenantFilters, fetch_sites, setError)
	const [locations] = createRowsFor(
		() => ({ site: idsOf(filterSite()), ...tenantFilters() }),
		fetch_locations,
		setError,
	)

	// Changing the site resets a location that belongs to another site.
	function handleSiteFilter(value: string[]): void {
		setFilterSite(value)
		setFilterLocation([])
	}

	const filters = useListFilters<OutletJson>({
		search,
		setSearch,
		filters: () => [
			{
				key: 'site',
				label: tp('entity.site', 1),
				options: idOptions(sites()),
				value: filterSite,
				onChange: handleSiteFilter,
			},
			{
				key: 'location',
				label: tp('entity.location', 1),
				options: locationOptions(locations() ?? []).map((o) => ({
					...o,
					value: String(o.value),
				})),
				value: filterLocation,
				onChange: setFilterLocation,
			},
			{
				key: 'connected',
				label: t('outlet.cabled'),
				options: yesNoOptions(),
				value: filterCabled,
				onChange: setFilterCabled,
			},
		],
	})

	const { sort, order, handleSort, clearSort } = useSort<OutletSort>('outlets', 'panel')

	const outlets = usePagedList({
		query: () => ({
			search: search(),
			site: idsOf(filterSite()),
			location: idsOf(filterLocation()),
			// Both values chosen is the same as no filter.
			connected: filterCabled().length === 1 ? filterCabled()[0] === 'true' : undefined,
			sort: sort(),
			order: order(),
			...tenantFilters(),
		}),
		fetch: fetch_outlets,
		setError,
	})

	const columns: DataTableColumn<OutletJson>[] = [
		{
			key: 'panel',
			label: t('outlet.panel'),
			class: 'component-name',
			sortable: true,
			getValue: (o: OutletJson): JSX.Element => (
				<a href={`/devices/${o.device_id}`}>{o.device_name}</a>
			),
		},
		{
			key: 'port',
			label: t('outlet.port'),
			sortable: true,
			getValue: (o: OutletJson): JSX.Element => <code>{o.name}</code>,
		},
		{
			key: 'location',
			label: tp('entity.location', 1),
			sortable: true,
			getValue: (o: OutletJson): JSX.Element => (
				<a href={`/locations/${o.location_id}`}>{o.location_name}</a>
			),
		},
		{
			key: 'site',
			label: tp('entity.site', 1),
			sortable: true,
			getValue: (o: OutletJson): JSX.Element => (
				<a href={`/sites/${o.site_id}`}>{o.site_name}</a>
			),
		},
		{
			key: 'peer',
			label: t('outlet.peer'),
			sortable: true,
			getValue: (o: OutletJson): JSX.Element => (
				<Show when={o.peer} fallback="—">
					{(peer: () => NonNullable<OutletJson['peer']>): JSX.Element => (
						<span>
							<a href={`/devices/${peer().device_id}`}>{peer().device_name}</a>{' '}
							<code>{peer().interface_name}</code>
						</span>
					)}
				</Show>
			),
		},
	]

	const emptyText = (): string => {
		const filtered =
			filters.filtered() || filterTenant() !== '' || tenantContext().kind !== 'all'
		return emptyListText({
			noun: tp('noun.outlet', 2),
			search: filtered ? '' : search(),
			filtered,
			empty: t('outlet.empty'),
		})
	}

	return (
		<div>
			<div class="page-header">
				<h2>{tp('entity.outlet', 2)}</h2>
			</div>

			<FilterTable
				rows={outlets.rows}
				filters={filters.filters()}
				filterValues={filters.filterValues}
				onFilterValuesChange={filters.onFilterValuesChange}
				savedFiltersKey="outlets"
				savedLayoutsKey="outlets"
				manualFiltering
				quickSearchLabel={t('list.searchLabel', { noun: tp('noun.outlet', 2) })}
				getRowId={(o: OutletJson): number => o.id}
				columns={columns}
				sortKey={sort}
				sortDirection={order}
				onSort={handleSort}
				onSortClear={clearSort}
				pagination={outlets.pagination}
				onPaginationChange={outlets.onPaginationChange}
				loading={() => outlets.page.loading}
				loadingContent={<ListLoading rows={outlets.rows()} noun={tp('noun.outlet', 2)} />}
				emptyContent={<Empty message={emptyText()} />}
			/>

			<InlineError message={error()} />
		</div>
	)
}
