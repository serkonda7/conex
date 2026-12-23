/**
 * Document templates: customer documents that technicians define in the app
 * (`document_templates`). A template is an ordered list of sections; each
 * section has a heading, a text and generated data blocks. The builder
 * (`server/src/documents/builders/template_doc.ts`) turns a template and a
 * tenant into a `DocumentModel`.
 */

/**
 * Generated content a section can show after its text. The server builds
 * each from live data; the template editor explains them (`docTemplate.block.*`).
 */
export const DOCUMENT_DATA_BLOCKS = [
	'tenant_info',
	'contacts',
	'escalation_matrix',
	'restore_plans',
	'restore_order',
	'backup_status',
	'service_levels',
	'revisions',
	'signatures',
	'export_info',
	'site_info',
	'site_locations',
	'site_rooms',
	'site_inventory',
	'site_cabling',
	'site_vms',
	'site_changes',
	'rack_info',
	'rack_elevation',
	'rack_devices',
	'room_info',
	'room_plan',
	'room_racks',
	'room_outlets',
	'room_devices',
	'room_desks',
	'panel_info',
	'panel_ports',
	'report_summary',
	'report_tickets',
	'report_backup',
	'report_billing',
	'report_changes',
	'report_sync',
] as const
export type DocumentDataBlock = (typeof DOCUMENT_DATA_BLOCKS)[number]

/** Blocks about one site; a template with any of them is exported per site. */
export type SiteDataBlock = Extract<DocumentDataBlock, `site_${string}`>
/** Blocks about one month; a template with any of them is exported per month. */
export type ReportDataBlock = Extract<DocumentDataBlock, `report_${string}`>

export const isSiteBlock = (block: DocumentDataBlock): block is SiteDataBlock =>
	block.startsWith('site_')
export const isReportBlock = (block: DocumentDataBlock): block is ReportDataBlock =>
	block.startsWith('report_')

/** Objects a template can be about, besides the tenant and its sites. */
export const DOCUMENT_OBJECT_KINDS = ['rack', 'room', 'panel'] as const
export type DocumentObjectKind = (typeof DOCUMENT_OBJECT_KINDS)[number]
/** Blocks about one rack, room or patch panel; a template with any of them is exported per object. */
export type ObjectDataBlock = Extract<DocumentDataBlock, `${DocumentObjectKind}_${string}`>

/** The kind of object a block is about, if any. */
export const objectKindOf = (block: DocumentDataBlock): DocumentObjectKind | null =>
	DOCUMENT_OBJECT_KINDS.find((kind) => block.startsWith(`${kind}_`)) ?? null
export const isObjectBlock = (block: DocumentDataBlock): block is ObjectDataBlock =>
	objectKindOf(block) !== null

/** The kinds of objects the sections have blocks about; a template has at most one. */
export function objectKinds(
	sections: readonly Pick<DocumentTemplateSection, 'blocks'>[],
): DocumentObjectKind[] {
	const kinds = new Set(sections.flatMap((section) => section.blocks.map(objectKindOf)))
	return DOCUMENT_OBJECT_KINDS.filter((kind) => kinds.has(kind))
}

/** What an export of a template asks for, given by its data blocks. */
export interface DocumentTemplateNeeds {
	/** The documented rack, room or patch panel. */
	object: DocumentObjectKind | null
	/** The documented site of the tenant; that of the object needs no asking. */
	site: boolean
	/** The month reported about. */
	period: boolean
	/** Faces of the rack elevations. */
	elevations: boolean
	/** Days of the change list. */
	days: boolean
}

export function templateNeeds(
	sections: readonly Pick<DocumentTemplateSection, 'blocks'>[],
): DocumentTemplateNeeds {
	const blocks = sections.flatMap((section) => section.blocks)
	const object = objectKinds(sections)[0] ?? null
	return {
		object,
		site: object === null && blocks.some(isSiteBlock),
		period: blocks.some(isReportBlock),
		elevations: blocks.includes('site_rooms'),
		days: blocks.includes('site_changes'),
	}
}

/**
 * Where a section's text comes from:
 * - `tenant`: written per customer on the text modules page; the template's
 *   text is the starting point offered there.
 * - `fixed`: the template's text, the same for every customer.
 * - `none`: no text, only data blocks.
 */
export const DOCUMENT_TEXT_MODES = ['tenant', 'fixed', 'none'] as const
export type DocumentTextMode = (typeof DOCUMENT_TEXT_MODES)[number]

/** Stable id of a section: per-customer texts are stored under it. */
export const SECTION_KEY_PATTERN = /^[a-z0-9_]{1,40}$/

/** Most sections a template can have. */
export const DOCUMENT_TEMPLATE_MAX_SECTIONS = 80
export const DOCUMENT_SECTION_HELP_MAX_LENGTH = 2000

/** One section of a template, in document order. */
export interface DocumentTemplateSection {
	key: string
	heading: string
	/** 1: chapter; 2: sub-chapter of the chapter before it. */
	level: 1 | 2
	text: DocumentTextMode
	/** Markdown: the fixed text, or the starting point of each customer's text. */
	template: string
	/** Fill-in help for the technician; never printed. */
	help: string
	blocks: DocumentDataBlock[]
}

/** A new section id that no section of `taken` has. */
export function newSectionKey(taken: readonly string[]): string {
	for (;;) {
		const key = `s_${Math.random().toString(36).slice(2, 10)}`
		if (!taken.includes(key)) {
			return key
		}
	}
}

/**
 * Data placeholders, written `{{tenant.name}}`. The server fills them in when
 * it builds the document; unknown ones stay as written and are reported.
 */
export const DOCUMENT_TOKENS = [
	'tenant.name',
	'tenant.customer_number',
	'tenant.phone',
	'tenant.email',
	'tenant.website',
	'document.title',
	'author',
	'today',
] as const
export type DocumentToken = (typeof DOCUMENT_TOKENS)[number]

/** What the `tenant.*` placeholders print for a tenant; `none` where it has no value. */
export function tenantTokenValues(
	tenant: {
		name: string
		customer_number: string | null
		website: string | null
		phones: readonly { type: string; number: string }[]
		emails: readonly { address: string }[]
	},
	none: string,
): Record<Extract<DocumentToken, `tenant.${string}`>, string> {
	return {
		'tenant.name': tenant.name,
		'tenant.customer_number': tenant.customer_number?.trim() || none,
		'tenant.phone': tenant.phones.find((phone) => phone.type === 'phone')?.number ?? none,
		'tenant.email': tenant.emails[0]?.address ?? none,
		'tenant.website': tenant.website?.trim() || none,
	}
}

const TOKEN_PATTERN = /\{\{\s*([^{}\s]+)\s*\}\}/g

/** Fill-in fields `[[…]]`: what the technician still has to write. */
export const OPEN_FIELD_PATTERN = /\[\[([^[\]\n]{1,200})\]\]/g

const isToken = (name: string): name is DocumentToken =>
	(DOCUMENT_TOKENS as readonly string[]).includes(name)

/** Placeholders in `text` that are not in `DOCUMENT_TOKENS`, each once. */
export function unknownTokens(text: string): string[] {
	const names = [...text.matchAll(TOKEN_PATTERN)].map((match) => match[1] ?? '')
	return [...new Set(names.filter((name) => !isToken(name)))]
}

/** Number of fill-in fields left in `text`. */
export function openFieldCount(text: string): number {
	return [...text.matchAll(OPEN_FIELD_PATTERN)].length
}

/**
 * `value` for insertion into Markdown, so it prints as written. Web and mail
 * addresses stay linked: a bare web address is no markup, nor is an `_` inside
 * a word. HTML entities also work within network paths, unlike backslashes.
 */
function escapeMarkdown(value: string): string {
	if (/^(?:https?:\/\/|www\.)[^\s<]+$/i.test(value)) {
		return value
	}
	const entity = (char: string): string => `&#${char.charCodeAt(0)};`
	return (
		value
			.replace(/[\\`*[\]<>&~|]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, entity)
			// Headings, lists and rules start a line.
			.replace(/^[-+#=]/, entity)
			.replace(/^(\d{1,9})([.)])/, (_, digits: string, mark: string) => digits + entity(mark))
	)
}

/** Backtick code (group 1: its fence), where entities stay literal, or a placeholder (group 2). */
const CODE_OR_TOKEN_PATTERN = /(?<![\\`])(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|\{\{\s*([^{}\s]+)\s*\}\}/g

/** Markdown `text` with its known placeholders filled in as plain text; unknown ones stay. */
export function resolveTokens(text: string, values: Record<DocumentToken, string>): string {
	return text.replace(
		CODE_OR_TOKEN_PATTERN,
		(written: string, fence: string | undefined, name: string | undefined) => {
			if (fence !== undefined) {
				return written.replace(TOKEN_PATTERN, (token: string, inner: string) =>
					isToken(inner) ? values[inner] : token,
				)
			}
			return name !== undefined && isToken(name) ? escapeMarkdown(values[name]) : written
		},
	)
}

/** A customer's section text is due for review this long after its last review. */
export const DOCUMENT_TEXT_REVIEW_MONTHS = 12

/** When a text reviewed at `reviewedAt` (seconds) is due again, in seconds. */
export function reviewDueAt(reviewedAt: number): number {
	const date = new Date(reviewedAt * 1000)
	date.setMonth(date.getMonth() + DOCUMENT_TEXT_REVIEW_MONTHS)
	return Math.floor(date.getTime() / 1000)
}

/** Whether a text reviewed at `reviewedAt` (seconds) is due at `now`. */
export function isReviewDue(reviewedAt: number, now: Date = new Date()): boolean {
	return reviewDueAt(reviewedAt) * 1000 <= now.getTime()
}

/** What still needs doing in one customer's section text, for the editor and the preflight. */
export interface SectionTextStatus {
	missing: boolean
	open: number
	unknown: string[]
	/** Review is due (only for stored texts). */
	due: boolean
}

export function sectionTextStatus(
	body: string,
	reviewedAt: number | null,
	now: Date = new Date(),
): SectionTextStatus {
	const missing = body.trim() === ''
	return {
		missing,
		open: openFieldCount(body),
		unknown: unknownTokens(body),
		due: !missing && reviewedAt !== null && isReviewDue(reviewedAt, now),
	}
}
