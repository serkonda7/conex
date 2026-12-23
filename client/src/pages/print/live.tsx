/**
 * /print/live — the pages of a document that is being edited, embedded by
 * `components/document_preview.tsx`. It has a window of its own because
 * Paged.js styles are global and documents are always German. The shown pages
 * stay until the next ones are laid out.
 */
import { Result } from 'better-result'
import { DOCUMENT_LANGUAGE, type DocumentModel } from 'shared/src/documents'
import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js'
import { locale, setLocale, t } from '../../i18n'
import {
	type FromPreview,
	listen_preview,
	send_preview,
	type ToPreview,
} from '../../lib/live_preview'
import { DocumentContent, Issues } from './document'
import { paginate } from './paginate'
import '../../css/print_screen.css'

type Render = Extract<ToPreview, { type: 'render' }>

/** Room beside the widest page, px. */
const PAGE_MARGIN = 32

const send = (message: FromPreview): void => send_preview(window.parent, message)

export function LivePreviewPage(): JSX.Element {
	let source: HTMLDivElement | undefined
	let host: HTMLDivElement | undefined
	let disposed = false
	const [model, setModel] = createSignal<DocumentModel | null>(null)
	/** The latest document not laid out yet; older ones are skipped. */
	let next: Render | null = null
	let rendering = false
	let shown: { pages: HTMLElement; dispose: () => void } | null = null
	/** Section to scroll to once a rendered document has it. */
	let wanted: string | null = null

	function showSection(): void {
		if (wanted === null) {
			return
		}
		const section = shown?.pages.querySelector(`[data-section="${CSS.escape(wanted)}"]`)
		if (section) {
			wanted = null
			section.scrollIntoView({ block: 'start' })
		}
	}

	async function layOut({ id, model: document }: Render): Promise<void> {
		if (!source || !host) {
			return
		}
		setModel(document)
		const pages = window.document.createElement('div')
		pages.className = 'print-pages print-live-pending'
		host.append(pages)
		const result = await paginate(source, pages, {
			orientation: document.orientation,
			page: t('print.page'),
			of: t('print.of'),
		})
		if (Result.isError(result)) {
			pages.remove()
			send({ type: 'failed', id, message: result.error.message })
			return
		}
		if (disposed) {
			result.value()
			return
		}
		const scroll = window.scrollY
		pages.classList.remove('print-live-pending')
		shown?.dispose()
		shown?.pages.remove()
		shown = { pages, dispose: result.value }
		window.scrollTo({ top: scroll, behavior: 'instant' })
		showSection()
		const sheets = [...pages.querySelectorAll<HTMLElement>('.pagedjs_page')]
		send({
			type: 'rendered',
			id,
			pages: sheets.length,
			width: Math.max(0, ...sheets.map((sheet) => sheet.offsetWidth)) + PAGE_MARGIN,
		})
	}

	async function run(): Promise<void> {
		if (rendering) {
			return
		}
		rendering = true
		while (next !== null && !disposed) {
			const render: Render = next
			next = null
			await layOut(render)
		}
		rendering = false
	}

	/** Contents entries jump within the preview; everything else selects its section. */
	function handleClick(e: MouseEvent): void {
		if (!(e.target instanceof Element)) {
			return
		}
		const link = e.target.closest('a')
		if (link) {
			if (!link.getAttribute('href')?.startsWith('#')) {
				e.preventDefault()
			}
			return
		}
		const section = e.target.closest<HTMLElement>('[data-section]')?.dataset.section
		if (section !== undefined && window.getSelection()?.isCollapsed !== false) {
			send({ type: 'select', section })
		}
	}

	onMount(() => {
		if (locale() !== DOCUMENT_LANGUAGE) {
			// Remounts the page in German.
			void setLocale(DOCUMENT_LANGUAGE, { persist: false })
			return
		}
		onCleanup(
			listen_preview<ToPreview>(
				() => window.parent,
				(message) => {
					if (message.type === 'render') {
						next = message
						void run()
					} else {
						wanted = message.section
						showSection()
					}
				},
			),
		)
		send({ type: 'ready' })
	})
	onCleanup(() => {
		disposed = true
		shown?.dispose()
	})

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the editor's outline reaches the sections by keyboard
		<main class="print-root print-live" id="main" onClick={handleClick}>
			<Show when={model()?.issues?.length}>
				<Issues issues={model()?.issues ?? []} closed />
			</Show>
			<div class="print-source" ref={source} hidden>
				<Show when={model()} keyed>
					{(doc: DocumentModel) => <DocumentContent model={doc} />}
				</Show>
			</div>
			<div ref={host} />
		</main>
	)
}
