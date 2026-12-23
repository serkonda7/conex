/**
 * The data blocks a template section can show (`DOCUMENT_DATA_BLOCKS`): each
 * builds its blocks from the tenant's live data and reports what is missing
 * for the readiness check. The data is loaded once per document, and only
 * what the template's blocks need.
 */
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_LOCALE,
	type DocumentDataBlock,
	type DocumentIssue,
	type DocumentMessageKey,
	type DocumentTemplateNeeds,
	type DocumentTemplateSection,
	type DocumentText,
	isObjectBlock,
	isReportBlock,
	isSiteBlock,
	type ReportDataBlock,
	type TableBlock,
	type TemplateDocOptions,
	templateNeeds,
} from 'shared/src/documents'
import { extensionDisplay } from 'shared/src/phone'
import { type BackupReport, primaryPhone, type ServiceWindow, WEEKDAYS } from 'shared/src/schemas'
import { type TenantContactPersonJson, tenantContactPersonsOf } from '../db/contacts'
import { type DeviceListItem, listDevices } from '../db/devices'
import { documentTextRevisions } from '../db/document_texts'
import { ValidationError } from '../db/errors'
import { getServiceLevel, listPriorities } from '../db/service_catalog'
import type { TenantDetail } from '../db/tenancy'
import { loadObjectData, type ObjectData, spansColumns } from './object_blocks'
import { NONE } from './rack_blocks'
import type { BuildContext } from './registry'
import { buildReportBlocks } from './report_blocks'
import { buildSiteBlock, loadSiteData, type SiteData } from './site_blocks'

/** Above this a tenant is beyond what a printed document can hold. */
const ALL = 100_000
/** Revision groups (day and user) printed; older ones are summarized. */
const MAX_REVISIONS = 15

/** Restore fields of a system: its `restore` module, empty fields as null. */
interface RestorePlan {
	restore_order: number | null
	rto_minutes: number | null
	rpo_minutes: number | null
	contact: string | null
	notes: string | null
}

/** A device or VM with its restore plan, if it has one. */
interface System {
	item: DeviceListItem
	plan: RestorePlan | null
}

type Planned = System & { plan: RestorePlan }

function planOf(item: DeviceListItem): RestorePlan | null {
	const data = item.modules.restore
	if (!data) {
		return null
	}
	const num = (value: unknown): number | null => (typeof value === 'number' ? value : null)
	const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)
	return {
		restore_order: num(data.restore_order),
		rto_minutes: num(data.rto_minutes),
		rpo_minutes: num(data.rpo_minutes),
		contact: str(data.contact),
		notes: str(data.notes),
	}
}

/** What the data blocks of one document read. */
export interface TenantData {
	tenant: TenantDetail
	templateId: number
	/** Section keys to headings, for the revision history. */
	headings: Map<string, string>
	/** Headings of the printed chapters. */
	chapters: string[]
	context: BuildContext
	options: TemplateDocOptions
	needs: DocumentTemplateNeeds
	author: string
	now: Date
	/** The documented rack, room or patch panel; null without a block about one. */
	object: ObjectData | null
	/** Printed on landscape pages. */
	landscape: boolean
	/** The documented site, that of the object if there is one; null without a block about one. */
	site: SiteData | null
	/** The built report blocks. */
	report: Map<ReportDataBlock, Block[]>
	/** All devices and VMs of the tenant that are not decommissioned, by name. */
	systems: System[]
	/** Systems with a restore plan, in restore order (those without an order last). */
	planned: Planned[]
	/** Active contact persons, by name. */
	contacts: TenantContactPersonJson[]
}

const SYSTEM_BLOCKS: ReadonlySet<DocumentDataBlock> = new Set([
	'restore_plans',
	'restore_order',
	'backup_status',
])
const CONTACT_BLOCKS: ReadonlySet<DocumentDataBlock> = new Set(['contacts', 'escalation_matrix'])

/** Loads what the blocks of `sections` need. */
export async function loadTenantData(
	tenant: TenantDetail,
	template: { id: number; landscape: boolean },
	sections: readonly DocumentTemplateSection[],
	options: TemplateDocOptions,
	{ context, author, now }: Pick<TenantData, 'context' | 'author' | 'now'>,
): Promise<Result<TenantData, Error>> {
	const used = new Set(sections.flatMap((section) => section.blocks))
	const needs = templateNeeds(sections)
	let object: ObjectData | null = null
	let landscape = template.landscape
	if (needs.object !== null) {
		if (options.object === undefined) {
			return Result.err(new ValidationError(`This document needs a ${needs.object}`))
		}
		const beside = landscape && sections.some((section) => spansColumns(section.blocks))
		const loaded = await loadObjectData(needs.object, options.object, tenant.id, {
			used: new Set([...used].filter(isObjectBlock)),
			beside,
			elevations: options.elevations,
			scope: context.scope,
		})
		if (Result.isError(loaded)) {
			return loaded
		}
		object = loaded.value
		// Too long for one page beside the drawings: portrait pages hold more rows.
		landscape &&= !beside || object.beside
	}
	let site: SiteData | null = null
	if ([...used].some(isSiteBlock)) {
		const siteId = object ? object.siteId : options.site
		if (siteId === undefined || siteId === null) {
			return Result.err(new ValidationError('This document needs a site'))
		}
		const loaded = await loadSiteData(siteId, tenant.id, { options, landscape }, context, now)
		if (Result.isError(loaded)) {
			return loaded
		}
		site = loaded.value
	}
	const report = await buildReportBlocks(
		[...used].filter(isReportBlock),
		tenant,
		options.period,
		context,
		now,
	)
	if (Result.isError(report)) {
		return report
	}
	const needsSystems = [...used].some((block) => SYSTEM_BLOCKS.has(block))
	const needsContacts = [...used].some((block) => CONTACT_BLOCKS.has(block))
	const [list, contactPersons] = await Promise.all([
		needsSystems
			? listDevices({
					search: '',
					page: 1,
					limit: ALL,
					tenant: tenant.id,
					scopeTenantIds: context.scope,
					sort: 'name',
					order: 'asc',
				})
			: Promise.resolve({ items: [] }),
		needsContacts ? tenantContactPersonsOf(tenant.id) : Promise.resolve([]),
	])
	const systems: System[] = list.items
		.filter((item) => item.status !== 'decommissioned')
		.map((item) => ({ item, plan: planOf(item) }))
	// In restore order (those without one last), then by name as listed.
	const planned = systems
		.flatMap((system) => (system.plan ? [{ item: system.item, plan: system.plan }] : []))
		.sort(
			(a, b) =>
				(a.plan.restore_order ?? Number.MAX_SAFE_INTEGER) -
				(b.plan.restore_order ?? Number.MAX_SAFE_INTEGER),
		)
	return Result.ok({
		tenant,
		templateId: template.id,
		headings: new Map(sections.map((section) => [section.key, section.heading])),
		chapters: sections.flatMap((section) => (section.level === 1 ? [section.heading] : [])),
		context,
		options,
		needs,
		author,
		now,
		object,
		landscape,
		site,
		report: report.value,
		systems,
		planned,
		contacts: contactPersons.filter((contact) => contact.active),
	})
}

export const key = (
	name: DocumentMessageKey,
	params?: Record<string, string | number>,
): DocumentText => (params ? { key: name, params } : { key: name })

const notice = (name: DocumentMessageKey, tone: 'info' | 'warning' = 'info'): Block => ({
	type: 'notice',
	tone,
	text: key(name),
})

export const issue = (
	name: DocumentMessageKey,
	params?: Record<string, string | number>,
	tone: DocumentIssue['tone'] = 'warning',
): DocumentIssue => ({ tone, text: key(name, params) })

/** Columns whose values stay on one line. */
const SHORT_COLUMNS: ReadonlySet<DocumentMessageKey> = new Set([
	'document.restoreOrderShort',
	'common.type',
	'document.rto',
	'document.rpo',
])

function table(
	columns: DocumentMessageKey[],
	rows: DocumentText[][],
	empty?: DocumentMessageKey,
): TableBlock {
	return {
		type: 'table',
		columns: columns.map((column) => ({
			label: key(column),
			...(SHORT_COLUMNS.has(column) ? { nowrap: true } : {}),
		})),
		rows,
		...(empty ? { empty: key(empty) } : {}),
	}
}

function subsection(heading: DocumentMessageKey, blocks: Block[]): Block {
	return { type: 'section', heading: key(heading), level: 3, blocks }
}

export function formatDate(date: Date, time = false): string {
	return new Intl.DateTimeFormat(DOCUMENT_LOCALE, {
		dateStyle: 'medium',
		...(time ? { timeStyle: 'short' as const } : {}),
		timeZone: 'Europe/Berlin',
	}).format(date)
}

/** `20261214-0915`: identifies one export of a document. */
export function version(date: Date): string {
	return date.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
}

/** `90` → `1 h 30 min`, the same in both languages. */
function duration(minutes: number | null): string {
	if (minutes === null) {
		return NONE
	}
	const hours = Math.floor(minutes / 60)
	const rest = minutes % 60
	return [hours > 0 ? `${hours} h` : '', rest > 0 || hours === 0 ? `${rest} min` : '']
		.filter(Boolean)
		.join(' ')
}

const systemType = (system: System): DocumentText =>
	key(system.item.kind === 'vm' ? 'document.vmShort' : 'entity.device.one')

const systemRole = (system: System): DocumentText => ({
	role: system.item.device_role_name,
	role_key: system.item.device_role_key,
})

const restoreOrder = (plan: RestorePlan): string =>
	plan.restore_order === null ? NONE : String(plan.restore_order)

const hasBackup = (system: System): boolean => system.item.modules.backup !== undefined

function reportOf(system: System): BackupReport | null {
	const report = system.item.modules.backup?.report
	return typeof report === 'object' && !Array.isArray(report) ? report : null
}

/** A number as dialed: extensions are completed with the tenant's main number. */
function phoneNumber(data: TenantData, phone: TenantContactPersonJson['phones'][number]): string {
	return phone.type === 'extension'
		? (extensionDisplay(phone.number, primaryPhone(data.tenant.phones, 'phone')) ??
				phone.number)
		: phone.number
}

/** What a data block contributes to its section. */
export interface DataBlockOutput {
	blocks: Block[]
	issues: DocumentIssue[]
}

const text = (value: string | null | undefined): string => value?.trim() || NONE

function tenantInfo(data: TenantData): DataBlockOutput {
	const { tenant } = data
	return {
		blocks: [
			{
				type: 'key_values',
				items: [
					{ label: key('document.customer'), value: tenant.name },
					{ label: key('document.customerNumber'), value: text(tenant.customer_number) },
					{ label: key('document.website'), value: text(tenant.website) },
					{
						label: key('document.phones'),
						value: text(tenant.phones.map((phone) => phone.number).join(', ')),
					},
					{
						label: key('document.emails'),
						value: text(tenant.emails.map((email) => email.address).join(', ')),
					},
				],
			},
		],
		issues: [],
	}
}

function contactIssues(data: TenantData): DocumentIssue[] {
	if (data.contacts.length === 0) {
		return [issue('document.issue.noContacts')]
	}
	const unreachable = data.contacts.filter((contact) => contact.phones.length === 0)
	return unreachable.length > 0
		? [
				issue('document.issue.contactsWithoutPhone', {
					names: unreachable.map((contact) => contact.employee_name).join(', '),
				}),
			]
		: []
}

function contacts(data: TenantData): DataBlockOutput {
	if (data.contacts.length === 0) {
		return { blocks: [notice('document.noContacts')], issues: contactIssues(data) }
	}
	return {
		blocks: [
			{
				type: 'contacts',
				contacts: data.contacts.map((contact) => ({
					name: contact.employee_name,
					...(contact.title ? { role: contact.title } : {}),
					emails: contact.emails.map((email) => email.address),
					phones: contact.phones.map((phone) => phoneNumber(data, phone)),
				})),
			},
		],
		issues: contactIssues(data),
	}
}

/** The data has no escalation levels: the contact persons, by name. */
function escalationMatrix(data: TenantData): DataBlockOutput {
	if (data.contacts.length === 0) {
		return { blocks: [notice('document.noContacts')], issues: contactIssues(data) }
	}
	const numbers = (contact: TenantContactPersonJson, mobile: boolean): string =>
		contact.phones
			.filter((phone) => (phone.type === 'mobile') === mobile)
			.map((phone) => phoneNumber(data, phone))
			.join(', ') || NONE
	return {
		blocks: [
			notice('document.escalationNotice'),
			table(
				[
					'common.name',
					'document.function',
					'document.phone',
					'document.mobile',
					'document.emails',
				],
				data.contacts.map((contact) => [
					contact.employee_name,
					contact.title ?? NONE,
					numbers(contact, false),
					numbers(contact, true),
					contact.emails.map((email) => email.address).join(', ') || NONE,
				]),
			),
		],
		issues: contactIssues(data),
	}
}

function restorePlans(data: TenantData): DataBlockOutput {
	const unplanned = data.systems.filter((system) => system.plan === null && hasBackup(system))
	const blocks: Block[] = [
		table(
			[
				'document.restoreOrderShort',
				'document.backupSystem',
				'common.type',
				'entity.deviceRole.one',
				'document.rto',
				'document.rpo',
				'document.whoToCall',
				'document.remarks',
			],
			data.planned.map((system) => [
				restoreOrder(system.plan),
				system.item.name,
				systemType(system),
				systemRole(system),
				duration(system.plan.rto_minutes),
				duration(system.plan.rpo_minutes),
				system.plan.contact ?? NONE,
				system.plan.notes ?? NONE,
			]),
			'document.noRestorePlans',
		),
		...(data.planned.length > 0 ? [notice('document.rtoRpoLegend')] : []),
	]
	const issues: DocumentIssue[] = []
	if (data.planned.length === 0) {
		issues.push(issue('document.issue.noRestorePlans'))
	}
	if (unplanned.length > 0) {
		issues.push(issue('document.issue.unplannedSystems', { count: unplanned.length }))
		blocks.push(
			subsection('document.unplannedSystems', [
				notice('document.unplannedNotice', 'warning'),
				table(
					['document.backupSystem', 'common.type', 'entity.deviceRole.one'],
					unplanned.map((system) => [
						system.item.name,
						systemType(system),
						systemRole(system),
					]),
				),
			]),
		)
	}
	return { blocks, issues }
}

function restoreOrderBlock(data: TenantData): DataBlockOutput {
	if (data.planned.length === 0) {
		return {
			blocks: [notice('document.noRestorePlans')],
			issues: [issue('document.issue.noRestorePlans')],
		}
	}
	return {
		blocks: [
			notice('document.restoreOrderNotice'),
			table(
				[
					'document.restoreOrderShort',
					'document.backupSystem',
					'common.type',
					'document.rto',
					'document.whoToCall',
				],
				data.planned.map((system) => [
					restoreOrder(system.plan),
					system.item.name,
					systemType(system),
					duration(system.plan.rto_minutes),
					system.plan.contact ?? NONE,
				]),
			),
		],
		issues: [],
	}
}

function backupStatus(data: TenantData): DataBlockOutput {
	const backedUp = data.systems.filter(hasBackup)
	const missing = backedUp.filter((system) => reportOf(system) === null)
	const rows = backedUp.flatMap((system): DocumentText[][] => {
		const report = reportOf(system)
		if (!report) {
			return [[system.item.name, NONE, key('document.noBackupReport'), NONE, NONE]]
		}
		const imported = formatDate(new Date((report.file_modified ?? report.uploaded_at) * 1000))
		return report.jobs.map((job) => [
			system.item.name,
			`${job.name} (${job.type})`,
			job.status || NONE,
			job.completed || NONE,
			imported,
		])
	})
	return {
		blocks: [
			notice('document.backupStatusBasis'),
			table(
				[
					'document.backupSystem',
					'document.backupJob',
					'document.backupStatus',
					'document.lastBackup',
					'document.reportDate',
				],
				rows,
				'document.noBackups',
			),
		],
		issues:
			missing.length > 0
				? [issue('document.issue.noBackupReport', { count: missing.length }, 'info')]
				: [],
	}
}

/** `Mo–Fr 08:00–17:00, Sa 09:00–12:00`. */
function serviceHours(windows: readonly ServiceWindow[]): DocumentText {
	if (windows.length === 0) {
		return NONE
	}
	// 2024-01-01 was a Monday, so day N falls on January N.
	const weekday = (day: number): string =>
		new Intl.DateTimeFormat(DOCUMENT_LOCALE, {
			weekday: 'short',
			timeZone: 'UTC',
		}).format(new Date(Date.UTC(2024, 0, day)))
	const byDay = new Map(windows.map((window) => [window.day, window]))
	const groups: { first: number; last: number; time: string }[] = []
	for (const day of WEEKDAYS) {
		const window = byDay.get(day)
		if (!window) {
			continue
		}
		const time = window.from === '' ? '00:00–24:00' : `${window.from}–${window.to}`
		const previous = groups.at(-1)
		if (previous && previous.last === day - 1 && previous.time === time) {
			previous.last = day
		} else {
			groups.push({ first: day, last: day, time })
		}
	}
	return groups
		.map(({ first, last, time }) => {
			const days = first === last ? weekday(first) : `${weekday(first)}–${weekday(last)}`
			return `${days} ${time}`
		})
		.join(', ')
}

/** The service levels of the tenant's contracted bundles. */
async function serviceLevels(data: TenantData): Promise<Result<DataBlockOutput, Error>> {
	const bundles = data.tenant.bundles
	if (bundles.length === 0) {
		return Result.ok({ blocks: [notice('document.noServiceLevels')], issues: [] })
	}
	const priorities = await listPriorities({
		search: '',
		page: 1,
		limit: 1000,
		sort: 'rank',
		order: 'asc',
	})
	const overview: DocumentText[][] = []
	const sections: Block[] = []
	const done = new Set<number>()
	for (const bundle of bundles) {
		const level = await getServiceLevel(bundle.service_level_id)
		if (Result.isError(level)) {
			return level
		}
		const { id, name, service_hours, holiday_region, targets } = level.value
		overview.push([
			bundle.managed_bundle_name,
			name,
			serviceHours(service_hours),
			holiday_region ? { label: 'holiday_region', value: holiday_region } : NONE,
		])
		if (done.has(id)) {
			continue
		}
		done.add(id)
		const rows = priorities.items.flatMap((priority): DocumentText[][] => {
			const target = targets.find((t) => t.priority_id === priority.id)
			return target
				? [
						[
							priority.name,
							duration(target.response_minutes),
							target.resolution_minutes === null
								? key('document.bestEffort')
								: duration(target.resolution_minutes),
							key(
								target.around_the_clock
									? 'document.aroundTheClock'
									: 'document.withinServiceHours',
							),
						],
					]
				: []
		})
		if (rows.length > 0) {
			sections.push({
				type: 'section',
				heading: name,
				level: 3,
				blocks: [
					table(
						[
							'document.priority',
							'document.responseTime',
							'document.resolutionTime',
							'document.clock',
						],
						rows,
					),
				],
			})
		}
	}
	return Result.ok({
		blocks: [
			table(
				[
					'document.managedBundle',
					'document.serviceLevel',
					'document.serviceHours',
					'document.holidays',
				],
				overview,
			),
			...sections,
		],
		issues: [],
	})
}

/**
 * Who changed the customer's texts when, grouped by day and user. Needs the
 * change log permission like every other list of changes.
 */
async function revisions(data: TenantData): Promise<DataBlockOutput> {
	if (!data.context.changes) {
		return { blocks: [], issues: [] }
	}
	// Enough entries for the printed groups; a group rarely has more than a few.
	const entries = await documentTextRevisions(data.tenant.id, data.templateId, 500)
	const groups: { date: string; user: string; sections: string[] }[] = []
	for (const entry of entries) {
		const date = formatDate(new Date(entry.created_at * 1000))
		const user = entry.username || NONE
		const heading = data.headings.get(entry.section) ?? entry.section
		const last = groups.at(-1)
		if (last && last.date === date && last.user === user) {
			if (!last.sections.includes(heading)) {
				last.sections.push(heading)
			}
		} else {
			groups.push({ date, user, sections: [heading] })
		}
	}
	return {
		blocks: [
			table(
				['document.date', 'document.user', 'document.revisionSections'],
				groups
					.slice(0, MAX_REVISIONS)
					.map((group) => [group.date, group.user, group.sections.join(', ')]),
				'document.noRevisions',
			),
			...(groups.length > MAX_REVISIONS
				? [
						{
							type: 'notice' as const,
							tone: 'info' as const,
							text: key('document.revisionsTruncated', { count: MAX_REVISIONS }),
						},
					]
				: []),
		],
		issues: [],
	}
}

function signatures(): DataBlockOutput {
	const caption = key('document.signCaption')
	return {
		blocks: [
			{
				type: 'signatures',
				lines: [
					{ label: key('document.signCreated'), caption },
					{ label: key('document.signApproved'), caption },
				],
			},
		],
		issues: [],
	}
}

/** When, by whom and with which options and chapters the document was exported. */
function exportInfo(data: TenantData): DataBlockOutput {
	const { needs, options, now } = data
	return {
		blocks: [
			{
				type: 'section',
				heading: key('document.exportInfo'),
				level: 2,
				toc: true,
				blocks: [
					{
						type: 'key_values',
						items: [
							{ label: key('document.exportedAt'), value: formatDate(now, true) },
							{ label: key('document.author'), value: data.author },
							{ label: key('document.version'), value: version(now) },
							...(needs.elevations
								? [
										{
											label: key('document.elevations'),
											value: key(
												options.elevations === 'front'
													? 'document.elevationsFront'
													: 'document.elevationsBoth',
											),
										},
									]
								: []),
							...(needs.days
								? [
										{
											label: key('document.period'),
											value: key('document.periodDays', {
												days: options.days,
											}),
										},
									]
								: []),
						],
					},
					table(
						['document.sections'],
						data.chapters.map((heading) => [heading]),
					),
				],
			},
		],
		issues: [],
	}
}

/** The blocks and issues of one data block. */
export async function buildDataBlock(
	block: DocumentDataBlock,
	data: TenantData,
): Promise<Result<DataBlockOutput, Error>> {
	if (isReportBlock(block)) {
		return Result.ok({ blocks: data.report.get(block) ?? [], issues: [] })
	}
	if (isObjectBlock(block)) {
		return Result.ok({ blocks: data.object?.blocks.get(block) ?? [], issues: [] })
	}
	if (isSiteBlock(block)) {
		const blocks = data.site ? await buildSiteBlock(block, data.site) : Result.ok([])
		return Result.isError(blocks) ? blocks : Result.ok({ blocks: blocks.value, issues: [] })
	}
	switch (block) {
		case 'export_info':
			return Result.ok(exportInfo(data))
		case 'tenant_info':
			return Result.ok(tenantInfo(data))
		case 'contacts':
			return Result.ok(contacts(data))
		case 'escalation_matrix':
			return Result.ok(escalationMatrix(data))
		case 'restore_plans':
			return Result.ok(restorePlans(data))
		case 'restore_order':
			return Result.ok(restoreOrderBlock(data))
		case 'backup_status':
			return Result.ok(backupStatus(data))
		case 'service_levels':
			return await serviceLevels(data)
		case 'revisions':
			return Result.ok(await revisions(data))
		case 'signatures':
			return Result.ok(signatures())
	}
}
