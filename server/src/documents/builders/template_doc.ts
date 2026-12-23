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
	openFieldCount,
	resolveTokens,
	reviewDueAt,
	sectionTextStatus,
	type TemplateDocOptions,
	tenantTokenValues,
	unknownTokens,
} from 'shared/src/documents'
import { getDocumentTemplate } from '../../db/document_templates'
import { listDocumentTexts } from '../../db/document_texts'
import { getEmployee } from '../../db/employees'
import { inScope } from '../../db/list'
import { getTenant } from '../../db/tenancy'
import { buildDataBlock, formatDate, issue, key, loadTenantData, version } from '../data_blocks'
import type { BuildContext } from '../registry'
import { periodLabel } from '../report_blocks'
import { NONE } from './rack_sheet'

/** A section with its content, before empty ones are dropped and the rest numbered. */
interface Built {
	section: DocumentTemplateSection
	blocks: Block[]
	children: Built[]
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
	return blocks.map((block) =>
		block.type === 'section'
			? { ...block, level: 3 as const, toc: false, blocks: nested(block.blocks) }
			: block,
	)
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
	if (!inScope(id, context.scope)) {
		return Result.err(new Error('Tenant is outside your tenant scope'))
	}
	const sections = selectChapters(template.value.sections, options.chapters)
	const now = new Date()
	const author = await authorName(context.user)
	const [texts, data] = await Promise.all([
		listDocumentTexts(id, template.value.id),
		loadTenantData(tenant.value, template.value.id, sections, options, {
			context,
			author,
			now,
		}),
	])
	if (Result.isError(texts)) {
		return texts
	}
	if (Result.isError(data)) {
		return data
	}
	const { site, needs } = data.value
	const stored = new Map(texts.value.map((row) => [row.section, row]))
	const values: Record<DocumentToken, string> = {
		...tenantTokenValues(tenant.value, NONE),
		'document.title': template.value.name,
		author,
		today: formatDate(now),
	}

	const issues: DocumentIssue[] = []
	const built: Built[] = []
	for (const section of sections) {
		const blocks: Block[] = []
		const name = section.heading
		let body = ''
		if (section.text === 'tenant') {
			const row = stored.get(section.key)
			body = row?.body ?? ''
			const status = sectionTextStatus(body, row?.reviewed_at ?? null, now)
			if (status.missing) {
				issues.push(issue('document.issue.noText', { section: name }))
			}
			if (row && status.due) {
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
			if (open > 0) {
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
		for (const block of section.blocks) {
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
	const numbered = template.value.numbered
	const heading = (text: string, number: string): string =>
		numbered ? `${number} ${text}` : text
	const body: Block[] = chapters.map(
		(chapter, index): Block => ({
			type: 'section',
			heading: heading(chapter.section.heading, `${index + 1}`),
			level: 1,
			toc: true,
			// The first one starts a page after the cover and contents.
			break_before: index === 0 ? template.value.cover : template.value.page_breaks,
			blocks: [
				...chapter.blocks,
				...chapter.children.map(
					(child, childIndex): Block => ({
						type: 'section',
						heading: heading(child.section.heading, `${index + 1}.${childIndex + 1}`),
						level: 2,
						toc: true,
						blocks: nested(child.blocks),
					}),
				),
			],
		}),
	)

	const title = template.value.name
	const subject = site?.site.name ?? tenant.value.name
	const month = needs.period ? periodLabel(options.period) : null
	return Result.ok({
		kind: 'template_doc',
		title,
		subject: [subject, month].filter(Boolean).join(' – '),
		generated_at: now.getTime(),
		orientation: 'portrait',
		header: {
			tenant_name: tenant.value.name,
			site_name: site?.site.name ?? null,
			tenant_id: tenant.value.id,
		},
		blocks: [
			...(template.value.cover
				? [
						{
							type: 'cover' as const,
							title,
							subject,
							items: [
								{ label: key('document.customer'), value: tenant.value.name },
								{
									label: key('document.customerNumber'),
									value: values['tenant.customer_number'],
								},
								...(site
									? [{ label: key('entity.site.one'), value: site.site.name }]
									: []),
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
			...(template.value.toc && body.length > 0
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
