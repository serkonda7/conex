import { IconPencil, IconTrash } from '@tabler/icons-solidjs'
import type { Result } from 'better-result'
import type { IpIssue, SubnetRefJson, SubnetStatus } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	delete_range,
	delete_reservation,
	delete_subnet,
	fetch_subnet,
	fetch_subnet_detail,
	type IpRangeJson,
	type IpReservationJson,
	type SubnetAddressJson,
	type SubnetDetailJson,
} from '../../api/subnets'
import { fetch_site, fetch_tenant } from '../../api/tenancy'
import { fetch_vlan, type VlanRow } from '../../api/vlans'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import {
	DetailCard,
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RecordLink,
	useDetailDelete,
} from '../../components/detail_page'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { Markdown } from '../../components/markdown'
import { type PluralKey, t, tp } from '../../i18n'
import { ipIssueLabel, ipRangeKindLabel } from '../../i18n/labels'
import { createRecord, useAction } from '../../lib/resource'
import { navigate } from '../../lib/router'
import { can } from '../../lib/session'
import { AddressGrid } from './address_grid'
import { RangeDialog, ReservationDialog } from './dialogs'
import { SubnetStatusBadge, SubnetUsage } from './usage'

/** The open dialog; a missing `row` adds one. */
type Dialog =
	| { kind: 'range'; row?: IpRangeJson }
	| { kind: 'reservation'; row?: IpReservationJson; address?: string }

/** Edit and delete buttons of a table row. */
function RowButtons(props: {
	name: string
	on_edit: () => void
	on_delete: () => void
	disabled: boolean
}): JSX.Element {
	return (
		<div class="row-actions">
			<button
				type="button"
				class="icon-btn"
				title={t('common.editNamed', { name: props.name })}
				aria-label={t('common.editNamed', { name: props.name })}
				onClick={() => props.on_edit()}
			>
				<IconPencil size={20} />
			</button>
			<button
				type="button"
				class="icon-btn icon-btn-danger"
				disabled={props.disabled}
				title={t('subnet.deleteNamed', { name: props.name })}
				aria-label={t('subnet.deleteNamed', { name: props.name })}
				onClick={() => props.on_delete()}
			>
				<IconTrash size={20} />
			</button>
		</div>
	)
}

/** Table section of the page; `add` shows a button beside the heading. */
function Section<Row extends { id: number }>(props: {
	title: string
	rows: Row[]
	loading: boolean
	emptyText: string
	columns: DataTableColumn<Row>[]
	rowActions?: (row: Row) => JSX.Element
	add?: { label: string; run: () => void }
	children?: JSX.Element
}): JSX.Element {
	return (
		<section class="component-section flat-table">
			<div class="card-header">
				<h3>
					{props.title} <span class="badge">{props.rows.length}</span>
				</h3>
				<Show when={props.add}>
					{(add: () => { label: string; run: () => void }): JSX.Element => (
						<button type="button" onClick={() => add().run()}>
							{add().label}
						</button>
					)}
				</Show>
			</div>
			<DataTable
				class="component-table"
				columnLines
				rows={() => props.rows}
				getRowId={(row: Row): number => row.id}
				loading={() => props.loading}
				loadingContent={<Loading message={t('list.loading', { noun: props.title })} />}
				emptyContent={<Empty message={props.emptyText} />}
				columns={props.columns}
				rowActions={props.rowActions}
			/>
			{props.children}
		</section>
	)
}

type ChildSubnet = SubnetDetailJson['children'][number]

const childColumns = (): DataTableColumn<ChildSubnet>[] => [
	{
		key: 'cidr',
		label: tp('entity.subnet', 1),
		getValue: (row: ChildSubnet): JSX.Element => <a href={`/subnets/${row.id}`}>{row.cidr}</a>,
	},
	{
		key: 'name',
		label: t('common.name'),
		getValue: (row: ChildSubnet): string => row.name ?? '—',
	},
	{
		key: 'usage',
		label: t('subnet.usage'),
		getValue: (row: ChildSubnet): JSX.Element => <SubnetUsage usage={row.usage} />,
	},
	{
		key: 'status',
		label: t('common.status'),
		getValue: (row: ChildSubnet): JSX.Element => <SubnetStatusBadge status={row.status} />,
	},
]

const rangeColumns = (): DataTableColumn<IpRangeJson>[] => [
	{
		key: 'range',
		label: t('subnet.range'),
		getValue: (row: IpRangeJson): string => `${row.start_ip} – ${row.end_ip}`,
	},
	{
		key: 'kind',
		label: t('common.type'),
		getValue: (row: IpRangeJson): string => ipRangeKindLabel(row.kind),
	},
	{
		key: 'description',
		label: t('common.description'),
		getValue: (row: IpRangeJson): string => row.description ?? '—',
	},
]

const addressColumns = (): DataTableColumn<SubnetAddressJson>[] => [
	{
		key: 'address',
		label: t('address.ipAddresses'),
		getValue: (row: SubnetAddressJson): string => row.address,
	},
	{
		key: 'usedBy',
		label: t('subnet.usedBy'),
		getValue: (row: SubnetAddressJson): JSX.Element => (
			<Show when={row.port} fallback="—">
				{(port: () => NonNullable<SubnetAddressJson['port']>): JSX.Element => (
					<>
						<a href={`/devices/${port().kind === 'vm' ? 'vm/' : ''}${port().owner_id}`}>
							{port().owner_name}
						</a>{' '}
						· {port().name}
					</>
				)}
			</Show>
		),
	},
	{
		key: 'mac',
		label: t('address.mac'),
		getValue: (row: SubnetAddressJson): string => row.mac ?? '—',
	},
	{
		key: 'note',
		label: t('subnet.note'),
		getValue: (row: SubnetAddressJson): JSX.Element => (
			<span class="pill-list">
				<Show when={row.gateway}>
					<span class="badge badge-planned">{t('subnet.gateway')}</span>
				</Show>
				<Show when={row.reservation}>
					{(reservation: () => IpReservationJson): JSX.Element => (
						<>
							<span class="badge">
								{reservation().mac === null
									? t('subnet.reservation')
									: t('subnet.dhcpReservation')}
							</span>
							<span title={reservation().description ?? undefined}>
								{reservation().name}
							</span>
						</>
					)}
				</Show>
				<For each={row.issues}>
					{(issue: IpIssue): JSX.Element => (
						<span class="badge badge-warning">{ipIssueLabel(issue)}</span>
					)}
				</For>
			</span>
		),
	},
]

/**
 * /subnets/:id — subnet detail: settings and occupancy, the address grid,
 * smaller subnets with the free blocks between them, ranges, and every use
 * of an address. Device and VM addresses are edited on their ports.
 */
export function SubnetDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [dialog, setDialog] = createSignal<Dialog | null>(null)
	const id = (): number => props.id
	const [subnet] = createRecord(id, fetch_subnet, setError)
	const [detail] = createRecord(id, fetch_subnet_detail, setError)
	const tenantId = (): number | undefined => subnet()?.tenant_id
	const siteId = (): number | null | undefined => subnet()?.site_id
	const vlanId = (): number | null | undefined => subnet()?.vlan_id
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [site] = createRecord(siteId, fetch_site, setError)
	const [vlan] = createRecord(vlanId, fetch_vlan, setError)
	const remove = useAction(setError)
	const isContainer = (): boolean => subnet()?.status === 'container'
	const addHref = (cidr: string): string =>
		`/subnets/add?cidr=${encodeURIComponent(cidr)}&site=${siteId() ?? ''}`

	const handleDelete = useDetailDelete({
		noun: 'noun.subnet',
		name: () => subnet()?.cidr,
		id: props.id,
		remove: delete_subnet,
		setError,
		listRoute: '/subnets',
	})

	async function deleteItem(
		noun: PluralKey,
		name: string,
		run: () => Promise<Result<unknown, Error>>,
	): Promise<void> {
		if (window.confirm(t('list.confirmDelete', { noun: tp(noun, 1), name }))) {
			await remove.run(run)
		}
	}

	function open(next: Dialog): void {
		setError(null)
		setDialog(next)
	}

	return (
		<div>
			<DetailShell
				name={subnet()?.cidr}
				record={subnet}
				loadingText={t('subnet.loadingOne')}
				emptyText={t('subnet.notFound')}
			>
				<DetailHeader
					name={subnet()?.cidr}
					extra={
						<Show when={subnet()?.status} keyed>
							{(status: SubnetStatus): JSX.Element => (
								<SubnetStatusBadge status={status} />
							)}
						</Show>
					}
					editHref={`/subnets/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle
					lead={subnet()?.name ? [subnet()?.name ?? ''] : []}
					description={subnet()?.description}
				/>

				<DetailCard label={t('subnet.details')}>
					<dt>{t('subnet.usage')}</dt>
					<dd>
						<Show when={detail()} fallback="…">
							{(d: () => SubnetDetailJson): JSX.Element => (
								<SubnetUsage usage={d().usage} />
							)}
						</Show>
					</dd>
					<dt>{t('subnet.gateway')}</dt>
					<dd>{subnet()?.gateway ?? '—'}</dd>
					<dt>{t('subnet.dns')}</dt>
					<dd>{subnet()?.dns_servers.join(', ') || '—'}</dd>
					<dt>{tp('entity.vlan', 1)}</dt>
					<dd>
						<RecordLink
							id={vlanId()}
							record={vlan}
							base="/vlans"
							label={(row: VlanRow) => `${row.vid} ${row.name}`}
						/>
					</dd>
					<Show when={detail()?.parents.length}>
						<dt>{t('subnet.partOf')}</dt>
						<dd class="pill-list">
							<For each={detail()?.parents}>
								{(parent: SubnetRefJson): JSX.Element => (
									<a
										href={`/subnets/${parent.id}`}
										title={parent.name ?? undefined}
									>
										{parent.cidr}
									</a>
								)}
							</For>
						</dd>
					</Show>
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
						<Markdown text={subnet()?.comments} />
					</dd>
				</DetailCard>

				<Show when={!isContainer() && detail()}>
					{(d: () => SubnetDetailJson): JSX.Element => (
						<AddressGrid
							cidr={subnet()?.cidr ?? ''}
							detail={d()}
							on_reserve={
								can('edit')
									? (address: string) => open({ kind: 'reservation', address })
									: undefined
							}
						/>
					)}
				</Show>

				<Show when={isContainer() || detail()?.children.length}>
					<Section
						title={t('subnet.children')}
						rows={detail()?.children ?? []}
						loading={detail.loading}
						emptyText={t('subnet.noChildren')}
						columns={childColumns()}
						add={
							can('edit')
								? {
										label: t('subnet.addSubnet'),
										run: () =>
											navigate(addHref(detail()?.free_blocks[0] ?? '')),
									}
								: undefined
						}
					>
						<Show when={detail()?.free_blocks.length}>
							<p class="subnet-free-blocks">
								{t('subnet.freeBlocks')}
								<For each={detail()?.free_blocks}>
									{(block: string): JSX.Element => (
										<Show
											when={can('edit')}
											fallback={<span class="badge">{block}</span>}
										>
											<a class="badge" href={addHref(block)}>
												{block}
											</a>
										</Show>
									)}
								</For>
							</p>
						</Show>
					</Section>
				</Show>

				<Show when={!isContainer() || detail()?.ranges.length}>
					<Section
						title={t('subnet.ranges')}
						rows={detail()?.ranges ?? []}
						loading={detail.loading}
						emptyText={t('subnet.noRanges')}
						columns={rangeColumns()}
						add={
							can('edit')
								? {
										label: t('subnet.addRange'),
										run: () => open({ kind: 'range' }),
									}
								: undefined
						}
						rowActions={
							can('edit')
								? (row: IpRangeJson): JSX.Element => {
										const name = `${row.start_ip} – ${row.end_ip}`
										return (
											<RowButtons
												name={name}
												disabled={remove.pending()}
												on_edit={() => open({ kind: 'range', row })}
												on_delete={() =>
													void deleteItem('noun.ipRange', name, () =>
														delete_range(props.id, row.id),
													)
												}
											/>
										)
									}
								: undefined
						}
					/>
				</Show>

				<Section
					title={t('subnet.addresses')}
					rows={detail()?.addresses ?? []}
					loading={detail.loading}
					emptyText={t(isContainer() ? 'subnet.noLooseAddresses' : 'subnet.noAddresses')}
					columns={addressColumns()}
					add={
						can('edit') && !isContainer()
							? {
									label: t('subnet.addReservation'),
									run: () => open({ kind: 'reservation' }),
								}
							: undefined
					}
					rowActions={
						can('edit') &&
						detail()?.addresses.some((row: SubnetAddressJson) => row.reservation)
							? (row: SubnetAddressJson): JSX.Element => (
									<Show when={row.reservation} keyed>
										{(reservation: IpReservationJson): JSX.Element => (
											<RowButtons
												name={row.address}
												disabled={remove.pending()}
												on_edit={() =>
													open({ kind: 'reservation', row: reservation })
												}
												on_delete={() =>
													void deleteItem(
														'noun.ipReservation',
														row.address,
														() =>
															delete_reservation(
																props.id,
																reservation.id,
															),
													)
												}
											/>
										)}
									</Show>
								)
							: undefined
					}
				/>
			</DetailShell>
			<InlineError message={error()} />

			<Show when={dialog()} keyed>
				{(current: Dialog): JSX.Element =>
					current.kind === 'range' ? (
						<RangeDialog
							subnet_id={props.id}
							row={current.row}
							on_close={() => setDialog(null)}
						/>
					) : (
						<ReservationDialog
							subnet_id={props.id}
							row={current.row}
							address={current.address}
							on_close={() => setDialog(null)}
						/>
					)
				}
			</Show>
		</div>
	)
}
