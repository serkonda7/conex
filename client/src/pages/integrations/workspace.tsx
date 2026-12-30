import { SegmentedControl, type SegmentedControlOption } from '@serkonda7/solid-components'
import {
	IconAlertTriangle,
	IconArrowBackUp,
	IconRefresh,
	IconSettings,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { INTEGRATION_PROVIDERS, type IntegrationReport } from 'shared/src/schemas'
import { createEffect, createMemo, createSignal, For, type JSX, mapArray, on, Show } from 'solid-js'
import {
	fetch_integration_report,
	fetch_integrations,
	type IntegrationJson,
	type IntegrationProvider,
	run_sync,
} from '../../api/integrations'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { createRecord, createRows } from '../../lib/resource'
import {
	navigate,
	parseId,
	queryParam,
	replaceAnchor,
	replaceQuery,
	routeAnchor,
	usePageMeta,
} from '../../lib/router'
import { can, canGlobal, isScoped, sessionTenantId } from '../../lib/session'
import {
	contextGroups,
	contextTenantRows,
	setTenantContext,
	type TenantContextFilters,
	tenantContext,
	tenantContextFilters,
} from '../../lib/tenant_context'
import { formatRelative, formatTime } from '../../lib/time'
import { AllLinks } from './all_links'
import { isTopLevel, type Kind, kindNoun } from './boards'
import {
	ISSUE_TYPES,
	type Issue,
	type IssueType,
	issuesOf,
	issueType,
	localObject,
	parseIssueType,
} from './findings'
import { IntegrationModeBanner, SyncIconButton } from './integration_card'
import { useWriter, type Written } from './link_writes'
import { CompletedList, OpenList } from './open_list'

type View = 'open' | 'links'

const KINDS: readonly Kind[] = ['tenant', 'site', 'device', 'employee']

type ReportSource = { provider: IntegrationProvider } & TenantContextFilters

/** Shared loader, so equal sources share one cache entry. */
function loadReport(s: ReportSource): Promise<Result<IntegrationReport, Error>> {
	return fetch_integration_report(s.provider, s)
}

/** An enabled integration with its consistency report for the shown tenants. */
interface Source {
	integration: IntegrationJson
	provider: IntegrationProvider
	issues: () => Issue[]
	loading: () => boolean
	/** Undefined while loading, null when never synced. */
	syncedAt: () => number | null | undefined
}

/** Anchor `#<kind>s[/links]`: the object type and view. */
function parseAnchor(raw: string): { kind: Kind | 'all'; view: View } {
	const [kinds, view] = raw.split('/')
	return {
		kind: KINDS.find((kind) => `${kind}s` === kinds) ?? 'all',
		view: view === 'links' ? 'links' : 'open',
	}
}

const ISSUE_TYPE_LABELS: Record<IssueType, () => string> = {
	suggestion: () => t('integration.issueSuggestion'),
	data: () => t('integration.issueData'),
	status: () => t('integration.issueStatus'),
	assignment: () => t('integration.issueAssignment'),
	port: () => t('integration.issuePort'),
	connection: () => t('integration.issueConnection'),
	missing: () => t('integration.issueMissing'),
	gone: () => t('integration.issueGone'),
}

/**
 * /integrations — everyday work with the connected systems for the tenant of
 * the global selection. One tile per enabled integration shows its open issues
 * and data age, syncs it and filters the list. "Findings" lists every object with
 * something to settle, over all integrations; "Links" shows each object's
 * counterparts. Without a tenant, "Findings" counts the issues per tenant.
 * `?tenant=` (from a tenant's "Needs attention" list) wins until the selector
 * is switched; `?provider=` and `?type=` preselect the filters. Credentials,
 * health and setup live on /integrations/connections.
 */
export function IntegrationsWorkspacePage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const writer = useWriter(setError)
	const initial = parseAnchor(routeAnchor())
	const [kind, setKind] = createSignal<Kind | 'all'>(initial.kind)
	const [view, setView] = createSignal<View>(initial.view)
	const [provider, setProvider] = createSignal(queryParam('provider'))
	const [type, setType] = createSignal(parseIssueType(queryParam('type')))
	const [search, setSearch] = createSignal('')
	const [showCompleted, setShowCompleted] = createSignal(false)
	const [syncing, setSyncing] = createSignal<ReadonlySet<IntegrationProvider>>(new Set())
	const [queryTenant, setQueryTenant] = createSignal(parseId(queryParam('tenant')))
	createEffect(
		on(
			tenantContext,
			() => {
				setQueryTenant(null)
				replaceQuery({ tenant: '' })
				writer.clear()
			},
			{ defer: true },
		),
	)

	usePageMeta(() => ({ name: tp('entity.integration', 2) }))

	const filters = (): TenantContextFilters => tenantContextFilters(queryTenant() ?? undefined)
	const tenant = (): number | null => filters().tenant ?? sessionTenantId()
	const needle = (): string => search().trim().toLowerCase()

	/** Whose data is shown, and synced: the tenant, group or everyone. */
	const scopeName = (): string => {
		const id = tenant()
		if (id !== null) {
			return contextTenantRows().find((row) => row.id === id)?.name ?? `#${id}`
		}
		const group = contextGroups().find((g) => g.id === filters().tenant_group)
		return group?.name ?? t('common.allTenants')
	}
	/** A sync covers one tenant or all of them; there is none for a group. */
	const syncScope = (): string => (tenant() === null ? t('common.allTenants') : scopeName())
	const canSync = (): boolean =>
		can('edit') &&
		(tenant() === null
			? canGlobal('integrations.manage')
			: can('integrations.write') || can('integrations.manage'))

	const [integrations] = createRows(fetch_integrations, setError)
	const enabled = createMemo(() =>
		INTEGRATION_PROVIDERS.flatMap(
			(p) => integrations()?.filter((i) => i.provider === p && i.enabled) ?? [],
		),
	)
	const sources = mapArray(enabled, (integration: IntegrationJson): Source => {
		const [report] = createRecord(
			() => ({ provider: integration.provider, ...filters() }),
			loadReport,
			setError,
		)
		const issues = createMemo(() => {
			const loaded = report()
			return loaded ? issuesOf(loaded, integration) : []
		})
		return {
			integration,
			provider: integration.provider,
			issues,
			loading: () => report.loading,
			syncedAt: () => (report.loading ? undefined : report()?.synced_at),
		}
	})
	const loading = (): boolean => sources().some((s) => s.loading())
	/** Provider filter; an unknown or disabled one shows all. */
	const chosen = (): IntegrationProvider | null =>
		enabled().find((i) => i.provider === provider())?.provider ?? null

	// Filters, from the outside in: the counts of each control apply the ones before it.
	const ofProvider = createMemo(() =>
		sources()
			.filter((s) => chosen() === null || s.provider === chosen())
			.flatMap((s) => s.issues()),
	)
	const ofKind = createMemo(() =>
		ofProvider().filter((i) => kind() === 'all' || i.kind === kind()),
	)
	const ofType = createMemo(() =>
		ofKind().filter((i) => type() === '' || issueType(i.finding.kind) === type()),
	)

	/** Without a tenant, issues of devices and employees are counted per tenant. */
	const byTenant = (): boolean => {
		const k = kind()
		return tenant() === null && (k === 'all' || !isTopLevel(k))
	}
	const listed = createMemo(() =>
		ofType().filter((issue) => {
			const f = issue.finding
			// "All" of every tenant is an overview: external customers and the
			// like without a tenant are listed under their object type.
			if (byTenant() && (kind() === 'all' || f.tenant_id !== null)) {
				return false
			}
			return [
				localObject(issue)?.name,
				f.external_name,
				f.external_id,
				f.tenant_name,
				f.local,
				f.remote,
			].some((v) => (v ?? '').toLowerCase().includes(needle()))
		}),
	)

	interface TenantRow {
		id: number
		name: string
		total: number
		counts: Map<IntegrationProvider, number>
	}
	const tenantRows = createMemo((): TenantRow[] => {
		const out = new Map<number, TenantRow>()
		for (const { provider: p, finding: f } of ofType()) {
			if (f.tenant_id === null) {
				continue
			}
			const row = out.get(f.tenant_id) ?? {
				id: f.tenant_id,
				name: f.tenant_name ?? `#${f.tenant_id}`,
				total: 0,
				counts: new Map(),
			}
			row.total += 1
			row.counts.set(p, (row.counts.get(p) ?? 0) + 1)
			out.set(row.id, row)
		}
		return [...out.values()]
			.filter((row) => row.name.toLowerCase().includes(needle()))
			.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
	})

	/** Issues "All" leaves out of the overview: they belong to no tenant. */
	const withoutTenant = createMemo(() =>
		kind() === 'all' && needle() === ''
			? ofType().filter((issue) => issue.finding.tenant_id === null)
			: [],
	)

	const openObjects = createMemo(
		() =>
			new Set(
				ofProvider().flatMap((issue) => {
					const local = localObject(issue)
					return local ? [`${issue.kind}:${local.id}`] : []
				}),
			),
	)

	const hasLevel = (level: Kind): boolean =>
		level === 'employee'
			? enabled().some((i) => i.capabilities.employees)
			: level === 'device'
				? enabled().some((i) => i.capabilities.devices)
				: enabled().some((i) => i.capabilities.link_level === level)
	/** Object types offered; tenants and sites are only linked by global users. */
	const kinds = (): Kind[] =>
		KINDS.filter(
			(k) =>
				hasLevel(k) &&
				(!isScoped() ||
					!isTopLevel(k) ||
					(view() === 'open' && ofProvider().some((i) => i.kind === k))),
		)
	/** The table shows one object type; "all" stands for devices there. */
	const linksKind = (): Kind => {
		const k = kind()
		return k === 'all' || !kinds().includes(k) ? 'device' : k
	}
	const kindOptions = createMemo((): SegmentedControlOption<Kind | 'all'>[] => {
		const count = (k: Kind): number => ofProvider().filter((i) => i.kind === k).length
		return [
			...(view() === 'open'
				? [
						{
							value: 'all' as const,
							label: t('matching.filterAll'),
							badge: ofProvider().length,
						},
					]
				: []),
			...kinds().map((k) => ({
				value: k,
				label: kindNoun(k, 2),
				badge: view() === 'open' ? count(k) : undefined,
			})),
		]
	})

	function show(nextKind: Kind | 'all', nextView: View): void {
		setKind(nextKind)
		setView(nextView)
		const anchor = nextKind === 'all' ? '' : `${nextKind}s`
		replaceAnchor(nextView === 'links' ? `${anchor || 'devices'}/links` : anchor)
	}

	function chooseProvider(next: IntegrationProvider): void {
		const value = chosen() === next ? '' : next
		setProvider(value)
		replaceQuery({ provider: value })
	}

	/** Syncs the given integrations at once; every failure is named. */
	async function sync(providers: IntegrationProvider[]): Promise<void> {
		const scope = tenant() ?? undefined
		setError(null)
		setSyncing((prev) => new Set([...prev, ...providers]))
		const failures = await Promise.all(
			providers.map(async (p) => {
				const res = await run_sync(p, scope)
				setSyncing((prev) => new Set([...prev].filter((other) => other !== p)))
				return Result.isError(res) ? `${providerLabel(p)}: ${res.error.message}` : null
			}),
		)
		const failed = failures.filter((f) => f !== null)
		if (failed.length > 0) {
			setError(failed.join(' · '))
		}
	}
	const isSyncing = (s: Source): boolean =>
		syncing().has(s.provider) || s.integration.last_sync?.state === 'running'
	const idle = (): IntegrationProvider[] =>
		sources()
			.filter((s) => !isSyncing(s))
			.map((s) => s.provider)

	const failing = (integration: IntegrationJson): string | null =>
		integration.last_error ??
		(integration.last_sync?.state === 'error' ? integration.last_sync.error : null)

	function tile(source: Source): JSX.Element {
		const name = providerLabel(source.provider)
		const age = (): string => {
			const at = source.syncedAt()
			if (isSyncing(source)) {
				return t('integration.syncing')
			}
			return at === undefined
				? '…'
				: at === null
					? t('integration.neverSynced')
					: t('integration.syncedAgo', { time: formatRelative(at) })
		}
		return (
			<div class="source-tile" classList={{ selected: chosen() === source.provider }}>
				<button
					type="button"
					class="source-tile-main"
					aria-pressed={chosen() === source.provider}
					title={t('integration.filterProvider', { name })}
					onClick={() => chooseProvider(source.provider)}
				>
					<span class="source-tile-name">
						<b>{name}</b>
						<Show when={!source.loading()}>
							<span class="badge">
								{tp('integration.openCount', source.issues().length)}
							</span>
						</Show>
					</span>
					<span
						class="integration-meta"
						title={source.syncedAt() ? formatTime(source.syncedAt() ?? 0) : undefined}
					>
						{age()}
					</span>
					<Show when={failing(source.integration)}>
						{(message: () => string): JSX.Element => (
							<span class="integration-meta text-warning" title={message()}>
								<IconLabel icon={IconAlertTriangle}>
									{t('integration.lastSyncFailed')}
								</IconLabel>
							</span>
						)}
					</Show>
				</button>
				<Show when={canSync()}>
					<SyncIconButton
						syncing={isSyncing(source)}
						disabled={false}
						label={t('integration.syncOne', { name, scope: syncScope() })}
						onClick={() => void sync([source.provider])}
					/>
				</Show>
			</div>
		)
	}

	function tenantList(): JSX.Element {
		return (
			<Show
				when={tenantRows().length > 0 || withoutTenant().length > 0}
				fallback={
					<Show when={listed().length === 0}>
						<Empty message={t('integration.nothingOpen')} />
					</Show>
				}
			>
				<div class="matching-scroll">
					<table class="matching-table link-table">
						<thead>
							<tr>
								<th scope="col">{tp('entity.tenant', 1)}</th>
								<For each={sources()}>
									{(s: Source) => (
										<th scope="col">{providerLabel(s.provider)}</th>
									)}
								</For>
							</tr>
						</thead>
						<tbody>
							<For each={tenantRows()}>
								{(row: TenantRow) => (
									<tr>
										<th scope="row">
											<button
												type="button"
												class="link-cell-value"
												onClick={() =>
													setTenantContext({ kind: 'tenant', id: row.id })
												}
											>
												<b>{row.name}</b>
											</button>
										</th>
										<For each={sources()}>
											{(s: Source) => (
												<td>
													{row.counts.get(s.provider) ?? (
														<span class="text-muted">—</span>
													)}
												</td>
											)}
										</For>
									</tr>
								)}
							</For>
							<Show when={withoutTenant()[0]}>
								{(first: () => Issue): JSX.Element => (
									<tr>
										<th scope="row">
											<button
												type="button"
												class="link-cell-value text-muted"
												onClick={() => show(first().kind, 'open')}
											>
												{t('integration.withoutTenant')}
											</button>
										</th>
										<For each={sources()}>
											{(s: Source) => (
												<td>
													{withoutTenant().filter(
														(issue) => issue.provider === s.provider,
													).length || <span class="text-muted">—</span>}
												</td>
											)}
										</For>
									</tr>
								)}
							</Show>
						</tbody>
					</table>
				</div>
			</Show>
		)
	}

	const openView = (): JSX.Element => (
		<Show when={!loading()} fallback={<Loading message={t('integration.loadingReport')} />}>
			<Show when={byTenant()}>{tenantList()}</Show>
			<Show when={!byTenant() || listed().length > 0}>
				<OpenList
					issues={listed()}
					writer={writer}
					showTenant={tenant() === null}
					setError={setError}
				/>
			</Show>
			<Show when={showCompleted() && !byTenant()}>
				<CompletedList
					integrations={enabled().filter(
						(i) => chosen() === null || i.provider === chosen(),
					)}
					kinds={completedKinds()}
					tenant={tenant()}
					openObjects={openObjects()}
					search={needle()}
					writer={writer}
					setError={setError}
				/>
			</Show>
		</Show>
	)
	/** Tenant boards list every customer: only on their own object type. */
	const completedKinds = (): Kind[] => {
		const k = kind()
		return k === 'all'
			? kinds().filter((other) => !isTopLevel(other))
			: isTopLevel(k) && isScoped()
				? []
				: [k]
	}

	return (
		<div class="integrations-workspace">
			<div class="integrations-header">
				<div class="matching-heading">
					<h2>{tp('entity.integration', 2)}</h2>
					<span class="text-muted">{scopeName()}</span>
				</div>
				<Show when={canSync() && enabled().length > 0}>
					<button
						type="button"
						disabled={idle().length === 0}
						title={t('integration.syncScope', { scope: syncScope() })}
						onClick={() => void sync(idle())}
					>
						<IconLabel icon={IconRefresh}>{t('integration.syncAll')}</IconLabel>
					</button>
				</Show>
				<Show when={can('integrations.manage')}>
					<button type="button" onClick={() => navigate('/integrations/connections')}>
						<IconLabel icon={IconSettings}>{t('integration.connections')}</IconLabel>
					</button>
				</Show>
			</div>
			<IntegrationModeBanner />
			<InlineError message={error()} alert />
			<Show
				when={integrations() !== undefined}
				fallback={
					<Loading message={t('list.loading', { noun: tp('noun.integration', 2) })} />
				}
			>
				<Show
					when={enabled().length > 0}
					fallback={<Empty message={t('matching.noIntegrations')} />}
				>
					<div class="source-tiles">
						<For each={sources()}>{tile}</For>
					</div>
					<div class="toolbar-row">
						<SegmentedControl
							ariaLabel={t('integration.views')}
							options={[
								{ value: 'open' as const, label: t('integration.viewOpen') },
								{ value: 'links' as const, label: t('integration.viewLinks') },
							]}
							value={view()}
							onChange={(next: View) => show(kind(), next)}
						/>
						<SegmentedControl
							ariaLabel={t('matching.kind')}
							options={kindOptions()}
							value={view() === 'links' ? linksKind() : kind()}
							onChange={(next: Kind | 'all') => show(next, view())}
						/>
						<input
							type="search"
							class="toolbar-search-input"
							aria-label={t('common.search')}
							placeholder={t('common.search')}
							value={search()}
							onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
								setSearch(e.currentTarget.value)
							}
						/>
						<Show when={view() === 'open'}>
							<SelectField
								id="integration-issue-type"
								label={t('integration.finding')}
								value={type()}
								onChange={(next: string) => {
									setType(parseIssueType(next))
									replaceQuery({ type: next })
								}}
								emptyLabel={t('integration.allFindings', {
									count: ofKind().length,
								})}
								options={ISSUE_TYPES.map((value) => ({
									value,
									label: `${ISSUE_TYPE_LABELS[value]()} (${ofKind().filter((i) => issueType(i.finding.kind) === value).length})`,
								}))}
							/>
							<Show when={!byTenant()}>
								<label class="show-completed">
									<input
										type="checkbox"
										checked={showCompleted()}
										onChange={(
											e: Event & { currentTarget: HTMLInputElement },
										) => setShowCompleted(e.currentTarget.checked)}
									/>
									{t('integration.showCompleted')}
								</label>
							</Show>
						</Show>
					</div>
					<Show when={view() === 'links'} fallback={openView()}>
						<AllLinks
							integrations={enabled().filter(
								(i) => chosen() === null || i.provider === chosen(),
							)}
							kind={linksKind()}
							tenant={tenant()}
							search={needle()}
							writer={writer}
							setError={setError}
						/>
					</Show>
				</Show>
			</Show>
			<div class="write-status" role="status">
				<Show when={writer.last()}>
					{(done: () => Written): JSX.Element => (
						<div class="write-status-bar">
							<span>{done().message}</span>
							<Show when={done().undo}>
								<button
									type="button"
									class="btn-small"
									disabled={writer.pending()}
									onClick={() => void writer.undo()}
								>
									<IconLabel icon={IconArrowBackUp}>
										{t('integration.undo')}
									</IconLabel>
								</button>
							</Show>
						</div>
					)}
				</Show>
			</div>
		</div>
	)
}
