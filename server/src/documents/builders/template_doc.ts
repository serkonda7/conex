/**
 * A document defined by a template (`document_templates`) for one tenant:
 * the template's sections in order, each with its text (the customer's,
 * or the template's fixed one, placeholders filled in) and its data blocks.
 * Sections without content are left out; what is missing goes into the
 * model's `issues` (readiness check), which is shown but never printed.
 */
import { Result } from 'better-result'
import {
	type Block,
	type DocumentIssue,
	type DocumentModel,
	type DocumentTemplateSection,
	type DocumentToken,
	isObjectBlock,
	openFieldCount,
	resolveTokens,
	reviewDueAt,
	sectionTextStatus,
	type TemplateDocOptions,
	tenantTokenValues,
	unknownTokens,
} from 'shared/src/documents'
import type { DocumentPreview } from 'shared/src/schemas'
import { type DocumentTemplateRow, getDocumentTemplate } from '../../db/document_templates'
import { listDocumentTexts } from '../../db/document_texts'
import { getEmployee } from '../../db/employees'
import { inScope } from '../../db/list'
import { getTenant, type TenantDetail } from '../../db/tenancy'
import { buildDataBlock, formatDate, issue, key, loadTenantData, version } from '../data_blocks'
import { besideBlocks } from '../object_blocks'
import { NONE } from '../rack_blocks'
import type { BuildContext } from '../registry'
import { periodLabel } from '../report_blocks'

/** A section with its content, before empty ones are dropped and the rest numbered. */
interface Built {
	section: DocumentTemplateSection
	blocks: Block[]
	children: Built[]
}

/** The template to print; `id` 0 while it is not stored. */
type TemplateSource = Pick<
	DocumentTemplateRow,
	'id' | 'name' | 'cover' | 'toc' | 'numbered' | 'page_breaks' | 'landscape' | 'sections'
>

/** A customer's text for a section. */
interface SectionText {
	body: string
	reviewed_at: number | null
}

/** The requester's name: the employee's, else the account's. */
async function authorName(user: BuildContext['user']): Promise<string> {
	if (user.employee_id !== null) {
		const employee = await getEmployee(user.employee_id)
		if (Result.isOk(employee)) {
			return employee.value.name
		}
	}
	return user.username
}

/** The sections of the chapters in `chapters`; all without it. */
function selectChapters(
	sections: readonly DocumentTemplateSection[],
	chapters: readonly string[] | undefined,
): DocumentTemplateSection[] {
	let selected = true
	return sections.filter((section) => {
		if (section.level === 1) {
			selected = chapters === undefined || chapters.includes(section.key)
		}
		return selected
	})
}

/** Headings generated below a sub-chapter go one level deeper. */
function nested(blocks: Block[]): Block[] {
	return blocks.map((block) => {
		switch (block.type) {
			case 'section':
				return { ...block, level: 3, toc: false, blocks: nested(block.blocks) }
			case 'columns':
				return { ...block, columns: block.columns.map(nested) }
			default:
				return block
		}
	})
}

export async function buildTemplateDoc(
	id: number,
	options: TemplateDocOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const [tenant, template] = await Promise.all([
		getTenant(id),
		getDocumentTemplate(options.template),
	])
	if (Result.isError(tenant)) {
		return tenant
	}
	if (Result.isError(template)) {
		return template
	}
	const texts = await listDocumentTexts(id, template.value.id)
	if (Result.isError(texts)) {
		return texts
	}
	const stored = new Map<string, SectionText>(texts.value.map((row) => [row.section, row]))
	return await buildDocument(tenant.value, template.value, stored, options, context)
}

/**
 * The document from unsaved work. A template being edited prints its template
 * texts instead of the customer's: those are what the editor changes.
 */
export async function buildTemplatePreview(
	id: number,
	{ options, source }: DocumentPreview,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	if ('draft' in source) {
		const tenant = await getTenant(id)
		return Result.isError(tenant)
			? tenant
			: await buildDocument(
					tenant.value,
					{ id: 0, ...source.draft },
					null,
					{ ...options, template: 0 },
					context,
				)
	}
	const [tenant, template, texts] = await Promise.all([
		getTenant(id),
		getDocumentTemplate(source.template),
		listDocumentTexts(id, source.template),
	])
	if (Result.isError(tenant)) {
		return tenant
	}
	if (Result.isError(template)) {
		return template
	}
	if (Result.isError(texts)) {
		return texts
	}
	const edited = new Map<string, SectionText>(texts.value.map((row) => [row.section, row]))
	for (const [section, body] of Object.entries(source.texts)) {
		// Saving counts as the review.
		edited.set(section, { body, reviewed_at: null })
	}
	return await buildDocument(
		tenant.value,
		template.value,
		edited,
		{ ...options, template: source.template },
		context,
	)
}

/** `texts` by section key; null prints the template texts in their place. */
async function buildDocument(
	tenant: TenantDetail,
	template: TemplateSource,
	texts: ReadonlyMap<string, SectionText> | null,
	options: TemplateDocOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	if (!inScope(tenant.id, context.scope)) {
		return Result.err(new Error('Tenant is outside your tenant scope'))
	}
	const sections = selectChapters(template.sections, options.chapters)
	const now = new Date()
	const author = await authorName(context.user)
	const data = await loadTenantData(tenant, template, sections, options, {
		context,
		author,
		now,
	})
	if (Result.isError(data)) {
		return data
	}
	const { site, object, needs } = data.value
	const values: Record<DocumentToken, string> = {
		...tenantTokenValues(tenant, NONE),
		'document.title': template.name,
		author,
		today: formatDate(now),
	}

	const issues: DocumentIssue[] = []
	const built: Built[] = []
	for (const section of sections) {
		const blocks: Block[] = []
		const name = section.heading
		let body = ''
		if (section.text === 'tenant' && texts === null) {
			body = section.template
			if (body.trim() === '') {
				blocks.push({ type: 'notice', tone: 'info', text: key('document.customerText') })
			}
		} else if (section.text === 'tenant') {
			const row = texts?.get(section.key)
			body = row?.body ?? ''
			const status = sectionTextStatus(body, row?.reviewed_at ?? null, now)
			if (status.missing) {
				issues.push(issue('document.issue.noText', { section: name }))
			}
			if (row && row.reviewed_at !== null && status.due) {
				issues.push(
					issue('document.issue.reviewDue', {
						section: name,
						date: formatDate(new Date(reviewDueAt(row.reviewed_at) * 1000)),
					}),
				)
			}
		} else if (section.text === 'fixed') {
			body = section.template
		}
		if (body.trim() !== '') {
			const open = openFieldCount(body)
			// Template texts are meant to have fields to fill in.
			if (open > 0 && !(section.text === 'tenant' && texts === null)) {
				issues.push(issue('document.issue.openFields', { section: name, count: open }))
			}
			const unknown = unknownTokens(body)
			if (unknown.length > 0) {
				issues.push(
					issue('document.issue.unknownTokens', {
						section: name,
						tokens: unknown.map((token) => `{{${token}}}`).join(', '),
					}),
				)
			}
			blocks.push({ type: 'markdown', text: resolveTokens(body, values) })
		}
		// Object blocks side by side take the place of the first one.
		let beside = object?.beside ? besideBlocks(section.blocks, object) : null
		for (const block of section.blocks) {
			if (beside !== null && isObjectBlock(block)) {
				blocks.push(...beside)
				beside = []
				continue
			}
			const output = await buildDataBlock(block, data.value)
			if (Result.isError(output)) {
				return output
			}
			blocks.push(...output.value.blocks)
			issues.push(...output.value.issues)
		}
		const entry: Built = { section, blocks, children: [] }
		const parent = built.at(-1)
		if (section.level === 2 && parent) {
			parent.children.push(entry)
		} else {
			built.push(entry)
		}
	}

	// Drops empty sections, then numbers the rest: 1, 1.1, …
	const chapters = built
		.map((chapter) => ({
			...chapter,
			children: chapter.children.filter((child) => child.blocks.length > 0),
		}))
		.filter((chapter) => chapter.blocks.length > 0 || chapter.children.length > 0)
	const numbered = template.numbered
	const heading = (text: string, number: string): string =>
		numbered ? `${number} ${text}` : text
	const body: Block[] = chapters.map(
		(chapter, index): Block => ({
			type: 'section',
			heading: heading(chapter.section.heading, `${index + 1}`),
			level: 1,
			toc: true,
			// The first one starts a page after the cover and contents.
			break_before: index === 0 ? template.cover : template.page_breaks,
			key: chapter.section.key,
			blocks: [
				...chapter.blocks,
				...chapter.children.map(
					(child, childIndex): Block => ({
						type: 'section',
						heading: heading(child.section.heading, `${index + 1}.${childIndex + 1}`),
						level: 2,
						toc: true,
						key: child.section.key,
						blocks: nested(child.blocks),
					}),
				),
			],
		}),
	)

	const title = template.name
	const siteName = object ? object.names.site : (site?.site.name ?? null)
	const subject = object?.name ?? siteName ?? tenant.name
	const month = needs.period ? periodLabel(options.period) : null
	return Result.ok({
		kind: 'template_doc',
		title,
		subject: [subject, month].filter(Boolean).join(' – '),
		generated_at: now.getTime(),
		orientation: data.value.landscape ? 'landscape' : 'portrait',
		header: {
			tenant_name: tenant.name,
			site_name: siteName,
			tenant_id: tenant.id,
		},
		blocks: [
			...(template.cover
				? [
						{
							type: 'cover' as const,
							title,
							subject,
							items: [
								{ label: key('document.customer'), value: tenant.name },
								{
									label: key('document.customerNumber'),
									value: values['tenant.customer_number'],
								},
								...(siteName === null
									? []
									: [{ label: key('entity.site.one'), value: siteName }]),
								...(month === null
									? []
									: [{ label: key('document.reportPeriod'), value: month }]),
								{ label: key('document.date'), value: values.today },
								...(site
									? [{ label: key('document.version'), value: version(now) }]
									: []),
								{ label: key('document.author'), value: author },
							],
						},
					]
				: []),
			...(template.toc && body.length > 0
				? [{ type: 'toc' as const, heading: key('document.contents') }]
				: []),
			...(body.length > 0
				? body
				: [
						{
							type: 'notice' as const,
							tone: 'info' as const,
							text: key('document.emptyTemplate'),
						},
					]),
		],
		// One entry per finding, also when two sections show the same block.
		issues: [...new Map(issues.map((entry) => [JSON.stringify(entry), entry])).values()],
	})
}
