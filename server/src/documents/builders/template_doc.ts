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
	unknownTokens,
} from 'shared/src/documents'
import { getDocumentTemplate } from '../../db/document_templates'
import { listDocumentTexts } from '../../db/document_texts'
import { inScope } from '../../db/list'
import { getTenant } from '../../db/tenancy'
import { buildDataBlock, formatDate, issue, key, loadTenantData } from '../data_blocks'
import type { BuildContext } from '../registry'
import { NONE } from './rack_sheet'
import { authorName } from './site_doc'

/** A section with its content, before empty ones are dropped and the rest numbered. */
interface Built {
	section: DocumentTemplateSection
	blocks: Block[]
	children: Built[]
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
	const { sections } = template.value
	const [texts, author, data] = await Promise.all([
		listDocumentTexts(id, template.value.id),
		authorName(context.user),
		loadTenantData(tenant.value, template.value.id, sections, context),
	])
	if (Result.isError(texts)) {
		return texts
	}
	const now = new Date()
	const stored = new Map(texts.value.map((row) => [row.section, row]))
	const values: Record<DocumentToken, string> = {
		'tenant.name': tenant.value.name,
		'tenant.customer_number': tenant.value.customer_number?.trim() || NONE,
		'tenant.phone': tenant.value.phones.find((phone) => phone.type === 'phone')?.number ?? NONE,
		'tenant.email': tenant.value.emails[0]?.address ?? NONE,
		'tenant.website': tenant.value.website?.trim() || NONE,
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
			const output = await buildDataBlock(block, data)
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
			// Chapters follow each other: only the first starts a page.
			break_before: index === 0 && template.value.cover,
			blocks: [
				...chapter.blocks,
				...chapter.children.map(
					(child, childIndex): Block => ({
						type: 'section',
						heading: heading(child.section.heading, `${index + 1}.${childIndex + 1}`),
						level: 2,
						toc: true,
						blocks: child.blocks,
					}),
				),
			],
		}),
	)

	const title = template.value.name
	return Result.ok({
		kind: 'template_doc',
		title,
		subject: tenant.value.name,
		generated_at: now.getTime(),
		orientation: 'portrait',
		header: { tenant_name: tenant.value.name, site_name: null, tenant_id: tenant.value.id },
		blocks: [
			...(template.value.cover
				? [
						{
							type: 'cover' as const,
							title,
							subject: tenant.value.name,
							items: [
								{ label: key('document.customer'), value: tenant.value.name },
								{
									label: key('document.customerNumber'),
									value: values['tenant.customer_number'],
								},
								{ label: key('document.date'), value: values.today },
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
