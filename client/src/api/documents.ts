/** Documents API: the models the print pages render. */
import { Result } from 'better-result'
import type { DocumentKind, DocumentModel } from 'shared/src/documents'
import type { DocumentPreviewInput } from 'shared/src/schemas'
import { t } from '../i18n'
import { by_id, client, to_result } from './client'

export async function fetch_document(
	kind: DocumentKind,
	id: number,
	/** The kind's own options. */
	query: Record<string, string>,
): Promise<Result<DocumentModel, Error>> {
	const res = await client.documents[':kind'][':id'].$get({
		param: { kind, id: String(id) },
		query,
	})
	return to_result<DocumentModel>(res, t('api.loadDocumentFailed'))
}

/** The document of a template for `tenantId`, built from unsaved work. */
export async function preview_document(
	tenantId: number,
	input: DocumentPreviewInput,
): Promise<Result<DocumentModel, Error>> {
	// Runs in the background while the user types: a lost connection is no rejection.
	const sent = await Result.tryPromise({
		try: async () =>
			await client.documents.template_doc[':id'].preview.$post({
				...by_id(tenantId),
				json: input,
			}),
		catch: () => new Error(t('api.loadDocumentFailed')),
	})
	return Result.isError(sent)
		? sent
		: to_result<DocumentModel>(sent.value, t('api.loadDocumentFailed'))
}

/** Whether the server is set up to create PDFs. */
export async function fetch_pdf_available(): Promise<boolean> {
	const res = await client.documents['pdf-available'].$get()
	const result = await to_result<{ available: boolean }>(res, t('api.loadDocumentFailed'))
	return Result.isOk(result) && result.value.available
}

/** Creates the PDF on the server and saves it as a download. */
export async function download_document_pdf(
	kind: DocumentKind,
	id: number,
	/** The kind's own options. */
	query: Record<string, string>,
): Promise<Result<void, Error>> {
	// A long render may lose its connection (proxy timeout): an error, not a rejection.
	const fetched = await Result.tryPromise({
		try: async () => {
			const res = await client.documents[':kind'][':id'].pdf.$get({
				param: { kind, id: String(id) },
				query,
			})
			return res.ok ? { res, blob: await res.blob() } : { res, blob: null }
		},
		catch: () => new Error(t('api.createPdfFailed')),
	})
	if (Result.isError(fetched)) {
		return fetched
	}
	const { res, blob } = fetched.value
	if (blob === null) {
		return to_result<void>(res, t('api.createPdfFailed'))
	}
	const encoded = res.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/)?.[1]
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = encoded ? decodeURIComponent(encoded) : `${kind}.pdf`
	link.click()
	// The browser reads the blob after the click returns.
	setTimeout(() => URL.revokeObjectURL(url), 60_000)
	return Result.ok(undefined)
}
