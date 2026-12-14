/** Options of a printable document; opens its print page in a new tab. */
import { Result } from 'better-result'
import type { DocumentKind } from 'shared/src/documents'
import { createSignal, type JSX, onMount, Show } from 'solid-js'
import { download_document_pdf, fetch_pdf_available } from '../api/documents'
import { type Locale, locale, localeOptions, t } from '../i18n'
import { InlineError } from './feedback'
import { SelectField } from './form'
import { Modal } from './modal'
import { MspReportFields } from './msp_report_fields'
import { SiteDocFields } from './site_doc_fields'

export function PrintDialog(props: {
	kind: DocumentKind
	id: number
	/** Name of the documented object, for the title. */
	name: string
	on_close: () => void
}): JSX.Element {
	const [language, setLanguage] = createSignal<Locale>(locale())
	// The options of the kind beyond the language.
	const [extra, setExtra] = createSignal<Record<string, string>>({})
	const [pdfAvailable, setPdfAvailable] = createSignal(false)
	const [creating, setCreating] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	onMount(async () => setPdfAvailable(await fetch_pdf_available()))
	const options = (): URLSearchParams => new URLSearchParams({ lang: language(), ...extra() })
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
		const query = options()
		window.open(`/print/${props.kind}/${props.id}?${query}`, '_blank', 'noopener')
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
				<SelectField
					id="print-language"
					label={t('print.language')}
					value={language()}
					onChange={(value: string) => setLanguage(value as Locale)}
					options={localeOptions()}
				/>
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
