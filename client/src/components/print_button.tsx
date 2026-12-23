/** Opens print pages of documents in a new tab. */
import type { DocumentKind } from 'shared/src/documents'

export function openPrintPage(
	kind: DocumentKind,
	id: number,
	/** The kind's own options. */
	query: Record<string, string> = {},
): void {
	const search = new URLSearchParams(query).toString()
	window.open(`/print/${kind}/${id}${search ? `?${search}` : ''}`, '_blank', 'noopener')
}
