import { createSignal, type JSX, Show } from 'solid-js'
import { delete_cluster, fetch_cluster } from '../../api/clusters'
import { type DeviceListDevice, type DeviceListItem, fetch_device_list } from '../../api/devices'
import { fetch_tenant } from '../../api/tenancy'
import { type DataTableColumn, descriptionColumn, nameColumn } from '../../components/data_table'
import {
	DetailCard,
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RecordLink,
	RelatedSection,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { Markdown } from '../../components/markdown'
import { t, tp } from '../../i18n'
import { deviceRoleLabel } from '../../i18n/labels'
import { deviceRoleIcon } from '../../lib/icons'
import { createRecord, createRowsFor } from '../../lib/resource'
import { navigate } from '../../lib/router'
import { can } from '../../lib/session'
import { DeviceStatusBadge } from '../devices/status'

// Module-level loaders: their identity keys the query cache.
const fetch_nodes = (cluster: number): ReturnType<typeof fetch_device_list> =>
	fetch_device_list({ cluster, kind: 'device' })
const fetch_cluster_vms = (cluster: number): ReturnType<typeof fetch_device_list> =>
	fetch_device_list({ cluster, kind: 'vm' })

const statusColumn = (): DataTableColumn<DeviceListItem> => ({
	key: 'status',
	label: t('common.status'),
	getValue: (row: DeviceListItem): JSX.Element => <DeviceStatusBadge status={row.status} />,
})

const nodeColumns = (): DataTableColumn<DeviceListItem>[] => [
	nameColumn<DeviceListItem>(t('common.name'), '/devices'),
	statusColumn(),
	{
		key: 'type',
		label: t('common.type'),
		getValue: (row: DeviceListItem): string => (row as DeviceListDevice).device_type_model,
	},
	{
		key: 'site',
		label: tp('entity.site', 1),
		getValue: (row: DeviceListItem): string => (row as DeviceListDevice).site_name ?? '—',
	},
	{
		key: 'rack',
		label: tp('entity.rack', 1),
		getValue: (row: DeviceListItem): string => (row as DeviceListDevice).rack_name ?? '—',
	},
]

const vmColumns = (): DataTableColumn<DeviceListItem>[] => [
	nameColumn<DeviceListItem>(t('common.name'), '/devices/vm'),
	statusColumn(),
	{
		key: 'role',
		label: tp('entity.deviceRole', 1),
		getValue: (row: DeviceListItem): JSX.Element => (
			<IconLabel icon={deviceRoleIcon(row.device_role_icon)}>
				{deviceRoleLabel({ name: row.device_role_name, key: row.device_role_key })}
			</IconLabel>
		),
	},
	descriptionColumn(),
]

/** /clusters/:id — cluster detail: its nodes and the virtual machines it runs. */
export function ClusterDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [cluster] = createRecord(id, fetch_cluster, setError)
	const tenantId = (): number | undefined => cluster()?.tenant_id
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [nodes] = createRowsFor(id, fetch_nodes, setError)
	const [vms] = createRowsFor(id, fetch_cluster_vms, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.cluster',
		name: () => cluster()?.name,
		id: props.id,
		remove: delete_cluster,
		setError,
		listRoute: '/clusters',
	})

	return (
		<div>
			<DetailShell
				name={cluster()?.name}
				record={cluster}
				loadingText={t('cluster.loadingOne')}
				emptyText={t('cluster.notFound')}
			>
				<DetailHeader
					name={cluster()?.name}
					editHref={`/clusters/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={cluster()?.description} />

				<DetailCard label={t('cluster.details')}>
					<dt>{tp('entity.tenant', 1)}</dt>
					<dd>
						<RecordLink id={tenantId()} record={tenant} base="/tenants" />
					</dd>
					<dt>{t('common.comments')}</dt>
					<dd>
						<Markdown text={cluster()?.comments} />
					</dd>
				</DetailCard>
			</DetailShell>

			<RelatedSection
				id="cluster-nodes"
				title={t('cluster.nodes')}
				rows={nodes}
				emptyText={t('cluster.noNodes')}
				columns={nodeColumns()}
			/>

			<RelatedSection
				id="cluster-vms"
				title={tp('entity.virtualMachine', 2)}
				rows={vms}
				emptyText={t('cluster.noVms')}
				columns={vmColumns()}
				actions={
					<Show when={can('edit')}>
						<button
							type="button"
							onClick={() => navigate(`/devices/vm/add?cluster=${props.id}`)}
						>
							{t('vm.addVm')}
						</button>
					</Show>
				}
			/>

			<InlineError message={error()} />
		</div>
	)
}
