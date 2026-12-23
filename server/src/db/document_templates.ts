/**
 * Document templates (`document_templates`): customer documents technicians
 * define in the app, each an ordered list of sections. Global catalog data:
 * readable by every authenticated user, written by global editors.
 */
import { Result } from 'better-result'
import { asc, eq, sql } from 'drizzle-orm'
import type { DocumentTemplateCreate, DocumentTemplateUpdate } from 'shared/src/schemas'
import { document_templates, document_texts } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { DuplicateError } from './errors'
import type { ListParams, Page } from './list'
import {
	checkNoDependents,
	findById,
	insertedId,
	isPatchEmpty,
	isTaken,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	tryWrite,
} from './list'

export type DocumentTemplateRow = typeof document_templates.$inferSelect
export type DocumentTemplateListRow = DocumentTemplateRow & {
	section_count: number
	/** Customers with at least one written text. */
	tenant_count: number
}

const NAME_IN_USE = 'Document template name is already in use'

export interface DocumentTemplateListParams extends ListParams {
	sort: 'name' | 'description'
	order: 'asc' | 'desc'
}

export async function listDocumentTemplates(
	params: DocumentTemplateListParams,
): Promise<Page<DocumentTemplateListRow>> {
	const orderColumn =
		params.sort === 'description' ? document_templates.description : document_templates.name
	return await pageRows(
		document_templates,
		searchCondition(params.search, [document_templates.name, document_templates.description]),
		[
			orderOf(orderColumn, params.order),
			asc(document_templates.name),
			asc(document_templates.id),
		],
		params,
		{
			section_count: sql<number>`jsonb_array_length(${document_templates.sections})`.mapWith(
				Number,
			),
			tenant_count:
				sql<number>`(SELECT count(DISTINCT ${document_texts.tenant_id}) FROM ${document_texts} WHERE ${document_texts.template_id} = ${document_templates.id})`.mapWith(
					Number,
				),
		},
	)
}

export function getDocumentTemplate(id: number): Promise<Result<DocumentTemplateRow, Error>> {
	return findById(document_templates, id, 'Document template not found')
}

export async function createDocumentTemplate(
	input: DocumentTemplateCreate,
): Promise<Result<DocumentTemplateRow, Error>> {
	if (await isTaken(document_templates, eq(document_templates.name, input.name))) {
		return Result.err(new DuplicateError(NAME_IN_USE))
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb()
					.insert(document_templates)
					.values({
						name: input.name,
						description: input.description ?? null,
						cover: input.cover,
						toc: input.toc,
						numbered: input.numbered,
						page_breaks: input.page_breaks,
						landscape: input.landscape,
						sections: input.sections,
					})
					.returning({ id: document_templates.id }),
			),
		NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('document_template', await getDocumentTemplate(id.value))
}

export async function updateDocumentTemplate(
	id: number,
	input: DocumentTemplateUpdate,
): Promise<Result<DocumentTemplateRow, Error>> {
	const current = await getDocumentTemplate(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(document_templates, eq(document_templates.name, input.name), id))
	) {
		return Result.err(new DuplicateError(NAME_IN_USE))
	}
	const patch = pickDefined(input, [
		'name',
		'description',
		'cover',
		'toc',
		'numbered',
		'page_breaks',
		'landscape',
		'sections',
	])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() =>
				getDb().update(document_templates).set(patch).where(eq(document_templates.id, id)),
			NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('document_template', current.value, await getDocumentTemplate(id))
}

/** Refused while customers have texts for it: those would go with it. */
export async function deleteDocumentTemplate(
	id: number,
): Promise<Result<DocumentTemplateRow, Error>> {
	const current = await getDocumentTemplate(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			document_texts,
			eq(document_texts.template_id, id),
			'Customers have texts for this template; empty them on the text modules page first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() =>
		getDb().delete(document_templates).where(eq(document_templates.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('document_template', current.value)
}
