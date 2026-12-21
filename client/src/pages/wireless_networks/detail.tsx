import { createSignal, type JSX } from 'solid-js'
import { fetch_site, fetch_tenant } from '../../api/tenancy'
import {
	delete_wireless_network,
	fetch_wireless_members,
	fetch_wireless_network,
	type WirelessMemberJson,
} from '../../api/wireless_networks'
import { AddressSummary } from '../../components/address_fields'
import type { DataTableColumn } from '../../components/data_table'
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
import { wirelessBandLabel, wirelessSecurityLabel, yesNo } from '../../i18n/labels'
import { createRecord, createRowsFor } from '../../lib/resource'

const memberColumns = (withAddress: boolean): DataTableColumn<WirelessMemberJson>[] => [
	{
		key: 'device',
		label: tp('entity.device', 1),
		getValue: (m: WirelessMemberJson): JSX.Element => (
			<a href={`/devices/${m.device_id}`}>{m.device_name}</a>
		),
	},
	{
		key: 'port',
		label: t('wireless.port'),
		getValue: (m: WirelessMemberJson): string => m.interface_name,
	},
	...(withAddress
		? [
				{
					key: 'address',
					label: t('device.macIp'),
					getValue: (m: WirelessMemberJson): JSX.Element => (
						<AddressSummary
							mac={m.mac}
							ip_mode={m.ip_mode}
							ip_addresses={m.ip_addresses}
						/>
					),
				},
			]
		: []),
]

/**
 * /wireless-networks/:id — SSID detail: settings, then the access points
 * broadcasting it and the clients joined to it. Ports join on their
 * device's port dialog.
 */
export function WirelessNetworkDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [network] = createRecord(id, fetch_wireless_network, setError)
	const tenantId = (): number | undefined => network()?.tenant_id
	const siteId = (): number | null | undefined => network()?.site_id
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [site] = createRecord(siteId, fetch_site, setError)
	const [members] = createRowsFor(id, fetch_wireless_members, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.wirelessNetwork',
		name: () => network()?.name,
		id: props.id,
		remove: delete_wireless_network,
		setError,
		listRoute: '/wireless-networks',
	})

	return (
		<div>
			<DetailShell
				name={network()?.name}
				record={network}
				loadingText={t('wireless.loadingOne')}
				emptyText={t('wireless.notFound')}
			>
				<DetailHeader
					name={network()?.name}
					editHref={`/wireless-networks/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={network()?.description} />

				<DetailCard label={t('wireless.details')}>
					<dt>{tp('entity.tenant', 1)}</dt>
					<dd>
						<RecordLink id={tenantId()} record={tenant} base="/tenants" />
					</dd>
					<dt>{tp('entity.site', 1)}</dt>
					<dd>
						{siteId() === null ? (
							t('wireless.allSites')
						) : (
							<RecordLink id={siteId()} record={site} base="/sites" />
						)}
					</dd>
					<dt>{t('wireless.security')}</dt>
					<dd>{wirelessSecurityLabel(network()?.security ?? '')}</dd>
					<dt>{t('wireless.bands')}</dt>
					<dd>{network()?.bands.map(wirelessBandLabel).join(', ') || '—'}</dd>
					<dt>{t('wireless.vlan')}</dt>
					<dd>{network()?.vlan ?? '—'}</dd>
					<dt>{t('wireless.guest')}</dt>
					<dd>{yesNo(network()?.guest ?? false)}</dd>
					<dt>{t('wireless.hidden')}</dt>
					<dd>{yesNo(network()?.hidden ?? false)}</dd>
					<dt>{t('common.comments')}</dt>
					<dd>
						<Markdown text={network()?.comments} />
					</dd>
				</DetailCard>
			</DetailShell>

			<RelatedSection
				id="wireless-aps"
				title={t('wireless.accessPoints')}
				rows={members}
				select={(rows: WirelessMemberJson[]) => rows.filter((m) => m.role === 'ap')}
				emptyText={t('wireless.noAccessPoints')}
				columns={memberColumns(false)}
			/>

			<RelatedSection
				id="wireless-clients"
				title={t('wireless.clients')}
				rows={members}
				select={(rows: WirelessMemberJson[]) => rows.filter((m) => m.role === 'client')}
				emptyText={t('wireless.noClients')}
				columns={memberColumns(true)}
			/>

			<InlineError message={error()} />
		</div>
	)
}
