import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_subnets, type SubnetListRow } from '../../api/subnets'
import { fetch_site, fetch_tenant } from '../../api/tenancy'
import { delete_vlan, fetch_vlan } from '../../api/vlans'
import { fetch_wireless_networks, type WirelessNetworkListRow } from '../../api/wireless_networks'
import { nameColumn } from '../../components/data_table'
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
import { Markdown } from '../../components/markdown'
import { t, tp } from '../../i18n'
import { wirelessSecurityLabel } from '../../i18n/labels'
import { createRecord, createRowsFor } from '../../lib/resource'
import { navigate } from '../../lib/router'
import { can } from '../../lib/session'
import { SubnetUsage } from '../subnets/usage'

/** /vlans/:id — VLAN detail with its subnets and the Wi-Fi networks using its ID. */
export function VlanDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [vlan] = createRecord(id, fetch_vlan, setError)
	const tenantId = (): number | undefined => vlan()?.tenant_id
	const siteId = (): number | null | undefined => vlan()?.site_id
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [site] = createRecord(siteId, fetch_site, setError)
	const [subnets] = createRowsFor(id, (vid: number) => fetch_subnets({ vlan: [vid] }), setError)
	const [wireless] = createRowsFor(
		tenantId,
		(tenant_id: number) => fetch_wireless_networks({ tenant: tenant_id }),
		setError,
	)

	const handleDelete = useDetailDelete({
		noun: 'noun.vlan',
		name: () => vlan()?.name,
		id: props.id,
		remove: delete_vlan,
		setError,
		listRoute: '/vlans',
	})

	return (
		<div>
			<DetailShell
				name={vlan()?.name}
				record={vlan}
				loadingText={t('vlan.loadingOne')}
				emptyText={t('vlan.notFound')}
			>
				<DetailHeader
					name={vlan()?.name}
					extra={<span class="badge">{vlan()?.vid}</span>}
					editHref={`/vlans/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={vlan()?.description} />
				<DetailCard label={t('vlan.details')}>
					<dt>{t('vlan.vid')}</dt>
					<dd>{vlan()?.vid}</dd>
					<dt>{tp('entity.tenant', 1)}</dt>
					<dd>
						<RecordLink id={tenantId()} record={tenant} base="/tenants" />
					</dd>
					<dt>{tp('entity.site', 1)}</dt>
					<dd>
						{siteId() === null ? (
							t('subnet.allSites')
						) : (
							<RecordLink id={siteId()} record={site} base="/sites" />
						)}
					</dd>
					<dt>{t('common.comments')}</dt>
					<dd>
						<Markdown text={vlan()?.comments} />
					</dd>
				</DetailCard>
			</DetailShell>

			<RelatedSection
				id="vlan-subnets"
				title={tp('entity.subnet', 2)}
				rows={subnets}
				emptyText={t('vlan.noSubnets')}
				actions={
					<Show when={can('edit')}>
						<button
							type="button"
							onClick={() =>
								navigate(`/subnets/add?vlan=${props.id}&site=${siteId() ?? ''}`)
							}
						>
							{t('common.add')}
						</button>
					</Show>
				}
				columns={[
					{
						key: 'cidr',
						label: tp('entity.subnet', 1),
						getValue: (row: SubnetListRow): JSX.Element => (
							<a href={`/subnets/${row.id}`}>{row.cidr}</a>
						),
					},
					{
						key: 'name',
						label: t('common.name'),
						getValue: (row: SubnetListRow): string => row.name ?? '—',
					},
					{
						key: 'usage',
						label: t('subnet.usage'),
						getValue: (row: SubnetListRow): JSX.Element => (
							<SubnetUsage usage={row.usage} />
						),
					},
				]}
			/>

			<RelatedSection
				id="vlan-wireless"
				title={tp('entity.wirelessNetwork', 2)}
				rows={wireless}
				select={(rows: WirelessNetworkListRow[]) =>
					rows.filter(
						(row) =>
							row.vlan === vlan()?.vid &&
							(row.site_id === null || siteId() === null || row.site_id === siteId()),
					)
				}
				emptyText={t('vlan.noWireless')}
				columns={[
					nameColumn<WirelessNetworkListRow>(t('wireless.ssid'), '/wireless-networks'),
					{
						key: 'security',
						label: t('wireless.security'),
						getValue: (row: WirelessNetworkListRow): string =>
							wirelessSecurityLabel(row.security),
					},
				]}
			/>
			<InlineError message={error()} />
		</div>
	)
}
