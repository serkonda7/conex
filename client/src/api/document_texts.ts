/**
 * Document text API wrappers (`server/src/db/document_texts.ts`): the
 * per-customer section texts of the document templates.
 */
import type { Result } from 'better-result'
import type { DocumentTextRow } from 'server/src/db/document_texts'
import { t } from '../i18n'
import { client, to_result } from './client'

export type { DocumentTextRow }

/** The stored section texts of a tenant for one template. */
export async function fetch_document_texts(
	tenantId: number,
	templateId: number,
): Promise<Result<DocumentTextRow[], Error>> {
	const res = await client.tenants[':id']['document-texts'].$get({
		param: { id: String(tenantId) },
		query: { template: String(templateId) },
	})
	return to_result<DocumentTextRow[]>(res, t('docText.loadFailed'))
}

/**
 * Sets one section's Markdown; an empty body removes the section's text. Fails
 * with status 409 when the stored body is no longer `base`.
 */
export async function save_document_text(
	tenantId: number,
	templateId: number,
	section: string,
	body: string,
	base: string,
): Promise<Result<DocumentTextRow | null, Error>> {
	const res = await client.tenants[':id']['document-texts'][':template'][':section'].$put({
		param: { id: String(tenantId), template: String(templateId), section },
		json: { body, base },
	})
	return to_result<DocumentTextRow | null>(res, t('docText.saveFailed'))
}

/** Confirms a stored text is still correct: resets its review date. */
export async function review_document_text(
	tenantId: number,
	templateId: number,
	section: string,
): Promise<Result<DocumentTextRow, Error>> {
	const res = await client.tenants[':id']['document-texts'][':template'][':section'].review.$post(
		{ param: { id: String(tenantId), template: String(templateId), section } },
	)
	return to_result<DocumentTextRow>(res, t('docText.saveFailed'))
}
