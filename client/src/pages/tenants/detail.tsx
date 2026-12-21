import { Pill } from '@serkonda7/solid-components'
import {
	IconDeviceDesktop,
	IconDevices,
	IconFolder,
	IconMail,
	IconNetwork,
	IconPhone,
	IconPrinter,
	IconServer,
	IconStack3,
	IconUsers,
	IconWorld,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	type FindingKind,
	type LocationType,
	primaryPhone,
	type TenantBundleJson,
	websiteUrl,
} from 'shared/src/schemas'
import {
	createEffect,
	createMemo,
	createResource,
	createSignal,
	For,
	type JSX,
	Show,
} from 'solid-js'
import { logo_file_url } from '../../api/attachments'
import { fetch_changelog, type ObjectChangeJson } from '../../api/changelog'
import { fetch_all_document_templates } from '../../api/document_templates'
import { type FloorplanDrawingListJson, fetch_drawings } from '../../api/floorplan_drawings'
import {
	delete_tenant,
	fetch_sites,
	fetch_tenant,
	fetch_tenant_group,
	type SiteListItem,
	type TenantGroupRow,
	type TenantPage,
} from '../../api/tenancy'
import { ContactPersonList } from '../../components/contact_persons'
import { EmailList, PhoneList } from '../../components/contacts'
import {
	DetailHeader,
	DetailShell,
	type DetailStat,
	DetailStats,
	RecordLink,
	SpecSheetComments,
	useDetailDelete,
} from '../../components/detail_page'
import {
	canSeeExternalLinks,
	ExternalSystemLink,
	providerIcon,
} from '../../components/external_system_link'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { PlanButton } from '../../components/plan_tree'
import { PrintDialog } from '../../components/print_dialog'
import { t, tp } from '../../i18n'
import { findingKindLabel, providerLabel } from '../../i18n/labels'
import { createRecord, createRowsFor, type QueryResource } from '../../lib/resource'
import { path, useRoutePath } from '../../lib/router'
import { can } from '../../lib/session'
import { setTenantContext } from '../../lib/tenant_context'
import { formatRelative } from '../../lib/time'
import { ChangeActionBadge, ChangedObjectLink, changeUser } from '../changelog/common'
import { type DeviceRoleGroup, deviceGroupHref } from '../devices/links'
import {
	type ExternalPage,
	type TenantIntegration,
	tenantReportHref,
	useTenantIntegrations,
} from '../integrations/cards'
import { M365TenantCard } from '../integrations/m365'
import { TICKET_PROVIDER } from '../tickets/add'
import { TenantCompanyLink, TenantTickets } from '../tickets/tenant_tickets'

/** Built-in documents about a tenant, with their names in the menu and dialog. */
const PRINT_NAMES = {
	msp_report: 'document.mspReport',
} as const
type PrintKind = keyof typeof PRINT_NAMES
const PRINT_KINDS = Object.keys(PRINT_NAMES) as PrintKind[]

/** A document the print dialog opens: built in, or defined by a template. */
type Printing = { kind: PrintKind } | { template: { id: number; name: string } }

/** The document templates for the print menu; none when they cannot be loaded. */
async function fetchPrintTemplates(): Promise<{ id: number; name: string }[]> {
	const result = await fetch_all_document_templates()
	return Result.isOk(result) ? result.value.items : []
}

/** Changes listed in the "Recent changes" card. */
const RECENT_CHANGES = 5

// Module-level loaders: their identity keys the query cache.
const fetch_tenant_sites = (tenant: number): ReturnType<typeof fetch_sites> =>
	fetch_sites({ tenant })
const fetch_tenant_drawings = (tenant: number): ReturnType<typeof fetch_drawings> =>
	fetch_drawings({ tenant })
const fetch_recent_changes = (tenant: number): ReturnType<typeof fetch_changelog> =>
	fetch_changelog({ tenant, limit: RECENT_CHANGES })

/**
 * /tenants/:id — tenant dashboard: a strip of rack/PC/server/network device/
 * other device (each with its VMs)/employee/site group counts linking their
 * lists; the details (sites with their floor plans), contact info and contact
 * persons as a flat sheet; open tickets and the M365 card on the left;
 * "Needs attention" (integration findings) and the recent changes on the right.
 */
export function TenantDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [tenant] = createRecord(id, fetch_tenant, setError)
	const loadedId = createMemo((): number | undefined => tenant()?.id)
	const routePath = useRoutePath()
	// Viewing a tenant makes it the context, also when the page is remounted.
	createEffect(() => {
		const tenantId = loadedId()
		if (tenantId !== undefined && path() === routePath) {
			setTenantContext({ kind: 'tenant', id: tenantId })
		}
	})
	const groupId = (): number | null | undefined => tenant()?.tenant_group_id
	// A group that fails to load just shows as its id.
	const [group] = createRecord(groupId, fetch_tenant_group)
	const [sites] = createRowsFor(id, fetch_tenant_sites, setError)
	const [floorplans] = createRowsFor(id, fetch_tenant_drawings, setError)
	const [changes] = createRecord(
		() => (can('changelog.view') ? id() : null),
		fetch_recent_changes,
		setError,
	)
	const integrations = useTenantIntegrations(id)
	const [printing, setPrinting] = createSignal<Printing | null>(null)
	const [templates] = createResource(fetchPrintTemplates)

	const handleDelete = useDetailDelete({
		noun: 'noun.tenant',
		name: () => tenant()?.name,
		id: props.id,
		remove: delete_tenant,
		setError,
		listRoute: '/tenants',
	})

	/** The tenant's active devices and VMs of a role group. */
	const devicesHref = (roleGroup: DeviceRoleGroup, roles: number[]): string =>
		deviceGroupHref(`tenant=${props.id}`, roleGroup, roles)
	const stats = (): DetailStat[] => {
		const counts = tenant()?.counts
		if (!counts) {
			return []
		}
		const result: DetailStat[] = [
			{
				key: 'racks',
				count: counts.racks,
				noun: 'entity.rack',
				icon: IconStack3,
				href: `/racks?tenant=${props.id}`,
			},
			{
				key: 'pcs',
				count: counts.pcs,
				noun: 'tenant.pcs',
				icon: IconDeviceDesktop,
				href: devicesHref('pc', counts.device_roles.pc),
			},
			{
				key: 'servers',
				count: counts.servers,
				noun: 'tenant.serversVms',
				icon: IconServer,
				href: devicesHref('server', counts.device_roles.server),
			},
			{
				key: 'network-devices',
				count: counts.network_devices,
				noun: 'tenant.networkComponents',
				icon: IconNetwork,
				href: devicesHref('network', counts.device_roles.network),
			},
			{
				key: 'other-devices',
				count: counts.other_devices,
				noun: 'tenant.otherDevices',
				icon: IconDevices,
				href: devicesHref('other', counts.device_roles.other),
			},
			{
				key: 'employees',
				count: counts.employees,
				noun: 'entity.employee',
				icon: IconUsers,
				href: `/employees?tenant=${props.id}&active=true`,
			},
		]
		if (counts.site_groups > 0) {
			result.push({
				key: 'site-groups',
				count: counts.site_groups,
				noun: 'entity.siteGroup',
				icon: IconFolder,
				href: `/site-groups?tenant=${props.id}`,
			})
		}
		return result
	}

	return (
		<div class="tenant-detail">
			<DetailShell
				name={tenant()?.name}
				record={tenant}
				loadingText={t('tenant.loadingOne')}
				emptyText={t('tenant.notFound')}
			>
				<DetailHeader
					name={tenant()?.name}
					editHref={`/tenants/${props.id}/edit`}
					onDelete={handleDelete}
					dropdowns={[
						{
							key: 'export',
							label: t('print.action'),
							icon: IconPrinter,
							actions: [
								...PRINT_KINDS.map((kind: PrintKind) => ({
									label: t(PRINT_NAMES[kind]),
									icon: IconPrinter,
									onSelect: () => setPrinting({ kind }),
								})),
								...(templates() ?? []).map((template) => ({
									label: template.name,
									icon: IconPrinter,
									onSelect: () => setPrinting({ template }),
								})),
							],
						},
					]}
				/>
				<Show when={printing()} keyed>
					{(doc: Printing) =>
						'kind' in doc ? (
							<PrintDialog
								kind={doc.kind}
								id={props.id}
								name={`${t(PRINT_NAMES[doc.kind])} – ${tenant()?.name ?? ''}`}
								on_close={() => setPrinting(null)}
							/>
						) : (
							<PrintDialog
								kind="template_doc"
								id={props.id}
								query={{ template: String(doc.template.id) }}
								name={`${doc.template.name} – ${tenant()?.name ?? ''}`}
								on_close={() => setPrinting(null)}
							/>
						)
					}
				</Show>
				<Subheading
					tenantId={props.id}
					tenant={tenant()}
					integrations={integrations() ?? []}
				/>
				<DetailStats label={t('tenant.related')} stats={stats()} />

				<TenantSpecSheet
					tenant={tenant()}
					group={group}
					sites={
						<SiteList
							tenantId={props.id}
							sites={sites() ?? []}
							loading={sites.loading}
							floorplans={floorplans() ?? []}
						/>
					}
				/>

				<div class="tenant-dashboard">
					<div>
						<TenantTickets tenantId={props.id} />
						<M365TenantCard tenantId={props.id} />
					</div>

					<div>
						<NeedsAttention tenantId={props.id} integrations={integrations() ?? []} />
						<Show when={can('changelog.view')}>
							<RecentChanges
								tenantId={props.id}
								changes={changes()?.items ?? []}
								loading={changes.loading}
							/>
						</Show>
					</div>
				</div>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}

/**
 * Pages of the tenant in the integrations' web UIs. The ticket system is left
 * out: `TenantCompanyLink` shows it, also to users without integration access;
 * so are site links (UniFi consoles), which the site page shows.
 */
function externalTenantPages(integrations: TenantIntegration[]): ExternalPage[] {
	return integrations.flatMap((entry: TenantIntegration) =>
		entry.integration.provider === TICKET_PROVIDER
			? []
			: (entry.status?.links ?? []).flatMap((link) =>
					link.url === null || link.site !== null
						? []
						: [{ provider: entry.integration.provider, url: link.url }],
				),
	)
}

/**
 * Customer number, links to the tenant in external systems and managed
 * bundles, separated by dots (CSS skips empty parts: the
 * company link renders nothing when the tenant is not linked).
 */
function Subheading(props: {
	tenantId: number
	tenant: TenantPage | null | undefined
	integrations: TenantIntegration[]
}): JSX.Element {
	const hasBundles = (): boolean => (props.tenant?.bundles?.length ?? 0) > 0
	return (
		<div class="detail-subheading">
			<Show when={props.tenant?.customer_number}>
				<span class="page-subtitle">#{props.tenant?.customer_number}</span>
			</Show>
			<Show when={canSeeExternalLinks()}>
				<span>
					<TenantCompanyLink tenantId={props.tenantId} />
				</span>
			</Show>
			<For each={canSeeExternalLinks() ? externalTenantPages(props.integrations) : []}>
				{(page: ExternalPage): JSX.Element => (
					<span>
						<ExternalSystemLink
							href={page.url}
							label={providerLabel(page.provider)}
							iconUrl={providerIcon(page.provider)}
						/>
					</span>
				)}
			</For>
			<Show when={hasBundles()}>
				<span class="tenant-bundles">
					<For each={groupByLevel(props.tenant?.bundles ?? [])}>
						{(group: LevelGroup): JSX.Element => <BundleLevelPill group={group} />}
					</For>
				</span>
			</Show>
		</div>
	)
}

/** Bundle names shown in a service level pill before "+N" takes over. */
const VISIBLE_BUNDLES = 3

/** The contracted bundles of one service level. */
interface LevelGroup {
	level: string
	bundles: string[]
}

/** Bundles grouped by service level, in the order the levels first appear. */
function groupByLevel(bundles: readonly TenantBundleJson[]): LevelGroup[] {
	const groups = new Map<number, LevelGroup>()
	for (const bundle of bundles) {
		const group = groups.get(bundle.service_level_id)
		if (group) {
			group.bundles.push(bundle.managed_bundle_name)
		} else {
			groups.set(bundle.service_level_id, {
				level: bundle.service_level_name,
				bundles: [bundle.managed_bundle_name],
			})
		}
	}
	return [...groups.values()]
}

/**
 * One pill per service level: the level, then its first bundles and "+N";
 * hovering or focusing a truncated pill lists all of its bundles.
 */
function BundleLevelPill(props: { group: LevelGroup }): JSX.Element {
	const shown = (): string[] => props.group.bundles.slice(0, VISIBLE_BUNDLES)
	const hidden = (): number => props.group.bundles.length - shown().length
	return (
		<span class="tenant-level" tabindex={hidden() > 0 ? 0 : undefined}>
			<span class="tenant-level-name">{props.group.level}</span>
			<span class="tenant-level-bundles">
				{shown().join(', ')}
				<Show when={hidden() > 0}>
					{' '}
					<span class="text-muted">{t('tenant.moreBundles', { count: hidden() })}</span>
				</Show>
			</span>
			<Show when={hidden() > 0}>
				<ul class="tenant-level-popover" role="tooltip">
					<For each={props.group.bundles}>
						{(name: string): JSX.Element => <li>{name}</li>}
					</For>
				</ul>
			</Show>
		</span>
	)
}

/**
 * Details (tenant group, sites), contact info (website, mail, phone) and
 * contact persons as flat groups split by bars, the comments below.
 */
function TenantSpecSheet(props: {
	tenant: TenantPage | null | undefined
	group: QueryResource<TenantGroupRow | null>
	/** The {@link SiteList}. */
	sites: JSX.Element
}): JSX.Element {
	const groupId = (): number | null | undefined => props.tenant?.tenant_group_id
	return (
		<section class="spec-sheet" aria-label={t('common.details')}>
			<section>
				<h4>{t('common.details')}</h4>
				<dl>
					<Show when={groupId() !== null && groupId() !== undefined}>
						<dt>{tp('entity.tenantGroup', 1)}</dt>
						<dd>
							<RecordLink id={groupId()} record={props.group} base="/tenant-groups" />
						</dd>
					</Show>
					<Show when={props.tenant?.logo_attachment_id}>
						{(logo: () => number) => (
							<>
								<dt>{t('tenant.logo')}</dt>
								<dd>
									<img
										class="tenant-logo"
										src={logo_file_url(logo())}
										alt={t('tenant.logo')}
									/>
								</dd>
							</>
						)}
					</Show>
					<dt>{tp('entity.site', 2)}</dt>
					<dd>{props.sites}</dd>
				</dl>
			</section>
			<section>
				<h4>{t('tenant.contact')}</h4>
				<dl>
					<dt class="spec-icon" title={t('common.website')}>
						<IconWorld size={16} aria-hidden="true" />
						<span class="visually-hidden">{t('common.website')}</span>
					</dt>
					<dd>
						<Show when={props.tenant?.website} fallback="—">
							{(website: () => string): JSX.Element => (
								<a
									href={websiteUrl(website())}
									target="_blank"
									rel="noopener noreferrer"
								>
									{website()}
								</a>
							)}
						</Show>
					</dd>
					<dt class="spec-icon" title={t('employee.emails')}>
						<IconMail size={16} aria-hidden="true" />
						<span class="visually-hidden">{t('employee.emails')}</span>
					</dt>
					<dd>
						<EmailList emails={props.tenant?.emails ?? []} />
					</dd>
					<dt class="spec-icon" title={t('employee.phones')}>
						<IconPhone size={16} aria-hidden="true" />
						<span class="visually-hidden">{t('employee.phones')}</span>
					</dt>
					<dd>
						<PhoneList phones={props.tenant?.phones ?? []} />
					</dd>
				</dl>
			</section>
			<section>
				<h4>{t('tenant.contacts')}</h4>
				<ContactPersonList
					contacts={props.tenant?.contacts ?? []}
					mainNumber={primaryPhone(props.tenant?.phones ?? [], 'phone')}
				/>
			</section>
			<SpecSheetComments text={props.tenant?.comments} />
		</section>
	)
}

interface AttentionItem {
	entry: TenantIntegration
	kind: FindingKind
	count: number
}

/** Integration findings of the tenant, one row per finding kind. */
function NeedsAttention(props: {
	tenantId: number
	integrations: TenantIntegration[]
}): JSX.Element {
	const items = (): AttentionItem[] =>
		props.integrations.flatMap((entry: TenantIntegration) =>
			(Object.entries(entry.status?.finding_counts ?? {}) as [FindingKind, number][])
				.filter(([, count]) => count > 0)
				.map(([kind, count]) => ({ entry, kind, count })),
		)
	return (
		<Show when={items().length > 0}>
			<section class="card" aria-labelledby="tenant-attention">
				<div class="card-header">
					<h3 id="tenant-attention">
						{t('tenant.needsAttention')} <span class="badge">{items().length}</span>
					</h3>
					<Show when={props.integrations.length === 1 && props.integrations[0]}>
						{(entry: () => TenantIntegration) => (
							<a href={tenantReportHref(entry().integration, props.tenantId)}>
								{t('integration.openReport')}
							</a>
						)}
					</Show>
				</div>
				<ul class="tenant-rows">
					<For each={items()}>
						{(item: AttentionItem): JSX.Element => (
							<AttentionRow tenantId={props.tenantId} item={item} />
						)}
					</For>
				</ul>
			</section>
		</Show>
	)
}

function AttentionRow(props: { tenantId: number; item: AttentionItem }): JSX.Element {
	return (
		<li>
			<Pill class="tenant-tag">{providerLabel(props.item.entry.integration.provider)}</Pill>
			<span class="tenant-row-text">
				{t('tenant.findingCount', {
					kind: findingKindLabel(props.item.kind, props.item.entry.integration.provider),
					count: props.item.count,
				})}
			</span>
			<a
				href={tenantReportHref(
					props.item.entry.integration,
					props.tenantId,
					props.item.kind,
				)}
			>
				{t('tenant.review')}
			</a>
		</li>
	)
}

/**
 * The tenant's sites, one line each with its rack/device counts and floor
 * plan; most tenants have a single site.
 */
function SiteList(props: {
	tenantId: number
	sites: SiteListItem[]
	loading: boolean
	floorplans: FloorplanDrawingListJson[]
}): JSX.Element {
	return (
		<Show when={!props.loading} fallback="…">
			<Show when={props.sites.length > 0} fallback="—">
				<ul class="tenant-sites">
					<For each={props.sites}>
						{(site: SiteListItem): JSX.Element => (
							<SiteLine
								tenantId={props.tenantId}
								site={site}
								floorplans={props.floorplans}
							/>
						)}
					</For>
				</ul>
			</Show>
		</Show>
	)
}

const PLAN_TYPE_RANK: Partial<Record<LocationType, number>> = { building: 0, floor: 1 }

/**
 * Entry plan of a site without its own: a building's, else the floor nearest
 * the ground floor (its plan switches floors), else any; ties by name.
 */
function firstLocationPlan(
	plans: FloorplanDrawingListJson[],
): FloorplanDrawingListJson | undefined {
	const rank = (p: FloorplanDrawingListJson): number =>
		PLAN_TYPE_RANK[p.location_type ?? 'other'] ?? 2
	// Ground floor first, then up before down: 0, 1, -1, 2, -2, …
	const storey = (p: FloorplanDrawingListJson): number =>
		p.level === null ? Infinity : Math.abs(p.level) * 2 - (p.level > 0 ? 1 : 0)
	return plans.toSorted(
		(a: FloorplanDrawingListJson, b: FloorplanDrawingListJson) =>
			rank(a) - rank(b) ||
			storey(a) - storey(b) ||
			a.owner_name.localeCompare(b.owner_name, undefined, { numeric: true }),
	)[0]
}

function SiteLine(props: {
	tenantId: number
	site: SiteListItem
	floorplans: FloorplanDrawingListJson[]
}): JSX.Element {
	const sitePlan = (): FloorplanDrawingListJson | undefined =>
		props.floorplans.find((p: FloorplanDrawingListJson) => p.site_id === props.site.id) ??
		firstLocationPlan(
			props.floorplans.filter(
				(p: FloorplanDrawingListJson) =>
					p.location_id !== null && p.owner_site_id === props.site.id,
			),
		)
	return (
		<li>
			<a class="tenant-site-name" href={`/sites/${props.site.id}`}>
				{props.site.name}
			</a>
			<span class="text-muted">
				<a class="tenant-site-count" href={`/racks?site=${props.site.id}`}>
					{tp('tenant.siteRacks', props.site.rack_count)}
				</a>
				{' · '}
				<a
					class="tenant-site-count"
					href={`/devices?tenant=${props.tenantId}&site=${props.site.id}&kind=device`}
				>
					{tp('tenant.siteDevices', props.site.device_count)}
				</a>
				<Show when={sitePlan()}>
					{(plan: () => FloorplanDrawingListJson) => (
						<>
							{' '}
							<PlanButton plan={plan()} />
						</>
					)}
				</Show>
			</span>
		</li>
	)
}

/** Latest changelog entries of the tenant's objects. */
function RecentChanges(props: {
	tenantId: number
	changes: ObjectChangeJson[]
	loading: boolean
}): JSX.Element {
	return (
		<section class="card" aria-labelledby="tenant-changes">
			<div class="card-header">
				<h3 id="tenant-changes">{t('tenant.recentChanges')}</h3>
				<a href={`/changelog?tenant=${props.tenantId}`}>
					{t('common.viewIn', { target: t('entity.changelog') })}
				</a>
			</div>
			<Show
				when={!props.loading}
				fallback={<Loading message={t('list.loading', { noun: tp('noun.change', 2) })} />}
			>
				<Show
					when={props.changes.length > 0}
					fallback={<Empty message={t('changelog.empty')} />}
				>
					<ul class="tenant-rows tenant-changes">
						<For each={props.changes}>
							{(change: ObjectChangeJson): JSX.Element => (
								<ChangeRow change={change} />
							)}
						</For>
					</ul>
				</Show>
			</Show>
		</section>
	)
}

function ChangeRow(props: { change: ObjectChangeJson }): JSX.Element {
	return (
		<li>
			<span class="text-muted">{formatRelative(props.change.created_at)}</span>
			<span class="tenant-row-text">
				<strong>{changeUser(props.change)}</strong>{' '}
				<ChangeActionBadge action={props.change.action} />{' '}
				<ChangedObjectLink change={props.change} />
			</span>
		</li>
	)
}
