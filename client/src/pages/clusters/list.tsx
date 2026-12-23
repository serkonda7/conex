import { For, type JSX, Show } from 'solid-js'
import {
	type ClusterListRow,
	type ClusterSort,
	delete_cluster,
	fetch_clusters,
} from '../../api/clusters'
import { fetch_tenants } from '../../api/tenancy'
import { type DataTableColumn, descriptionColumn, nameColumn } from '../../components/data_table'
import { EntityListPage, useEntityList, useQueryFilter } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { useNameOf } from '../../lib/lookup'
import { createRows } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'

/** /clusters — cluster list with nodes and VM counts (tenant deep link `?tenant=<id>`). */
export function ClustersPage(): JSX.Element {
	const [filterTenant] = useQueryFilter('tenant')
	const list = useEntityList({
		noun: 'noun.cluster',
		sort: 'name' as ClusterSort,
		filters: () => tenantContextFilters(parseId(filterTenant()) ?? undefined),
		fetch: fetch_clusters,
		remove: delete_cluster,
	})
	const [tenants] = createRows(fetch_tenants, list.setError)
	const tenantName = useNameOf(tenants)

	const columns: DataTableColumn<ClusterListRow>[] = [
		nameColumn(t('common.name'), '/clusters', { sortable: true }),
		{
			key: 'nodes',
			label: t('cluster.nodes'),
			getValue: (cluster: ClusterListRow): JSX.Element => (
				<span>
					<Show when={cluster.nodes.length > 0} fallback="—">
						<For each={cluster.nodes}>
							{(node: { id: number; name: string }, index: () => number) => (
								<>
									{index() > 0 ? ', ' : ''}
									<a href={`/devices/${node.id}`}>{node.name}</a>
								</>
							)}
						</For>
					</Show>
				</span>
			),
		},
		{
			key: 'vms',
			label: tp('entity.virtualMachine', 2),
			sortable: true,
			getValue: (cluster: ClusterListRow): string => String(cluster.vms),
		},
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (cluster: ClusterListRow): string => tenantName(cluster.tenant_id),
		},
		descriptionColumn({ sortable: true }),
	]

	return (
		<EntityListPage
			list={list}
			title={tp('entity.cluster', 2)}
			addHref="/clusters/add"
			filtered={filterTenant() !== '' || tenantContext().kind !== 'all'}
			columns={columns}
			columnsKey="clusters"
			defaultColumns={['name', 'nodes', 'vms', 'tenant', 'description']}
			rowName={(cluster: ClusterListRow): string => cluster.name}
			editHref={(cluster: ClusterListRow): string => `/clusters/${cluster.id}/edit`}
			emptyText={t('cluster.empty')}
		/>
	)
}
