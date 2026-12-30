/**
 * /billing — monthly lot counts of the managed bundles (`billing.read`; snapshot
 * and finalize need `billing.manage`).
 * One period at a time: live counts while it runs, then the stored
 * snapshot (draft, then final). The tenant grid shows one column per
 * billed metric of each contracted bundle; a cell opens the objects behind
 * it with their changes against the previous snapshot.
 */
import { Pill, SegmentedControl } from '@serkonda7/solid-components'
import {
	IconAlertTriangle,
	IconChevronLeft,
	IconChevronRight,
	IconDownload,
	IconX,
} from '@tabler/icons-solidjs'
import type {
	BillingBundleJson,
	BillingExceptionJson,
	BillingExceptionKind,
	BillingItemType,
	BillingLineMetric,
	BillingLineMetricConfig,
} from 'shared/src/types'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import {
	type BillingCountJson,
	type BillingItemJson,
	type BillingOverviewJson,
	type BillingReportJson,
	billing_export_url,
	fetch_billing_changes,
	fetch_billing_items,
	fetch_billing_overview,
	fetch_billing_report,
	finalize_billing_period,
	take_billing_snapshot,
} from '../../api/billing'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { locale, t, tp } from '../../i18n'
import { billingExceptionLabel, billingLineLabel, billingMetricHint } from '../../i18n/labels'
import {
	use_column_order,
	use_dynamic_visible_columns,
	use_visible_columns,
} from '../../lib/column_visibility'
import { createRecord, useAction } from '../../lib/resource'
import { navigate, queryParam } from '../../lib/router'
import { canGlobal } from '../../lib/session'
import { formatTime } from '../../lib/time'

/** Exceptions listed per kind before "… and N more". */
const EXCEPTIONS_SHOWN = 5

type Tab = 'tenants' | 'bundles' | 'changes'

interface Line {
	tenant: number
	bundle: number
	metric: BillingLineMetric
	/**
	 * `line_name`: a flat rate's custom name, a sum's `module.field`; empty
	 * for the metric's own.
	 */
	name: string
}

/** Metrics whose cells list objects (`base` is a fixed value). */
function hasItems(metric: BillingLineMetric): boolean {
	return metric !== 'base'
}

function lineKey(tenant: number, bundle: number, metric: string, name: string): string {
	return `${tenant}:${bundle}:${metric}:${name}`
}

/** `2026-11` as "November 2026" in the UI language. */
function periodLabel(period: string): string {
	const [year, month] = period.split('-').map(Number)
	return new Intl.DateTimeFormat(locale(), {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1)))
}

/** Signed change of lots, or nothing without a previous value or change. */
function Delta(props: { lots: number; previous: number | null }): JSX.Element {
	const delta = (): number => (props.previous === null ? 0 : props.lots - props.previous)
	return (
		<Show when={delta() !== 0}>
			<span class={delta() > 0 ? 'billing-delta up' : 'billing-delta down'}>
				{delta() > 0 ? `+${delta()}` : `−${-delta()}`}
			</span>
		</Show>
	)
}

/** Link target of a billed object, if it has a page. */
function itemHref(item: { item_type: BillingItemType; ref_id: number | null }): string | null {
	if (item.ref_id === null) {
		return null
	}
	switch (item.item_type) {
		case 'vm':
			return `/devices/vm/${item.ref_id}`
		case 'employee':
			return `/employees/${item.ref_id}`
		default:
			return `/devices/${item.ref_id}`
	}
}

function itemTypeLabel(type: BillingItemType): string {
	switch (type) {
		case 'device':
			return tp('entity.device', 1)
		case 'vm':
			return tp('entity.virtualMachine', 1)
		case 'employee':
			return tp('entity.employee', 1)
		case 'interface':
			return t('billing.itemType.interface')
		default:
			return t('billing.itemType.m365User')
	}
}

function ItemName(props: { item: BillingItemJson | BillingExceptionJson }): JSX.Element {
	const href = (): string | null =>
		props.item.item_type === null
			? null
			: itemHref({ ...props.item, item_type: props.item.item_type })
	return (
		<Show when={href()} fallback={<span>{props.item.item_repr}</span>}>
			{(to: () => string) => <a href={to()}>{props.item.item_repr}</a>}
		</Show>
	)
}

/** Findings that are not billed, grouped by kind. */
function Exceptions(props: { exceptions: BillingExceptionJson[] }): JSX.Element {
	const groups = (): [BillingExceptionKind, BillingExceptionJson[]][] => {
		const byKind = new Map<BillingExceptionKind, BillingExceptionJson[]>()
		for (const e of props.exceptions) {
			byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e])
		}
		return [...byKind.entries()]
	}
	const where = (e: BillingExceptionJson): string =>
		[e.tenant_name, e.bundle_name].filter(Boolean).join(' · ')
	return (
		<Show when={props.exceptions.length > 0}>
			<section class="billing-callout" aria-labelledby="billing-exceptions">
				<h3 id="billing-exceptions">
					<IconAlertTriangle size={16} aria-hidden="true" />
					{tp('billing.exceptionsTitle', props.exceptions.length)}
				</h3>
				<For each={groups()}>
					{([kind, list]: [BillingExceptionKind, BillingExceptionJson[]]) => (
						<details>
							<summary>{billingExceptionLabel(kind, list.length)}</summary>
							<ul>
								<For each={list.slice(0, EXCEPTIONS_SHOWN)}>
									{(e: BillingExceptionJson) => (
										<li>
											<Show when={e.item_repr !== null}>
												<ItemName item={e} />
												<Show when={where(e)}> — </Show>
											</Show>
											<span class="text-muted">{where(e)}</span>
										</li>
									)}
								</For>
								<Show when={list.length > EXCEPTIONS_SHOWN}>
									<li class="text-muted">
										{t('billing.exceptionsMore', {
											count: list.length - EXCEPTIONS_SHOWN,
										})}
									</li>
								</Show>
							</ul>
						</details>
					)}
				</For>
			</section>
		</Show>
	)
}

/** GB a legacy `storage` value or item stands for. */
function gbLabel(gb: number): string {
	return t('billing.gb', { gb: gb.toLocaleString(locale()) })
}

/** Amount behind the lots of a `sum` or legacy `storage` line; null for others. */
function quantityLabel(c: BillingCountJson): string | null {
	if (c.metric === 'sum') {
		return c.quantity.toLocaleString(locale())
	}
	return c.metric === 'storage' ? gbLabel(c.quantity) : null
}

/** Tenants × billed metrics, grouped by bundle. */
function TenantGrid(props: {
	report: BillingReportJson
	search: string
	selected: Line | null
	onSelect: (line: Line) => void
}): JSX.Element {
	const counts = createMemo(
		() =>
			new Map(
				props.report.counts.map((c) => [
					lineKey(c.tenant_id, c.bundle_id, c.metric, c.line_name),
					c,
				]),
			),
	)
	const tenants = createMemo(() => {
		const seen = new Map<number, BillingCountJson>()
		for (const c of props.report.counts) {
			if (!seen.has(c.tenant_id)) {
				seen.set(c.tenant_id, c)
			}
		}
		const term = props.search.trim().toLowerCase()
		return [...seen.values()].filter(
			(c) =>
				term === '' ||
				c.tenant_name.toLowerCase().includes(term) ||
				(c.customer_number ?? '').toLowerCase().includes(term),
		)
	})
	const bundles = createMemo(
		(): Map<string, BillingBundleJson> =>
			new Map(props.report.bundles.map((b: BillingBundleJson) => [String(b.id), b] as const)),
	)
	const total = (bundle: number, config: BillingLineMetricConfig): number =>
		props.report.counts
			.filter(
				(c) =>
					c.bundle_id === bundle &&
					c.metric === config.metric &&
					c.line_name === (config.name ?? ''),
			)
			.reduce((sum, c) => sum + c.lots, 0)
	const isSelected = (line: Line): boolean =>
		props.selected !== null &&
		lineKey(line.tenant, line.bundle, line.metric, line.name) ===
			lineKey(
				props.selected.tenant,
				props.selected.bundle,
				props.selected.metric,
				props.selected.name,
			)

	const metricCell = (
		tenant: BillingCountJson,
		bundle: BillingBundleJson,
		config: BillingLineMetricConfig,
		first: () => boolean,
	): JSX.Element => {
		const line: Line = {
			tenant: tenant.tenant_id,
			bundle: bundle.id,
			metric: config.metric,
			name: config.name ?? '',
		}
		const count = (): BillingCountJson | undefined =>
			counts().get(lineKey(line.tenant, line.bundle, line.metric, line.name))
		return (
			<span
				class="billing-cell"
				classList={{ 'billing-selected': isSelected(line) }}
				title={count()?.service_level_name ?? t('billing.noContract')}
			>
				<Show when={count()} fallback={<span class="text-muted">—</span>}>
					{(c: () => BillingCountJson) => (
						<>
							<Show
								when={hasItems(c().metric)}
								fallback={<span class="billing-lots">{c().lots}</span>}
							>
								<button
									type="button"
									class="billing-cell-button"
									onClick={() => props.onSelect(line)}
								>
									{c().lots}
								</button>
							</Show>
							<Delta lots={c().lots} previous={c().previous_lots} />
							<Show when={quantityLabel(c())}>
								{(label: () => string) => <span class="billing-gb">{label()}</span>}
							</Show>
							<Show when={first()}>
								<span class="billing-sla">{c().service_level_name}</span>
							</Show>
						</>
					)}
				</Show>
			</span>
		)
	}

	const columns = createMemo((): DataTableColumn<BillingCountJson>[] => [
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			sortValue: (tenant: BillingCountJson): string => tenant.tenant_name,
			getValue: (tenant: BillingCountJson): JSX.Element => (
				<a href={`/tenants/${tenant.tenant_id}`}>{tenant.tenant_name}</a>
			),
			footer: (): string => t('billing.total'),
		},
		{
			key: 'customer',
			label: t('billing.customerNumber'),
			class: 'text-muted',
			sortable: true,
			sortValue: (tenant: BillingCountJson): string | null => tenant.customer_number,
			getValue: (tenant: BillingCountJson): string => tenant.customer_number ?? '',
		},
		...props.report.bundles.flatMap((bundle: BillingBundleJson) =>
			bundle.metrics.map(
				(config: BillingLineMetricConfig): DataTableColumn<BillingCountJson> => {
					const name = config.name ?? ''
					const key = `${bundle.id}:${config.metric}:${name}`
					const first = (): boolean => groupStarts().has(key)
					return {
						key,
						label: `${bundle.name} · ${billingLineLabel(config)}`,
						headerGroup: String(bundle.id),
						get class(): string {
							return first() ? 'num billing-group-start' : 'num'
						},
						sortable: true,
						sortValue: (tenant: BillingCountJson): number | undefined =>
							counts().get(lineKey(tenant.tenant_id, bundle.id, config.metric, name))
								?.lots,
						header: (): JSX.Element => (
							<span title={billingMetricHint(config.metric)}>
								{billingLineLabel(config)}
							</span>
						),
						getValue: (tenant: BillingCountJson): JSX.Element =>
							metricCell(tenant, bundle, config, first),
						footer: (): number => total(bundle.id, config),
					}
				},
			),
		),
	])
	const columnKeys = (): string[] => columns().map((c) => c.key)
	const [visibleColumns, setVisibleColumns] = use_dynamic_visible_columns(
		'billing-tenants',
		columnKeys,
	)
	// Metric keys start with their bundle's id.
	const [columnOrder, setColumnOrder] = use_column_order(
		'billing-tenants',
		columnKeys,
		(key) => key.split(':')[0] ?? key,
	)
	/** Metric columns that open a bundle's header cell, as shown. */
	const groupStarts = createMemo((): Set<string> => {
		const byKey = new Map(columns().map((c) => [c.key, c]))
		const visible = new Set(visibleColumns())
		const starts = new Set<string>()
		let previous: string | undefined
		for (const key of columnOrder()) {
			const column = byKey.get(key)
			if (!column || !visible.has(key)) {
				continue
			}
			if (column.headerGroup !== undefined && column.headerGroup !== previous) {
				starts.add(key)
			}
			previous = column.headerGroup
		}
		return starts
	})

	return (
		<DataTable
			class="billing-grid"
			rows={tenants}
			columns={columns()}
			showColumnCustomizer
			visibleColumns={visibleColumns}
			onVisibleColumnsChange={setVisibleColumns}
			columnOrder={columnOrder}
			onColumnOrderChange={setColumnOrder}
			getRowId={(tenant: BillingCountJson): number => tenant.tenant_id}
			headerGroupLabel={(key: string): JSX.Element => {
				const bundle = bundles().get(key)
				return bundle && <a href={`/managed-bundles/${bundle.id}`}>{bundle.name}</a>
			}}
		/>
	)
}

interface BundleSum {
	bundle: string
	metric: BillingLineMetric
	name: string
	level: string
	tenants: number
	lots: number
	previous: number | null
}

/** Lot totals per bundle, metric and service level. */
function BundleSummary(props: { report: BillingReportJson }): JSX.Element {
	const rows = (): BundleSum[] => {
		const sums = new Map<string, BundleSum>()
		const order = new Map(
			props.report.bundles.flatMap((b, i) =>
				b.metrics.map(
					(m, j) => [`${b.id}:${m.metric}:${m.name ?? ''}`, i * 100 + j] as const,
				),
			),
		)
		const sorted = [...props.report.counts].sort(
			(a, b) =>
				(order.get(`${a.bundle_id}:${a.metric}:${a.line_name}`) ?? 0) -
					(order.get(`${b.bundle_id}:${b.metric}:${b.line_name}`) ?? 0) ||
				a.service_level_name.localeCompare(b.service_level_name),
		)
		for (const c of sorted) {
			const key = `${c.bundle_id}:${c.metric}:${c.line_name}:${c.service_level_name}`
			const sum = sums.get(key) ?? {
				bundle: c.bundle_name,
				metric: c.metric,
				name: c.line_name,
				level: c.service_level_name,
				tenants: 0,
				lots: 0,
				previous: null,
			}
			sum.tenants += 1
			sum.lots += c.lots
			if (c.previous_lots !== null) {
				sum.previous = (sum.previous ?? 0) + c.previous_lots
			}
			sums.set(key, sum)
		}
		return [...sums.values()]
	}
	const lots = (): number => rows().reduce((sum, row) => sum + row.lots, 0)
	const previous = (): number | null =>
		rows().some((row) => row.previous !== null)
			? rows().reduce((sum, row) => sum + (row.previous ?? 0), 0)
			: null
	const columns: DataTableColumn<BundleSum>[] = [
		{
			key: 'bundle',
			label: tp('entity.managedBundle', 1),
			sortable: true,
			getValue: (row: BundleSum): string => row.bundle,
			footer: (): string => t('billing.total'),
		},
		{
			key: 'metric',
			label: t('billing.metric'),
			sortable: true,
			sortValue: (row: BundleSum): string => billingLineLabel(row),
			getValue: (row: BundleSum): string => billingLineLabel(row),
		},
		{
			key: 'level',
			label: tp('entity.serviceLevel', 1),
			sortable: true,
			getValue: (row: BundleSum): string => row.level,
		},
		{
			key: 'tenants',
			label: tp('entity.tenant', 2),
			class: 'num',
			sortable: true,
			getValue: (row: BundleSum): number => row.tenants,
		},
		{
			key: 'lots',
			label: t('billing.lotsColumn'),
			class: 'num',
			sortable: true,
			getValue: (row: BundleSum): JSX.Element => (
				<>
					<span class="billing-lots">{row.lots}</span>
					<Delta lots={row.lots} previous={row.previous} />
				</>
			),
			footer: (): JSX.Element => (
				<>
					<span class="billing-lots">{lots()}</span>
					<Delta lots={lots()} previous={previous()} />
				</>
			),
		},
		{
			key: 'previous',
			label: t('billing.previousColumn'),
			class: 'num text-muted',
			sortable: true,
			getValue: (row: BundleSum): number | string => row.previous ?? '—',
			footer: (): number | string => previous() ?? '—',
		},
	]
	const columnKeys = columns.map((c) => c.key)
	const [visibleColumns, setVisibleColumns] = use_visible_columns('billing-bundles', columnKeys)
	const [columnOrder, setColumnOrder] = use_column_order('billing-bundles', () => columnKeys)
	return (
		<DataTable
			class="billing-grid"
			rows={rows}
			columns={columns}
			showColumnCustomizer
			visibleColumns={visibleColumns}
			onVisibleColumnsChange={setVisibleColumns}
			columnOrder={columnOrder}
			onColumnOrderChange={setColumnOrder}
			getRowId={(row: BundleSum): string =>
				`${row.bundle}:${row.metric}:${row.name}:${row.level}`
			}
		/>
	)
}

/** Detail of an item: the summed value of a `sum` one, the GB of a `storage` one. */
function itemDetail(item: BillingItemJson): string {
	if (item.metric === 'sum' && item.detail !== null) {
		return Number(item.detail).toLocaleString(locale())
	}
	if (item.metric === 'storage' && item.detail !== null) {
		return gbLabel(Number(item.detail))
	}
	return item.detail ?? ''
}

/** Objects in a table: their kind, details and change tag; `line` adds the context columns. */
function ItemTable(props: { items: BillingItemJson[]; withLine?: boolean }): JSX.Element {
	const lineColumns: DataTableColumn<BillingItemJson>[] = [
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (item: BillingItemJson): string => item.tenant_name,
		},
		{
			key: 'bundle',
			label: tp('entity.managedBundle', 1),
			sortable: true,
			getValue: (item: BillingItemJson): string => item.bundle_name,
		},
		{
			key: 'metric',
			label: t('billing.metric'),
			sortable: true,
			sortValue: (item: BillingItemJson): string => lineLabel(item),
			getValue: (item: BillingItemJson): string => lineLabel(item),
		},
	]
	const itemColumns: DataTableColumn<BillingItemJson>[] = [
		{
			key: 'object',
			label: t('billing.object'),
			sortable: true,
			sortValue: (item: BillingItemJson): string => item.item_repr,
			getValue: (item: BillingItemJson): JSX.Element => (
				<Show
					when={item.change !== 'removed'}
					fallback={<span class="billing-removed">{item.item_repr}</span>}
				>
					<ItemName item={item} />
				</Show>
			),
		},
		{
			key: 'kind',
			label: t('billing.kind'),
			sortable: true,
			sortValue: (item: BillingItemJson): string => itemTypeLabel(item.item_type),
			getValue: (item: BillingItemJson): string => itemTypeLabel(item.item_type),
		},
		{
			key: 'detail',
			label: t('common.details'),
			class: 'text-muted',
			sortable: true,
			sortValue: (item: BillingItemJson): string => itemDetail(item),
			getValue: (item: BillingItemJson): string => itemDetail(item),
		},
		{
			key: 'change',
			label: t('billing.changeColumn'),
			sortable: true,
			getValue: (item: BillingItemJson): JSX.Element => (
				<Show when={item.change}>
					{(change: () => 'added' | 'removed') => (
						<Pill class={`billing-tag ${change()}`}>
							{t(
								change() === 'added'
									? 'billing.change.added'
									: 'billing.change.removed',
							)}
						</Pill>
					)}
				</Show>
			),
		},
	]
	const columns = props.withLine ? [...lineColumns, ...itemColumns] : itemColumns
	const columnKeys = columns.map((c) => c.key)
	const storageKey = props.withLine ? 'billing-changes' : 'billing-items'
	const [visibleColumns, setVisibleColumns] = use_visible_columns(storageKey, columnKeys)
	const [columnOrder, setColumnOrder] = use_column_order(storageKey, () => columnKeys)
	return (
		<DataTable
			class="billing-items"
			rows={() => props.items}
			columns={columns}
			showColumnCustomizer
			visibleColumns={visibleColumns}
			onVisibleColumnsChange={setVisibleColumns}
			columnOrder={columnOrder}
			onColumnOrderChange={setColumnOrder}
			getRowId={(item: BillingItemJson): string =>
				`${item.tenant_id}:${item.bundle_id}:${item.metric}:${item.line_name}:${item.item_type}:${item.item_id}`
			}
		/>
	)
}

/** Label of an item's billing line. */
function lineLabel(item: BillingItemJson): string {
	return billingLineLabel({ metric: item.metric, name: item.line_name })
}

/** Objects behind one cell. */
function ItemsPanel(props: {
	period: string
	line: Line
	report: BillingReportJson
	onClose: () => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [items] = createRecord(
		() => ({ period: props.period, line: props.line }),
		({ period, line }: { period: string; line: Line }) => fetch_billing_items(period, line),
		setError,
	)
	const count = (): BillingCountJson | undefined =>
		props.report.counts.find(
			(c) =>
				c.tenant_id === props.line.tenant &&
				c.bundle_id === props.line.bundle &&
				c.metric === props.line.metric &&
				c.line_name === props.line.name,
		)
	return (
		<section class="billing-panel" aria-labelledby="billing-panel-title">
			<div class="billing-panel-header">
				<h3 id="billing-panel-title">
					{t('billing.itemsTitle', {
						tenant: count()?.tenant_name ?? '',
						bundle: count()?.bundle_name ?? '',
						metric: billingLineLabel(props.line),
					})}
					{' · '}
					{tp('billing.lots', count()?.lots ?? 0)}
					<Delta lots={count()?.lots ?? 0} previous={count()?.previous_lots ?? null} />
				</h3>
				<button type="button" class="icon-btn" onClick={() => props.onClose()}>
					<IconX size={16} aria-hidden="true" />
					<span class="visually-hidden">{t('common.close')}</span>
				</button>
			</div>
			<Show when={!items.loading} fallback={<Loading message={t('common.loading')} />}>
				<Show
					when={(items() ?? []).length > 0}
					fallback={<Empty message={t('billing.noItems')} />}
				>
					<ItemTable items={items() ?? []} />
				</Show>
			</Show>
			<InlineError message={error()} />
		</section>
	)
}

/** Every added or removed object of the period. */
function ChangesList(props: { period: string; previous: string | null }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [changes] = createRecord(() => props.period, fetch_billing_changes, setError)
	return (
		<Show when={props.previous} fallback={<Empty message={t('billing.noPrevious')} />}>
			{(previous: () => string) => (
				<Show when={!changes.loading} fallback={<Loading message={t('common.loading')} />}>
					<Show
						when={(changes() ?? []).length > 0}
						fallback={
							<Empty
								message={t('billing.noChanges', {
									period: periodLabel(previous()),
								})}
							/>
						}
					>
						<ItemTable items={changes() ?? []} withLine />
					</Show>
					<InlineError message={error()} />
				</Show>
			)}
		</Show>
	)
}

/**
 * The cutoff day: the period ends at the midnight after it (Europe/Berlin,
 * like the server), so the day is the one of the second before.
 */
function cutoffLabel(cutoffAt: number): string {
	return new Intl.DateTimeFormat(locale(), {
		dateStyle: 'medium',
		timeZone: 'Europe/Berlin',
	}).format(new Date((cutoffAt - 1) * 1000))
}

/** One line under the header: cutoff, snapshot and comparison. */
function metaLine(report: BillingReportJson, overview: BillingOverviewJson): string {
	const cutoff = cutoffLabel(report.cutoff_at)
	const snap = report.snapshot
	let text: string
	if (!snap) {
		text =
			report.period === overview.current_period
				? t('billing.metaLive', { cutoff })
				: t('billing.metaDue', { cutoff })
	} else {
		text = snap.taken_by
			? t('billing.metaTaken', {
					cutoff,
					time: formatTime(snap.taken_at),
					user: snap.taken_by,
				})
			: t('billing.metaTakenAuto', { cutoff, time: formatTime(snap.taken_at) })
		if (snap.finalized_at !== null) {
			text += t('billing.metaFinal', {
				time: formatTime(snap.finalized_at),
				user: snap.finalized_by ?? '',
			})
		}
	}
	if (report.previous_period) {
		text += t('billing.metaCompared', { period: periodLabel(report.previous_period) })
	}
	return text
}

/** Periods the picker offers: stored ones plus the due and the running one, newest first. */
function periodChoices(overview: BillingOverviewJson): string[] {
	const all = new Set([
		overview.current_period,
		overview.due_period,
		...overview.periods.map((p) => p.period),
	])
	return [...all].sort().reverse()
}

const loadOverview = (_: true): ReturnType<typeof fetch_billing_overview> =>
	fetch_billing_overview()

export function BillingPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [overview, overviewOps] = createRecord(() => true as const, loadOverview, setError)
	const [chosen, setChosen] = createSignal(queryParam('period'))
	const period = (): string | null => chosen() || overview()?.current_period || null
	const [report, reportOps] = createRecord(period, fetch_billing_report, setError, {
		keepPrevious: true,
	})
	const [tab, setTab] = createSignal<Tab>('tenants')
	const [search, setSearch] = createSignal('')
	const [selected, setSelected] = createSignal<Line | null>(null)
	const action = useAction(setError)

	const choices = (): string[] => {
		const o = overview()
		return o ? periodChoices(o) : []
	}
	function choose(next: string): void {
		setChosen(next)
		setSelected(null)
		navigate(`/billing?period=${next}`, { replace: true })
	}
	function step(delta: number): void {
		const list = choices()
		const i = list.indexOf(period() ?? '')
		const next = list[i - delta]
		if (next) {
			choose(next)
		}
	}
	const state = (): 'live' | 'draft' | 'final' => report()?.snapshot?.state ?? 'live'
	const canManage = (): boolean => canGlobal('billing.manage')
	const canSnapshot = (): boolean =>
		canManage() && period() === overview()?.due_period && state() !== 'final'

	async function refresh(): Promise<void> {
		await Promise.all([overviewOps.refetch(), reportOps.refetch()])
	}
	async function snapshot(): Promise<void> {
		const p = period()
		if (
			!p ||
			(state() === 'draft' &&
				!window.confirm(t('billing.confirmRetake', { period: periodLabel(p) })))
		) {
			return
		}
		if (await action.run(() => take_billing_snapshot(p))) {
			setSelected(null)
			await refresh()
		}
	}
	async function finalize(): Promise<void> {
		const p = period()
		if (!p || !window.confirm(t('billing.confirmFinalize', { period: periodLabel(p) }))) {
			return
		}
		if (await action.run(() => finalize_billing_period(p))) {
			await refresh()
		}
	}

	return (
		<div class="billing-page">
			<div class="page-header">
				<div class="page-header-title">
					<h2>{t('billing.title')}</h2>
					<Show when={period()}>
						{(p: () => string) => (
							<div class="billing-period">
								<button
									type="button"
									class="icon-btn"
									disabled={choices().indexOf(p()) >= choices().length - 1}
									onClick={() => step(-1)}
								>
									<IconChevronLeft size={16} aria-hidden="true" />
									<span class="visually-hidden">
										{t('billing.previousPeriod')}
									</span>
								</button>
								<select
									aria-label={t('billing.period')}
									value={p()}
									onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
										choose(e.currentTarget.value)
									}
								>
									<For each={choices()}>
										{(choice: string) => (
											<option value={choice} selected={choice === p()}>
												{periodLabel(choice)}
											</option>
										)}
									</For>
								</select>
								<button
									type="button"
									class="icon-btn"
									disabled={choices().indexOf(p()) <= 0}
									onClick={() => step(1)}
								>
									<IconChevronRight size={16} aria-hidden="true" />
									<span class="visually-hidden">{t('billing.nextPeriod')}</span>
								</button>
								<span class={`badge billing-state ${state()}`}>
									{t(`billing.state.${state()}`)}
								</span>
							</div>
						)}
					</Show>
				</div>
				<div class="page-header-actions">
					<Show when={canManage() && state() === 'draft'}>
						<button
							type="button"
							class="billing-primary"
							disabled={action.pending()}
							onClick={() => void finalize()}
						>
							{t('billing.finalize')}
						</button>
					</Show>
					<Show when={canSnapshot()}>
						<button
							type="button"
							classList={{ 'billing-primary': state() === 'live' }}
							disabled={action.pending()}
							onClick={() => void snapshot()}
						>
							{state() === 'draft'
								? t('billing.retakeSnapshot')
								: t('billing.takeSnapshot')}
						</button>
					</Show>
					<Show when={period()}>
						{(p: () => string) => (
							<button
								type="button"
								onClick={() => window.location.assign(billing_export_url(p()))}
							>
								<IconLabel icon={IconDownload}>{t('billing.exportCsv')}</IconLabel>
							</button>
						)}
					</Show>
				</div>
			</div>

			<InlineError message={error()} />

			<Show
				when={report()}
				fallback={
					<Show when={report.loading || overview.loading}>
						<Loading message={t('billing.loading')} />
					</Show>
				}
			>
				{(r: () => BillingReportJson) => (
					<>
						<Show when={overview()}>
							{(o: () => BillingOverviewJson) => (
								<p class="page-subtitle">{metaLine(r(), o())}</p>
							)}
						</Show>

						<Exceptions exceptions={r().exceptions} />

						<div class="billing-toolbar">
							<SegmentedControl
								ariaLabel={t('billing.title')}
								options={[
									{ value: 'tenants', label: t('billing.tabTenants') },
									{ value: 'bundles', label: t('billing.tabBundles') },
									{
										value: 'changes',
										label: t('billing.tabChanges', {
											added: r().added,
											removed: r().removed,
										}),
									},
								]}
								value={tab()}
								onChange={setTab}
							/>
							<Show when={tab() === 'tenants'}>
								<input
									type="search"
									class="billing-search"
									placeholder={t('billing.searchTenant')}
									aria-label={t('billing.searchTenant')}
									value={search()}
									onInput={(
										e: InputEvent & { currentTarget: HTMLInputElement },
									) => setSearch(e.currentTarget.value)}
								/>
							</Show>
						</div>

						<Show
							when={r().counts.length > 0}
							fallback={<Empty message={t('billing.empty')} />}
						>
							<Show when={tab() === 'tenants'}>
								<TenantGrid
									report={r()}
									search={search()}
									selected={selected()}
									onSelect={setSelected}
								/>
								<Show when={selected()}>
									{(line: () => Line) => (
										<ItemsPanel
											period={r().period}
											line={line()}
											report={r()}
											onClose={() => setSelected(null)}
										/>
									)}
								</Show>
							</Show>
							<Show when={tab() === 'bundles'}>
								<BundleSummary report={r()} />
							</Show>
						</Show>
						<Show when={tab() === 'changes'}>
							<ChangesList period={r().period} previous={r().previous_period} />
						</Show>
					</>
				)}
			</Show>
		</div>
	)
}
