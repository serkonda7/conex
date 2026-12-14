/**
 * The monthly report of one tenant, built from live data for the chosen
 * month. A section is left out when its data source is not set up or the
 * requester may not read it; an external system that fails leaves a notice.
 */
import { Result } from 'better-result'
import type {
	Block,
	ChartBlock,
	DocumentMessageKey,
	DocumentModel,
	DocumentText,
	KpiBlock,
	MspReportOptions,
	TableBlock,
} from 'shared/src/documents'
import { priorityLabel } from 'shared/src/priority'
import { CHANGE_ACTIONS, type ExternalTicketJson, INTEGRATION_PROVIDERS } from 'shared/src/schemas'
import { cutoffAt, shiftPeriod } from '../../billing/period'
import { getBillingReport } from '../../billing/store'
import { listTenantChangeTimes } from '../../db/changelog'
import { NotFoundError } from '../../db/errors'
import { inScope } from '../../db/list'
import { getTenant, type TenantDetail } from '../../db/tenancy'
import { tenantLinks } from '../../integrations/links'
import { failedSyncRuns, getIntegrationRow } from '../../integrations/store'
import { type TenantBackup, tenantBackups } from '../../integrations/terra'
import { listTicketHistory } from '../../integrations/tickets'
import type { ExternalTicketRecord } from '../../integrations/types'
import type { BuildContext } from '../registry'
import { NONE } from './rack_sheet'
import { authorName } from './site_doc'

const TICKET_PROVIDER = 'tanss'
const MAX_CLOSED_TICKETS = 200
/** The changelog keeps a year (`db/changelog`). */
const CHANGE_RETENTION_S = 365 * 24 * 60 * 60
/** Terra's status of a backup run without problems. */
const BACKUP_OK = 'completed'
const TIME_ZONE = 'Europe/Berlin'

type Ticket = ExternalTicketRecord & ExternalTicketJson

/** What a section adds: its blocks, and its tiles to the summary. */
interface Part {
	heading: DocumentMessageKey
	blocks: Block[]
	tiles: KpiBlock['tiles']
}

interface Report {
	tenant: TenantDetail
	options: MspReportOptions
	now: number
	/** The month, Unix seconds from and before. */
	from: number
	to: number
	previousFrom: number
}

const key = (name: DocumentMessageKey, params?: Record<string, string | number>): DocumentText =>
	params ? { key: name, params } : { key: name }

const notice = (name: DocumentMessageKey, tone: 'info' | 'warning' = 'info'): Block => ({
	type: 'notice',
	tone,
	text: key(name),
})

const locale = (options: MspReportOptions): string => (options.lang === 'de' ? 'de-DE' : 'en-GB')

function formatDate(report: Report, seconds: number | null): string {
	return seconds === null
		? NONE
		: new Intl.DateTimeFormat(locale(report.options), {
				dateStyle: 'medium',
				timeZone: TIME_ZONE,
			}).format(seconds * 1000)
}

function table(
	columns: (DocumentMessageKey | { label: DocumentMessageKey; align: 'right' })[],
	rows: DocumentText[][],
	empty?: DocumentMessageKey,
): TableBlock {
	return {
		type: 'table',
		columns: columns.map((column) =>
			typeof column === 'string'
				? { label: key(column) }
				: { label: key(column.label), align: column.align },
		),
		rows,
		...(empty ? { empty: key(empty) } : {}),
	}
}

const right = (label: DocumentMessageKey): { label: DocumentMessageKey; align: 'right' } => ({
	label,
	align: 'right',
})

function subsection(heading: DocumentText, blocks: Block[]): Block {
	return { type: 'section', heading, level: 2, blocks }
}

function delta(value: number, previous: number): DocumentText {
	const diff = value - previous
	return key('document.vsPrevious', { delta: diff > 0 ? `+${diff}` : String(diff) })
}

/** Ranges of days of the month the charts count in. */
function dayBuckets(report: Report): string[] {
	// The last day of the month, from the noon before its end.
	const last = dayOfMonth(report.to - 12 * 3600)
	return [1, 8, 15, 22, 29]
		.filter((first) => first <= last)
		.map((first) => `${first}.–${Math.min(first === 29 ? last : first + 6, last)}.`)
}

function dayOfMonth(seconds: number): number {
	return Number(
		new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: TIME_ZONE }).format(
			seconds * 1000,
		),
	)
}

/** Entries per day range. */
function perBucket(report: Report, times: number[]): number[] {
	const counts = dayBuckets(report).map(() => 0)
	for (const time of times) {
		const bucket = Math.min(Math.floor((dayOfMonth(time) - 1) / 7), counts.length - 1)
		counts[bucket] = (counts[bucket] ?? 0) + 1
	}
	return counts
}

/** Number of entries per name, most first. */
function countBy(names: (string | null)[]): [string, number][] {
	const counts = new Map<string, number>()
	for (const name of names) {
		const label = name ?? NONE
		counts.set(label, (counts.get(label) ?? 0) + 1)
	}
	return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

const within = (time: number | null, from: number, to: number): boolean =>
	time !== null && time >= from && time < to

function ticketBreakdown(label: DocumentMessageKey, names: (string | null)[]): Block {
	return table(
		[label, right('document.count')],
		countBy(names).map(([name, total]) => [name, String(total)]),
	)
}

/** `null` without an enabled ticket system or the permission to read tickets. */
async function ticketsPart(report: Report, context: BuildContext): Promise<Part | null> {
	if (!context.tickets) {
		return null
	}
	const integration = await getIntegrationRow(TICKET_PROVIDER)
	if (Result.isError(integration) || !integration.value.enabled) {
		return null
	}
	const part: Part = { heading: 'document.tickets', blocks: [], tiles: [] }
	const history = await listTicketHistory(TICKET_PROVIDER, report.tenant.id)
	if (Result.isError(history)) {
		console.error('Monthly report: tickets not loaded:', history.error.message)
		part.blocks.push(notice('document.ticketsFailed', 'warning'))
		return part
	}
	if (!history.value.linked) {
		part.blocks.push(notice('document.ticketsNotLinked'))
		return part
	}
	const { from, to, previousFrom } = report
	const all: Ticket[] = history.value.tickets
	const created = (start: number, end: number): Ticket[] =>
		all.filter((ticket) => within(ticket.created_at, start, end))
	const closed = (start: number, end: number): Ticket[] =>
		all.filter((ticket) => within(ticket.closed_at, start, end))
	const isNew = created(from, to)
	const done = closed(from, to).sort((a, b) => (b.closed_at ?? 0) - (a.closed_at ?? 0))
	const active = all.filter(
		(ticket) =>
			within(ticket.created_at, from, to) ||
			within(ticket.closed_at, from, to) ||
			within(ticket.modified_at, from, to),
	)
	part.tiles.push(
		{
			label: key('document.ticketsNew'),
			value: String(isNew.length),
			delta: delta(isNew.length, created(previousFrom, from).length),
		},
		{
			label: key('document.ticketsClosed'),
			value: String(done.length),
			delta: delta(done.length, closed(previousFrom, from).length),
		},
		{
			label: key('document.ticketsOpen'),
			value: String(all.filter((ticket) => ticket.closed_at === null).length),
		},
	)
	if (active.length === 0) {
		part.blocks.push(notice('document.noTickets'))
		return part
	}
	part.blocks.push(
		{
			type: 'chart',
			title: key('document.ticketsPerWeek'),
			categories: dayBuckets(report),
			series: [
				{
					label: key('document.ticketsNew'),
					kind: 'bar',
					values: perBucket(
						report,
						isNew.map((ticket) => ticket.created_at ?? from),
					),
				},
				{
					label: key('document.ticketsClosed'),
					kind: 'bar',
					values: perBucket(
						report,
						done.map((ticket) => ticket.closed_at ?? from),
					),
				},
			],
		},
		{
			type: 'columns',
			columns: [
				[
					ticketBreakdown(
						'document.ticketsByStatus',
						active.map((ticket) => ticket.status),
					),
				],
				[
					ticketBreakdown(
						'document.ticketsByType',
						active.map((ticket) => ticket.type),
					),
				],
				[
					ticketBreakdown(
						'document.ticketsByPriority',
						active.map((ticket) =>
							ticket.priority ? priorityLabel(ticket.priority) : null,
						),
					),
				],
			],
			widths: [1, 1, 1],
		},
		{ type: 'notice', tone: 'info', text: ticketsBasis(report) },
		subsection(key('document.ticketsClosed'), [
			table(
				[
					'document.ticket',
					'document.ticketTitle',
					'document.ticketsByPriority',
					'document.closedOn',
				],
				done
					.slice(0, MAX_CLOSED_TICKETS)
					.map((ticket) => [
						String(ticket.id),
						ticket.title,
						ticket.priority ? priorityLabel(ticket.priority) : NONE,
						formatDate(report, ticket.closed_at),
					]),
				'document.noClosedTickets',
			),
			...(done.length > MAX_CLOSED_TICKETS
				? [
						{
							type: 'notice' as const,
							tone: 'info' as const,
							text: key('document.ticketsTruncated', { count: MAX_CLOSED_TICKETS }),
						},
					]
				: []),
		]),
	)
	return part
}

const ticketsBasis = (report: Report): DocumentText =>
	key('document.ticketsBasis', { date: formatDate(report, report.now) })

type Job = NonNullable<TenantBackup['report']>['jobs'][number]

const jobOk = (job: Job): boolean => job.status.trim().toLowerCase() === BACKUP_OK

/** `null` without any backed up system. */
async function backupPart(report: Report): Promise<Result<Part | null, Error>> {
	const backups = await tenantBackups(report.tenant.id)
	if (Result.isError(backups)) {
		return backups
	}
	if (backups.value.length === 0) {
		return Result.ok(null)
	}
	const jobs = backups.value.flatMap((system) => system.report?.jobs ?? [])
	const ok = jobs.filter(jobOk).length
	const imported = backups.value
		.map(
			(system) => system.report && (system.report.file_modified ?? system.report.uploaded_at),
		)
		.filter((time): time is number => typeof time === 'number')
	const latest = imported.length > 0 ? Math.max(...imported) : null
	const part: Part = { heading: 'document.backup', blocks: [], tiles: [] }
	if (jobs.length > 0) {
		part.tiles.push({
			label: key('document.backupJobsOk'),
			value: String(Math.floor((ok / jobs.length) * 100)),
			unit: '%',
			delta: `${ok} / ${jobs.length}`,
			tone: ok === jobs.length ? 'good' : 'warning',
		})
	}
	if (latest !== null) {
		if (latest < report.from) {
			part.blocks.push(notice('document.backupOutdated', 'warning'))
		}
		part.blocks.push({
			type: 'notice',
			tone: 'info',
			text: key('document.backupState', { date: formatDate(report, latest) }),
		})
	}
	part.blocks.push(
		table(
			[
				'document.backupSystem',
				'document.backupJob',
				'document.backupStatus',
				'document.lastBackup',
				right('document.backupSize'),
			],
			backups.value.flatMap((system): DocumentText[][] =>
				system.report
					? system.report.jobs.map((job) => [
							system.name,
							`${job.name} (${job.type})`,
							job.status || NONE,
							job.completed || NONE,
							job.size || NONE,
						])
					: [[system.name, NONE, key('document.noBackupReport'), NONE, NONE]],
			),
			'document.noBackups',
		),
	)
	return Result.ok(part)
}

/** The tenant's lines of the billing period named like the month. */
async function billingPart(report: Report, context: BuildContext): Promise<Part | null> {
	if (!context.billing) {
		return null
	}
	const part: Part = { heading: 'document.billing', blocks: [], tiles: [] }
	const billing = await getBillingReport(report.options.period)
	if (Result.isError(billing)) {
		if (!(billing.error instanceof NotFoundError)) {
			console.error('Monthly report: billing not loaded:', billing.error.message)
		}
		part.blocks.push(notice('document.noBilling'))
		return part
	}
	const lines = billing.value.counts.filter((line) => line.tenant_id === report.tenant.id)
	if (lines.length === 0) {
		part.blocks.push(notice('document.noBilling'))
		return part
	}
	part.tiles.push({
		label: key('document.billingLots'),
		value: String(lines.reduce((sum, line) => sum + line.lots, 0)),
	})
	if (billing.value.snapshot?.state !== 'final') {
		part.blocks.push(notice('document.billingPreliminary', 'warning'))
	}
	part.blocks.push(
		table(
			[
				'document.managedBundle',
				'document.billingLine',
				right('document.count'),
				right('document.lots'),
				right('document.previousLots'),
			],
			lines.map((line) => [
				line.bundle_name,
				{ billing_line: line.metric, name: line.line_name },
				String(line.quantity),
				String(line.lots),
				line.previous_lots === null ? NONE : String(line.previous_lots),
			]),
		),
		{
			type: 'notice',
			tone: 'info',
			// The cutoff is the midnight after the counted day.
			text: key('document.billingAsOf', {
				date: formatDate(report, billing.value.cutoff_at - 1),
			}),
		},
	)
	return part
}

/** Changes to the tenant's documentation; `null` without `changelog.view`. */
async function changesPart(report: Report, context: BuildContext): Promise<Part | null> {
	if (!context.changes) {
		return null
	}
	const rows = await listTenantChangeTimes(report.tenant.id, report.previousFrom, report.to)
	const changes = rows.filter((row) => row.created_at >= report.from)
	const part: Part = { heading: 'document.inventoryChanges', blocks: [], tiles: [] }
	part.tiles.push({
		label: key('document.changesTotal'),
		value: String(changes.length),
		// A partly pruned previous month would give a false delta.
		...(report.previousFrom < report.now - CHANGE_RETENTION_S
			? {}
			: { delta: delta(changes.length, rows.length - changes.length) }),
	})
	if (report.from < report.now - CHANGE_RETENTION_S) {
		part.blocks.push(notice('document.changesRetention', 'warning'))
	}
	if (changes.length === 0) {
		part.blocks.push(notice('document.noChanges'))
		return part
	}
	const series: ChartBlock['series'] = CHANGE_ACTIONS.map((action) => ({
		label: { label: 'change_action', value: action },
		kind: 'bar',
		values: perBucket(
			report,
			changes.filter((row) => row.action === action).map((row) => row.created_at),
		),
	}))
	const types = [...Map.groupBy(changes, (row) => row.object_type)].sort(
		(a, b) => b[1].length - a[1].length,
	)
	part.blocks.push(
		{
			type: 'chart',
			title: key('document.changesPerWeek'),
			categories: dayBuckets(report),
			series,
		},
		{
			type: 'table',
			columns: [
				{ label: key('common.type') },
				...CHANGE_ACTIONS.map((action) => ({
					label: { label: 'change_action' as const, value: action },
					align: 'right' as const,
				})),
			],
			rows: types.map(([type, ofType]) => [
				{ label: 'change_object', value: type },
				...CHANGE_ACTIONS.map((action) =>
					String(ofType.filter((row) => row.action === action).length),
				),
			]),
		},
	)
	return part
}

/**
 * Failed syncs of this tenant with their message. Runs over all tenants are
 * only counted: their messages may name other customers. `null` without
 * `integrations.write` or a linked integration.
 */
async function syncPart(report: Report, context: BuildContext): Promise<Part | null> {
	if (!context.integrations) {
		return null
	}
	const linked = new Set<string>()
	for (const provider of INTEGRATION_PROVIDERS) {
		if ((await tenantLinks(provider, report.tenant.id)).length > 0) {
			linked.add(provider)
		}
	}
	const runs = await failedSyncRuns(report.tenant.id, report.from, report.to)
	const own = runs.filter((run) => run.tenant_id === report.tenant.id)
	const general = countBy(
		runs
			.filter((run) => run.tenant_id === null && linked.has(run.provider))
			.map((run) => run.provider),
	)
	if (linked.size === 0 && own.length === 0) {
		return null
	}
	const provider = (value: string): DocumentText => ({ label: 'integration_provider', value })
	return {
		heading: 'document.syncErrors',
		tiles: [],
		blocks: [
			table(
				['document.date', 'document.syncSystem', 'document.syncMessage'],
				[
					...own.map((run) => [
						formatDate(report, run.started_at),
						provider(run.provider),
						run.error ?? NONE,
					]),
					...general.map(([name, total]) => [
						NONE,
						provider(name),
						key('document.syncGeneral', { count: total }),
					]),
				],
				'document.noSyncErrors',
			),
		],
	}
}

export async function buildMspReport(
	id: number,
	options: MspReportOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const tenant = await getTenant(id)
	if (Result.isError(tenant)) {
		return tenant
	}
	if (!inScope(id, context.scope)) {
		return Result.err(new Error('Tenant is outside your tenant scope'))
	}
	// Calendar months, without the billing cutoff.
	const now = new Date()
	const report: Report = {
		tenant: tenant.value,
		options,
		now: Math.floor(now.getTime() / 1000),
		from: cutoffAt(shiftPeriod(options.period, -1), null),
		to: cutoffAt(options.period, null),
		previousFrom: cutoffAt(shiftPeriod(options.period, -2), null),
	}
	const month = new Intl.DateTimeFormat(locale(options), {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(`${options.period}-01T00:00:00Z`))
	const [tickets, backup, billing, changes, sync, author] = await Promise.all([
		ticketsPart(report, context),
		backupPart(report),
		billingPart(report, context),
		changesPart(report, context),
		syncPart(report, context),
		authorName(context.user),
	])
	if (Result.isError(backup)) {
		return backup
	}
	const parts = [tickets, backup.value, billing, changes, sync].filter(
		(part): part is Part => part !== null,
	)
	const tiles = parts.flatMap((part) => part.tiles)
	const summary: Block[] = [
		...(report.to > report.now
			? [
					{
						type: 'notice' as const,
						tone: 'warning' as const,
						text: key('document.periodRunning', {
							date: formatDate(report, report.now),
						}),
					},
				]
			: []),
		tiles.length > 0 ? { type: 'kpi', tiles } : notice('document.noData'),
	]
	const sections = [{ heading: 'document.summary' as const, blocks: summary }, ...parts]
	const blocks: Block[] = [
		{
			type: 'cover',
			title: key('document.mspReport'),
			subject: tenant.value.name,
			items: [
				{ label: key('document.customer'), value: tenant.value.name },
				{
					label: key('document.customerNumber'),
					value: tenant.value.customer_number?.trim() || NONE,
				},
				{ label: key('document.reportPeriod'), value: month },
				{ label: key('document.date'), value: formatDate(report, report.now) },
				{ label: key('document.author'), value: author },
			],
		},
		{ type: 'toc', heading: key('document.contents') },
		...sections.map(
			(section, index): Block => ({
				type: 'section',
				heading: key(section.heading),
				level: 1,
				toc: true,
				// The sections are short: only the first starts a page.
				break_before: index === 0,
				blocks: section.blocks,
			}),
		),
	]
	return Result.ok({
		kind: 'msp_report',
		title: key('document.mspReport'),
		subject: `${tenant.value.name} – ${month}`,
		generated_at: now.getTime(),
		language: options.lang,
		orientation: 'portrait',
		header: { tenant_name: tenant.value.name, site_name: null, tenant_id: tenant.value.id },
		blocks,
	})
}
