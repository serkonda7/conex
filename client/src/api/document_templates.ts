/**
 * Document template API wrappers (`server/src/db/document_templates.ts`):
 * the customer documents technicians define.
 */
import type { Result } from 'better-result'
import type { DocumentTemplateListRow, DocumentTemplateRow } from 'server/src/db/document_templates'
import type {
	DocumentTemplateCreate,
	DocumentTemplateListQuery,
	DocumentTemplateUpdate,
	Page,
} from 'shared/src/types'
import { by_id, client, failed, getPage, paging, to_query, to_result } from './client'

export type { DocumentTemplateListRow, DocumentTemplateRow }
export type DocumentTemplateSort = DocumentTemplateListQuery['sort']

export async function fetch_document_templates(
	filters?: Partial<DocumentTemplateListQuery>,
): Promise<Result<Page<DocumentTemplateListRow>, Error>> {
	return getPage<DocumentTemplateListRow>(
		client['document-templates'].$get({
			query: to_query({
				...paging(filters),
				sort: filters?.sort ?? 'name',
				order: filters?.order ?? 'asc',
			}),
		}),
		failed.list('noun.documentTemplate'),
	)
}

/** Every template, by name: for pickers and menus. */
export function fetch_all_document_templates(): Promise<
	Result<Page<DocumentTemplateListRow>, Error>
> {
	return fetch_document_templates({ limit: 200 })
}

export async function fetch_document_template(
	id: number,
): Promise<Result<DocumentTemplateRow, Error>> {
	const res = await client['document-templates'][':id'].$get(by_id(id))
	return to_result<DocumentTemplateRow>(res, failed.load('noun.documentTemplate'))
}

export async function create_document_template(
	input: DocumentTemplateCreate,
): Promise<Result<DocumentTemplateRow, Error>> {
	const res = await client['document-templates'].$post({ json: input })
	return to_result<DocumentTemplateRow>(res, failed.create('noun.documentTemplate'))
}

export async function update_document_template(
	id: number,
	patch: DocumentTemplateUpdate,
): Promise<Result<DocumentTemplateRow, Error>> {
	const res = await client['document-templates'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<DocumentTemplateRow>(res, failed.update('noun.documentTemplate'))
}

export async function delete_document_template(id: number): Promise<Result<unknown, Error>> {
	const res = await client['document-templates'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.documentTemplate'))
}
