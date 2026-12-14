/**
 * Document text API wrappers (`server/src/db/document_texts.ts`): the
 * Markdown sections a tenant's printed documents are written with.
 */
import type { Result } from 'better-result'
import type { DocumentTextRow } from 'server/src/db/document_texts'
import type { DocumentTextKind, DocumentTextSection } from 'shared/src/documents'
import { t } from '../i18n'
import { client, to_result } from './client'

/** The stored section texts of a tenant for one document kind. */
export async function fetch_document_texts(
	tenantId: number,
	kind: DocumentTextKind,
): Promise<Result<DocumentTextRow[], Error>> {
	const res = await client.tenants[':id']['document-texts'].$get({
		param: { id: String(tenantId) },
		query: { kind },
	})
	return to_result<DocumentTextRow[]>(res, t('docText.loadFailed'))
}

/** Sets one section's Markdown; an empty body removes the section's text. */
export async function save_document_text(
	tenantId: number,
	kind: DocumentTextKind,
	section: DocumentTextSection,
	body: string,
): Promise<Result<DocumentTextRow | null, Error>> {
	const res = await client.tenants[':id']['document-texts'][':kind'][':section'].$put({
		param: { id: String(tenantId), kind, section },
		json: { body },
	})
	return to_result<DocumentTextRow | null>(res, t('docText.saveFailed'))
}
