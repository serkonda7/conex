/**
 * Messages between a page with a live document preview
 * (`components/document_preview.tsx`) and the pages it embeds
 * (`/print/live`, `pages/print/live.tsx`). Both are this app on one origin.
 */
import type { DocumentModel } from 'shared/src/documents'

export const LIVE_PREVIEW_PATH = '/print/live'

/** From the editor. Sections are named by their template key. */
export type ToPreview =
	| { type: 'render'; id: number; model: DocumentModel }
	/** Scrolls to a section. */
	| { type: 'show'; section: string }

export type FromPreview =
	/** Listening; the editor sends its document. */
	| { type: 'ready' }
	/** `width`: of the widest page with its margin, CSS px. */
	| { type: 'rendered'; id: number; pages: number; width: number }
	| { type: 'failed'; id: number; message: string }
	/** A section was clicked. */
	| { type: 'select'; section: string }

/** Listens to messages of `source`; returns the function that stops it. */
export function listen_preview<T>(
	source: () => Window | null | undefined,
	handle: (message: T) => void,
): () => void {
	const onMessage = (e: MessageEvent): void => {
		if (e.origin === window.location.origin && e.source !== null && e.source === source()) {
			handle(e.data as T)
		}
	}
	window.addEventListener('message', onMessage)
	return () => window.removeEventListener('message', onMessage)
}

export function send_preview<T extends ToPreview | FromPreview>(
	target: Window | null | undefined,
	message: T,
): void {
	target?.postMessage(message, window.location.origin)
}
