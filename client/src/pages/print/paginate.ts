/** Splits a rendered document into pages with Paged.js (loaded on demand). */
import { Result } from 'better-result'
import printCss from '../../css/print.css?inline'

declare global {
	interface Window {
		/** Set once the pages are laid out; a headless browser waits for it. */
		PagedReady?: boolean
	}
}

export interface PageSetup {
	orientation: 'portrait' | 'landscape'
	/** Localized words of the "Page X of Y" footer. */
	page: string
	of: string
}

let tableHeadersRegistered: Promise<void> | undefined

/** Paged.js has no repeating table headers: copy them onto continued tables. */
function registerTableHeaders(): Promise<void> {
	tableHeadersRegistered ??= import('pagedjs').then(({ Handler, registerHandlers }) => {
		registerHandlers(
			class extends Handler {
				renderNode(clone: Node): void {
					// The first row laid out on a page rebuilds its table above it.
					if (!(clone instanceof HTMLTableRowElement)) {
						return
					}
					const table = clone.closest('table')
					if (!table?.dataset.splitFrom || table.querySelector('thead')) {
						return
					}
					const head = this.chunker.source.querySelector(
						`[data-ref="${table.dataset.ref}"] > thead`,
					)
					if (head) {
						table.prepend(head.cloneNode(true))
					}
				}
			},
		)
	})
	return tableHeadersRegistered
}

/** The `@page` rules that differ per document. */
function documentCss({ orientation, page, of }: PageSetup): string {
	// Not `string-set`: Paged.js cannot join its strings with counters.
	const counter = `${JSON.stringify(`${page} `)} counter(page) ${JSON.stringify(` ${of} `)} counter(pages)`
	const size = orientation === 'landscape' ? 'size: A4 landscape;' : ''
	return `\n@page { ${size} @bottom-right { content: ${counter}; font-size: 8pt; color: #5c6066; } }`
}

/** Lays `source` out into `target`; the returned function removes the pages again. */
export async function paginate(
	source: HTMLElement,
	target: HTMLElement,
	setup: PageSetup,
): Promise<Result<() => void, Error>> {
	return Result.tryPromise({
		try: async () => {
			const { Previewer } = await import('pagedjs')
			await registerTableHeaders()
			await document.fonts.ready
			// Logos and plans take their room only once loaded; SVG `<image>`s
			// (plan underlays) are loaded through an `Image` with the same URL.
			await Promise.allSettled([
				...Array.from(source.querySelectorAll('img'), (image) => image.decode()),
				...Array.from(source.querySelectorAll('image'), (image) => {
					const preload = new Image()
					preload.src = image.getAttribute('href') ?? ''
					return preload.decode()
				}),
			])
			const template = document.createElement('template')
			template.innerHTML = source.innerHTML
			const previewer = new Previewer()
			await previewer.preview(
				template.content,
				[{ [window.location.href]: printCss + documentCss(setup) }],
				target,
			)
			window.PagedReady = true
			document.body.dataset.printReady = 'true'
			return (): void => {
				previewer.chunker.destroy()
				previewer.polisher.destroy()
				target.replaceChildren()
				delete window.PagedReady
				delete document.body.dataset.printReady
			}
		},
		catch: (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause))),
	})
}
