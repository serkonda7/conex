/**
 * What the backup and restore plan and the BCM concept share: the tenant, its
 * hand-written chapters, its systems with their restore plans and its contacts.
 */
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_TEXT_SECTIONS,
	type DocumentMessageKey,
	type DocumentModel,
	type DocumentOptions,
	type DocumentText,
	type DocumentTextKind,
	type DocumentTextSection,
	type TableBlock,
} from 'shared/src/documents'
import { extensionDisplay } from 'shared/src/phone'
import { primaryPhone } from 'shared/src/schemas'
import { type TenantContactPersonJson, tenantContactPersonsOf } from '../../db/contacts'
import { type DeviceListItem, listDevices } from '../../db/devices'
import { listDocumentTexts } from '../../db/document_texts'
import { inScope } from '../../db/list'
import { listTenantRestorePlans, type RestorePlanListItem } from '../../db/restore_plans'
import { getTenant, type TenantDetail } from '../../db/tenancy'
import type { BuildContext } from '../registry'
import { NONE } from './rack_sheet'
import { authorName } from './site_doc'

/** Above this a tenant is beyond what a printed document can hold. */
const ALL = 100_000

/** A device or VM with its restore plan, if it has one. */
export interface System {
	item: DeviceListItem
	plan: RestorePlanListItem | null
}

export interface Continuity {
	tenant: TenantDetail
	options: DocumentOptions
	now: Date
	author: string
	/** Hand-written Markdown by section; only sections with text. */
	texts: Map<string, string>
	/** Systems with a restore plan, in restore order (those without an order last). */
	planned: (System & { plan: RestorePlanListItem })[]
	/** All devices and VMs of the tenant that are not decommissioned, by name. */
	systems: System[]
	/** Active contact persons, by name. */
	contacts: TenantContactPersonJson[]
}

export async function loadContinuity(
	id: number,
	kind: DocumentTextKind,
	options: DocumentOptions,
	{ scope, user }: BuildContext,
): Promise<Result<Continuity, Error>> {
	const tenant = await getTenant(id)
	if (Result.isError(tenant)) {
		return tenant
	}
	if (!inScope(id, scope)) {
		return Result.err(new Error('Tenant is outside your tenant scope'))
	}
	const [texts, plans, list, contacts, author] = await Promise.all([
		listDocumentTexts(id, kind),
		listTenantRestorePlans(id),
		listDevices({
			search: '',
			page: 1,
			limit: ALL,
			tenant: id,
			scopeTenantIds: scope,
			sort: 'name',
			order: 'asc',
		}),
		tenantContactPersonsOf(id),
		authorName(user),
	])
	if (Result.isError(texts)) {
		return texts
	}
	if (Result.isError(plans)) {
		return plans
	}
	const items = list.items.filter((item) => item.status !== 'decommissioned')
	const planOf = new Map(plans.value.map((plan) => [`${plan.target}:${plan.object_id}`, plan]))
	const systems: System[] = items.map((item) => ({
		item,
		plan: planOf.get(`${item.kind}:${item.id}`) ?? null,
	}))
	const byObject = new Map(systems.map((s) => [`${s.item.kind}:${s.item.id}`, s]))
	const planned = plans.value.flatMap((plan) => {
		const system = byObject.get(`${plan.target}:${plan.object_id}`)
		return system ? [{ item: system.item, plan }] : []
	})
	const order: readonly string[] = DOCUMENT_TEXT_SECTIONS[kind]
	return Result.ok({
		tenant: tenant.value,
		options,
		now: new Date(),
		author,
		texts: new Map(
			texts.value
				.filter((row) => order.includes(row.section) && row.body.trim() !== '')
				.map((row) => [row.section, row.body]),
		),
		planned,
		systems,
		contacts: contacts.filter((contact) => contact.active),
	})
}

export const key = (
	name: DocumentMessageKey,
	params?: Record<string, string | number>,
): DocumentText => (params ? { key: name, params } : { key: name })

export const notice = (name: DocumentMessageKey, tone: 'info' | 'warning' = 'info'): Block => ({
	type: 'notice',
	tone,
	text: key(name),
})

export function table(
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

export function subsection(heading: DocumentMessageKey, blocks: Block[]): Block {
	return { type: 'section', heading: key(heading), level: 2, toc: true, blocks }
}

export const locale = (options: DocumentOptions): string =>
	options.lang === 'de' ? 'de-DE' : 'en-GB'

export function formatDate(data: Continuity, date: Date): string {
	return new Intl.DateTimeFormat(locale(data.options), {
		dateStyle: 'medium',
		timeZone: 'Europe/Berlin',
	}).format(date)
}

/** Columns whose values stay on one line. */
const SHORT_COLUMNS: ReadonlySet<DocumentMessageKey> = new Set([
	'document.restoreOrderShort',
	'common.type',
	'document.rto',
	'document.rpo',
])

/** `90` → `1 h 30 min`, the same in both languages. */
export function duration(minutes: number | null): string {
	if (minutes === null) {
		return NONE
	}
	const hours = Math.floor(minutes / 60)
	const rest = minutes % 60
	return [hours > 0 ? `${hours} h` : '', rest > 0 || hours === 0 ? `${rest} min` : '']
		.filter(Boolean)
		.join(' ')
}

export const systemType = (system: System): DocumentText =>
	key(system.item.kind === 'vm' ? 'document.vmShort' : 'entity.device.one')

export const systemRole = (system: System): DocumentText => ({
	role: system.item.device_role_name,
	role_key: system.item.device_role_key,
})

export const restoreOrder = (plan: RestorePlanListItem): string =>
	plan.restore_order === null ? NONE : String(plan.restore_order)

/** The tenant's contact persons; a notice without any. */
export function contactsBlock(data: Continuity): Block {
	if (data.contacts.length === 0) {
		return notice('document.noContacts')
	}
	return {
		type: 'contacts',
		contacts: data.contacts.map((contact) => ({
			name: contact.employee_name,
			...(contact.title ? { role: contact.title } : {}),
			emails: contact.emails.map((email) => email.address),
			phones: contact.phones.map((phone) => phoneNumber(data, phone)),
		})),
	}
}

/** A number as dialed: extensions are completed with the tenant's main number. */
export function phoneNumber(
	data: Continuity,
	phone: TenantContactPersonJson['phones'][number],
): string {
	return phone.type === 'extension'
		? (extensionDisplay(phone.number, primaryPhone(data.tenant.phones, 'phone')) ??
				phone.number)
		: phone.number
}

/** A level 1 chapter, listed in the contents. */
export interface Chapter {
	heading: DocumentMessageKey
	blocks: Block[]
}

/** The hand-written text of `section` followed by the generated `blocks`. */
export function chapterBlocks(
	data: Continuity,
	section: DocumentTextSection,
	blocks: Block[] = [],
): Chapter[] {
	const body = data.texts.get(section)
	const content: Block[] = [
		...(body === undefined ? [] : [{ type: 'markdown' as const, text: body }]),
		...blocks,
	]
	return content.length > 0 ? [{ heading: `docText.sec.${section}`, blocks: content }] : []
}

/** Cover, contents and chapters; the first chapter opens with `missing` without any text. */
export function continuityDocument(
	data: Continuity,
	document: {
		kind: 'backup_plan' | 'bcm_concept'
		title: DocumentMessageKey
		missing: DocumentMessageKey
		chapters: Chapter[]
	},
): DocumentModel {
	const { tenant, options, now } = data
	const title = key(document.title)
	return {
		kind: document.kind,
		title,
		subject: tenant.name,
		generated_at: now.getTime(),
		language: options.lang,
		orientation: 'portrait',
		header: { tenant_name: tenant.name, site_name: null, tenant_id: tenant.id },
		blocks: [
			{
				type: 'cover',
				title,
				subject: tenant.name,
				items: [
					{ label: key('document.customer'), value: tenant.name },
					{
						label: key('document.customerNumber'),
						value: tenant.customer_number?.trim() || NONE,
					},
					{ label: key('document.date'), value: formatDate(data, now) },
					{ label: key('document.author'), value: data.author },
				],
			},
			{ type: 'toc', heading: key('document.contents') },
			...document.chapters.map(
				(chapter, index): Block => ({
					type: 'section',
					heading: key(chapter.heading),
					level: 1,
					toc: true,
					// Chapters follow each other: only the first starts a page.
					break_before: index === 0,
					blocks:
						index === 0 && data.texts.size === 0
							? [notice(document.missing), ...chapter.blocks]
							: chapter.blocks,
				}),
			),
		],
	}
}
