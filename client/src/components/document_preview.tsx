/**
 * Live preview beside a document editor: the printed pages of the unsaved
 * work, updated shortly after each change. The section worked on is scrolled
 * into view; a click on a page goes to its section in the editor.
 */
import { Result } from 'better-result'
import { type DocumentTemplateSection, templateNeeds } from 'shared/src/documents'
import type { DocumentPreviewInput } from 'shared/src/schemas'
import {
	createEffect,
	createMemo,
	createSignal,
	type JSX,
	on,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { preview_document } from '../api/documents'
import { t, tp } from '../i18n'
import {
	type FromPreview,
	LIVE_PREVIEW_PATH,
	listen_preview,
	send_preview,
	type ToPreview,
} from '../lib/live_preview'
import { DocumentTargetFields, useDocumentTarget } from './document_target'
import { InlineError } from './feedback'

/** Pause in typing after which the preview updates. */
const UPDATE_DELAY_MS = 700
/** An A4 page with its margin, until the first pages report their width. */
const DEFAULT_WIDTH = 826

export type DocumentPreviewSource = DocumentPreviewInput['source']

export function DocumentPreview(props: {
	/** Prefix of the field ids. */
	id: string
	/** The sections shown, for what their data blocks need. */
	sections: readonly DocumentTemplateSection[]
	source: DocumentPreviewSource
	/** The documented tenant; picked here without. */
	tenantId?: number
	/** Key of the section worked on. */
	section: string | null
	onSelect: (section: string) => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const target = useDocumentTarget({
		needs: createMemo(() => templateNeeds(props.sections)),
		tenantId: props.tenantId,
		firstSite: true,
		onError: setError,
	})
	/** What to preview, as JSON: only a different one updates the pages. */
	const request = createMemo((): string | null => {
		const tenant = target.complete()
		const input: DocumentPreviewInput = { options: target.options(), source: props.source }
		return tenant === null ? null : JSON.stringify({ tenant, input })
	})

	let frame: HTMLIFrameElement | undefined
	const [pages, setPages] = createSignal<number | null>(null)
	const [updating, setUpdating] = createSignal(false)
	const send = (message: ToPreview): void => send_preview(frame?.contentWindow, message)

	let timer: ReturnType<typeof setTimeout> | undefined
	let disposed = false
	let ready = false
	let loading = false
	/** Counts the changes; answers to older ones do not end the update. */
	let version = 0
	let latest: Extract<ToPreview, { type: 'render' }> | null = null
	/** Section the pages were last scrolled to, or clicked in. */
	let shown: string | null = null

	function show(section: string | null): void {
		if (ready && section !== null && section !== shown) {
			shown = section
			send({ type: 'show', section })
		}
	}

	/** One request at a time: a change during it is sent afterwards. */
	async function load(): Promise<void> {
		const wanted = request()
		if (wanted === null || loading) {
			return
		}
		const id = version
		const { tenant, input } = JSON.parse(wanted) as {
			tenant: number
			input: DocumentPreviewInput
		}
		loading = true
		const result = await preview_document(tenant, input)
		loading = false
		if (disposed) {
			return
		}
		if (id !== version) {
			schedule()
			return
		}
		if (Result.isError(result)) {
			setError(result.error.message)
			setUpdating(false)
			return
		}
		setError(null)
		latest = { type: 'render', id, model: result.value }
		if (ready) {
			send(latest)
		}
	}

	function schedule(delay = UPDATE_DELAY_MS): void {
		clearTimeout(timer)
		timer = setTimeout(() => void load(), delay)
	}

	createEffect(
		on(request, (wanted: string | null, before: string | null | undefined) => {
			version += 1
			setUpdating(wanted !== null)
			if (wanted !== null) {
				// The first pages need no pause in typing.
				schedule(before ? UPDATE_DELAY_MS : 0)
			}
		}),
	)
	createEffect(() => show(props.section))

	function receive(message: FromPreview): void {
		switch (message.type) {
			case 'ready':
				// Also after the page changed to the document language.
				ready = true
				if (latest) {
					send(latest)
				}
				show(props.section)
				break
			case 'rendered':
				setPages(message.pages)
				setPageWidth(message.width)
				setUpdating((busy: boolean) => busy && message.id !== version)
				break
			case 'failed':
				setError(`${t('print.failed')}: ${message.message}`)
				setUpdating((busy: boolean) => busy && message.id !== version)
				break
			case 'select':
				// Already in view: focusing the section must not scroll the pages.
				shown = message.section
				props.onSelect(message.section)
				break
		}
	}

	// The frame is as wide as a page and scaled to the pane.
	const [pageWidth, setPageWidth] = createSignal(DEFAULT_WIDTH)
	const [pane, setPane] = createSignal({ width: DEFAULT_WIDTH, height: 0 })
	const scale = (): number => Math.min(1, pane().width / pageWidth())
	let view: HTMLDivElement | undefined
	onMount(() => {
		onCleanup(listen_preview<FromPreview>(() => frame?.contentWindow, receive))
		if (!view) {
			return
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry && entry.contentRect.width > 0) {
				setPane({ width: entry.contentRect.width, height: entry.contentRect.height })
			}
		})
		observer.observe(view)
		onCleanup(() => observer.disconnect())
	})
	onCleanup(() => {
		disposed = true
		clearTimeout(timer)
	})

	/** A proxy that forbids frames (`X-Frame-Options: DENY`) leaves a foreign page here. */
	function checkFrame(): void {
		if (!frame?.contentDocument) {
			setError(t('docPreview.blocked'))
			setUpdating(false)
		}
	}

	return (
		<section class="document-preview" aria-label={t('docPreview.title')}>
			<div class="document-preview-bar">
				<DocumentTargetFields id={props.id} target={target} />
				<span class="document-preview-status" role="status">
					<Show when={!updating()} fallback={t('docPreview.updating')}>
						<Show when={pages()}>
							{(count: () => number) => tp('docPreview.pages', count())}
						</Show>
					</Show>
				</span>
			</div>
			<InlineError message={error()} />
			<div class="document-preview-view" ref={view}>
				<iframe
					ref={frame}
					src={LIVE_PREVIEW_PATH}
					title={t('docPreview.title')}
					onLoad={checkFrame}
					style={{
						width: `${pane().width / scale()}px`,
						height: `${pane().height / scale()}px`,
						transform: `scale(${scale()})`,
					}}
				/>
			</div>
		</section>
	)
}
