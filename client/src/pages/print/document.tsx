/**
 * /print/:kind/:id?… — a document without the app shell: fetches the
 * model, renders its blocks, lays them out into pages and offers printing.
 */
import { IconAlertTriangle, IconDownload, IconInfoCircle, IconPrinter } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_KINDS,
	DOCUMENT_LANGUAGE,
	type DocumentIssue,
	type DocumentKind,
	type DocumentModel,
} from 'shared/src/documents'
import { createEffect, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js'
import { download_document_pdf, fetch_document, fetch_pdf_available } from '../../api/documents'
import { InlineError, Loading } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { locale, setLocale, t, tp } from '../../i18n'
import { parseId, routeSegments } from '../../lib/router'
import { BlockView } from './blocks/block'
import { DocumentContext, documentContext } from './context'
import { DocumentLogos } from './logos'
import { paginate } from './paginate'
import { documentText } from './text'
import '../../css/print_screen.css'

export function PrintPage(props: { routePath: string }): JSX.Element {
	let source: HTMLDivElement | undefined
	let target: HTMLDivElement | undefined
	let disposePages: (() => void) | undefined
	let disposed = false
	const [model, setModel] = createSignal<DocumentModel | null>(null)
	const [ready, setReady] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)

	const [pdfAvailable, setPdfAvailable] = createSignal(false)
	const [creatingPdf, setCreatingPdf] = createSignal(false)
	const [pdfError, setPdfError] = createSignal<string | null>(null)

	async function downloadPdf(): Promise<void> {
		const [, rawKind, rawId] = routeSegments(props.routePath)
		const kind = DOCUMENT_KINDS.find((k: DocumentKind) => k === rawKind)
		const id = parseId(rawId)
		if (kind === undefined || id === null) {
			return
		}
		setPdfError(null)
		setCreatingPdf(true)
		const query = new URL(props.routePath, window.location.origin).searchParams
		const result = await download_document_pdf(kind, id, Object.fromEntries(query))
		setCreatingPdf(false)
		if (Result.isError(result)) {
			setPdfError(result.error.message)
		}
	}

	// The server's headless browser gives up at once on a failed page.
	createEffect(() => {
		const message = error()
		if (message === null) {
			delete document.body.dataset.printError
		} else {
			document.body.dataset.printError = message
		}
	})

	async function load(): Promise<void> {
		const [, rawKind, rawId] = routeSegments(props.routePath)
		const kind = DOCUMENT_KINDS.find((k: DocumentKind) => k === rawKind)
		const id = parseId(rawId)
		if (kind === undefined || id === null) {
			setError(t('print.notFound'))
			return
		}
		if (locale() !== DOCUMENT_LANGUAGE) {
			// Remounts the page in German, the only document language.
			await setLocale(DOCUMENT_LANGUAGE, { persist: false })
			// A dictionary that failed to load keeps the old locale (no remount).
			if (!disposed && locale() !== DOCUMENT_LANGUAGE) {
				setError(t('print.failed'))
			}
			return
		}
		// The kind's options are the query as it is.
		const query = new URL(props.routePath, window.location.origin).searchParams
		const result = await fetch_document(kind, id, Object.fromEntries(query))
		if (disposed) {
			return
		}
		if (Result.isError(result)) {
			setError(result.error.message)
			return
		}
		setModel(result.value)
		document.title = `${documentText(result.value.title)} ${result.value.subject}`
		if (!source || !target) {
			return
		}
		const pages = await paginate(source, target, {
			orientation: result.value.orientation,
			page: t('print.page'),
			of: t('print.of'),
		})
		if (Result.isError(pages)) {
			setError(`${t('print.failed')}: ${pages.error.message}`)
			return
		}
		if (disposed) {
			pages.value()
			return
		}
		disposePages = pages.value
		setReady(true)
	}

	onMount(() => {
		void load()
		void fetch_pdf_available().then(setPdfAvailable)
	})
	onCleanup(() => {
		delete document.body.dataset.printError
		disposed = true
		disposePages?.()
	})

	return (
		<main class="print-root" id="main">
			<div class="print-toolbar">
				<button type="button" disabled={!ready()} onClick={() => window.print()}>
					<IconLabel icon={IconPrinter}>{t('print.print')}</IconLabel>
				</button>
				<Show when={pdfAvailable()}>
					<button
						type="button"
						disabled={!ready() || creatingPdf()}
						onClick={() => void downloadPdf()}
					>
						<IconLabel icon={IconDownload}>
							{creatingPdf() ? t('print.creatingPdf') : t('print.downloadPdf')}
						</IconLabel>
					</button>
				</Show>
				<Show when={!ready() && !error()}>
					<Loading message={t('print.preparing')} />
				</Show>
				<InlineError message={error()} />
				<InlineError message={pdfError()} alert />
			</div>
			<Show when={model()?.issues?.length}>
				<Issues issues={model()?.issues ?? []} />
			</Show>
			{/* Rendered here, then copied into pages by Paged.js. */}
			<div class="print-source" ref={source} hidden>
				<Show when={model()}>
					{(doc: () => DocumentModel) => <DocumentContent model={doc()} />}
				</Show>
			</div>
			<div class="print-pages" ref={target} />
		</main>
	)
}

/** The readiness check: what is missing or outdated. Shown above the pages, never printed. */
export function Issues(props: {
	issues: DocumentIssue[]
	/** Starts closed, also with warnings. */
	closed?: boolean
}): JSX.Element {
	const warnings = (): number =>
		props.issues.filter((issue: DocumentIssue) => issue.tone === 'warning').length
	return (
		<details class="print-issues" open={warnings() > 0 && props.closed !== true}>
			<summary>{tp('print.issues', props.issues.length)}</summary>
			<ul>
				<For each={props.issues}>
					{(issue: DocumentIssue) => (
						<li classList={{ 'print-issue-warning': issue.tone === 'warning' }}>
							<IconLabel
								icon={issue.tone === 'warning' ? IconAlertTriangle : IconInfoCircle}
							>
								{documentText(issue.text)}
							</IconLabel>
						</li>
					)}
				</For>
			</ul>
		</details>
	)
}

export function DocumentContent(props: { model: DocumentModel }): JSX.Element {
	const header = (): string =>
		[props.model.header.tenant_name, props.model.header.site_name].filter(Boolean).join(' · ')
	const title = (): string => `${documentText(props.model.title)} ${props.model.subject}`
	const date = (): string => new Date(props.model.generated_at).toLocaleDateString(locale())
	const cover = (): Block | undefined =>
		props.model.blocks[0]?.type === 'cover' ? props.model.blocks[0] : undefined
	return (
		<DocumentContext.Provider value={documentContext(props.model)}>
			<div class="print-document">
				{/* A cover comes first: anything before it would take a page of its own. */}
				<Show when={cover()}>{(block: () => Block) => <BlockView block={block()} />}</Show>
				<DocumentLogos class="print-logos" />
				<div class="print-strings">
					<span class="print-header-left">{header()}</span>
					<span class="print-header-right">{title()}</span>
					<span class="print-footer-left">{date()}</span>
				</div>
				<Show when={!cover()}>
					<h1>{title()}</h1>
				</Show>
				<For each={cover() ? props.model.blocks.slice(1) : props.model.blocks}>
					{(block: Block) => <BlockView block={block} />}
				</For>
			</div>
		</DocumentContext.Provider>
	)
}
