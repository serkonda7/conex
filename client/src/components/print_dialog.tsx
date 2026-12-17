/** Options of a printable document; opens its print page in a new tab. */
import { IconPrinter } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { DocumentKind } from 'shared/src/documents'
import { createSignal, type JSX, onMount, Show } from 'solid-js'
import { download_document_pdf, fetch_pdf_available } from '../api/documents'
import { t } from '../i18n'
import { InlineError } from './feedback'
import { IconLabel } from './icon_label'
import { Modal } from './modal'
import { MspReportFields } from './msp_report_fields'
import { SiteDocFields } from './site_doc_fields'

/** Header button that opens a {@link PrintDialog}. */
export function ExportButton(props: { onClick: () => void }): JSX.Element {
	return (
		<button type="button" onClick={() => props.onClick()}>
			<IconLabel icon={IconPrinter}>{t('print.action')}</IconLabel>
		</button>
	)
}

interface PrintDialogProps {
	kind: DocumentKind
	id: number
	/** Name of the documented object, for the title. */
	name: string
	/** Fixed options of the document, e.g. the template of a `template_doc`. */
	query?: Record<string, string>
	on_close: () => void
}

/** Kinds the dialog has options for; the others open their print page directly. */
const KINDS_WITH_OPTIONS: ReadonlySet<DocumentKind> = new Set(['site_doc', 'msp_report'])

function openPrintPage(kind: DocumentKind, id: number, query: URLSearchParams): void {
	window.open(`/print/${kind}/${id}?${query}`, '_blank', 'noopener')
}

/** The document's options, or straight to its print page when it has none. */
export function PrintDialog(props: PrintDialogProps): JSX.Element {
	if (KINDS_WITH_OPTIONS.has(props.kind)) {
		return <OptionsDialog {...props} />
	}
	onMount(() => {
		openPrintPage(props.kind, props.id, new URLSearchParams(props.query))
		props.on_close()
	})
	return null
}

function OptionsDialog(props: PrintDialogProps): JSX.Element {
	// The kind's own options; no language: documents are always German.
	const [extra, setExtra] = createSignal<Record<string, string>>({})
	const [pdfAvailable, setPdfAvailable] = createSignal(false)
	const [creating, setCreating] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	onMount(async () => setPdfAvailable(await fetch_pdf_available()))
	const options = (): URLSearchParams => new URLSearchParams({ ...props.query, ...extra() })
	async function downloadPdf(): Promise<void> {
		setError(null)
		setCreating(true)
		const result = await download_document_pdf(
			props.kind,
			props.id,
			Object.fromEntries(options()),
		)
		setCreating(false)
		if (Result.isError(result)) {
			setError(result.error.message)
			return
		}
		props.on_close()
	}
	function open(): void {
		openPrintPage(props.kind, props.id, options())
		props.on_close()
	}
	return (
		<Modal title={t('print.title', { name: props.name })} on_close={props.on_close}>
			<form
				class="form-stacked"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					open()
				}}
			>
				<Show when={props.kind === 'site_doc'}>
					<SiteDocFields on_change={setExtra} />
				</Show>
				<Show when={props.kind === 'msp_report'}>
					<MspReportFields on_change={setExtra} />
				</Show>
				<InlineError message={error()} alert />
				<div class="modal-actions">
					<button type="submit" autofocus>
						{t('print.open')}
					</button>
					<Show when={pdfAvailable()}>
						<button
							type="button"
							disabled={creating()}
							onClick={() => void downloadPdf()}
						>
							{creating() ? t('print.creatingPdf') : t('print.downloadPdf')}
						</button>
					</Show>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		</Modal>
	)
}
