/**
 * Export of a document template: asks for what its data blocks need (site,
 * rack, month, …) and opens the print page in a new tab, or downloads the PDF.
 */
import { IconPrinter } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	CHANGES_DEFAULT_DAYS,
	type DocumentObjectKind,
	type DocumentTemplateNeeds,
	type DocumentTemplateSection,
	ELEVATION_OPTIONS,
	templateNeeds,
} from 'shared/src/documents'
import { createMemo, createSignal, type JSX, onMount, Show } from 'solid-js'
import { fetch_all_document_templates } from '../api/document_templates'
import { download_document_pdf, fetch_pdf_available } from '../api/documents'
import { type MessageKey, t } from '../i18n'
import { createRowsFor } from '../lib/resource'
import { can } from '../lib/session'
import type { DetailDropdown } from './detail_page'
import { DocumentTargetFields, useDocumentTarget } from './document_target'
import { InlineError } from './feedback'
import { MultiSelectField, SelectField, TextField } from './form'
import { Modal } from './modal'
import { openPrintPage } from './print_button'

export interface ExportTemplate {
	id: number
	name: string
	sections: readonly DocumentTemplateSection[]
}

const ELEVATION_LABELS: Record<(typeof ELEVATION_OPTIONS)[number], MessageKey> = {
	both: 'document.elevationsBoth',
	front: 'document.elevationsFront',
}

/** The "Export" menu of a detail page, one entry per template. */
export function exportDropdown<T extends ExportTemplate>(
	templates: readonly T[],
	onSelect: (template: T) => void,
): DetailDropdown {
	return {
		key: 'export',
		label: t('print.action'),
		icon: IconPrinter,
		actions: templates.map((template: T) => ({
			label: template.name,
			icon: IconPrinter,
			onSelect: () => onSelect(template),
		})),
	}
}

interface DocumentExportDialogProps {
	template: ExportTemplate
	/** The documented tenant; picked in the dialog without. */
	tenantId?: number
	/** The documented site, for templates about one; picked in the dialog without. */
	siteId?: number
	/** The documented rack, room or patch panel, for templates about one; picked in the dialog without. */
	objectId?: number
	/** Name of the documented object, for the title. */
	subject?: string
	on_close: () => void
}

/** The options of the export, or straight to the print page when it has none. */
export function DocumentExportDialog(props: DocumentExportDialogProps): JSX.Element {
	const needs = templateNeeds(props.template.sections)
	const picksObject = needs.object !== null && props.objectId === undefined
	if (props.tenantId === undefined || needs.site || needs.period || picksObject) {
		return <OptionsDialog {...props} needs={needs} />
	}
	onMount(() => {
		if (props.tenantId !== undefined) {
			openPrintPage('template_doc', props.tenantId, {
				template: String(props.template.id),
				...(props.objectId === undefined ? {} : { object: String(props.objectId) }),
			})
		}
		props.on_close()
	})
	return null
}

// Module-level loader: its identity keys the query cache.
const fetch_templates = (
	_kind: DocumentObjectKind,
): ReturnType<typeof fetch_all_document_templates> => fetch_all_document_templates()

/** The "Export" menu of a rack, room or patch panel with the templates about its kind. */
export function useObjectExport(opts: {
	/** Null while the page's object is none of them. */
	kind: () => DocumentObjectKind | null
	id: number
	/** The object's tenant, else that of its site; no menu without. */
	tenantId: () => number | null | undefined
	name: () => string | undefined
}): { dropdowns: () => DetailDropdown[]; Dialog: () => JSX.Element } {
	const [printing, setPrinting] = createSignal<ExportTemplate | null>(null)
	const [templates] = createRowsFor(opts.kind, fetch_templates)
	const printable = (): ExportTemplate[] => {
		const kind = opts.kind()
		return kind === null
			? []
			: (templates() ?? []).filter(
					(template: ExportTemplate) => templateNeeds(template.sections).object === kind,
				)
	}
	return {
		dropdowns: () =>
			typeof opts.tenantId() === 'number' ? [exportDropdown(printable(), setPrinting)] : [],
		Dialog: () => (
			<Show when={printing()} keyed>
				{(template: ExportTemplate) => (
					<DocumentExportDialog
						template={template}
						tenantId={opts.tenantId() ?? undefined}
						objectId={opts.id}
						subject={opts.name()}
						on_close={() => setPrinting(null)}
					/>
				)}
			</Show>
		),
	}
}

function OptionsDialog(
	props: DocumentExportDialogProps & { needs: DocumentTemplateNeeds },
): JSX.Element {
	const [pdfAvailable, setPdfAvailable] = createSignal(false)
	const [creating, setCreating] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	onMount(async () => setPdfAvailable(await fetch_pdf_available()))

	const documentTarget = useDocumentTarget({
		needs: () => props.needs,
		tenantId: props.tenantId,
		siteId: props.siteId,
		objectId: props.objectId,
		onError: setError,
	})

	const chapters = createMemo((): DocumentTemplateSection[] =>
		props.template.sections.filter((section: DocumentTemplateSection) => section.level === 1),
	)
	const [selected, setSelected] = createSignal(
		chapters().map((section: DocumentTemplateSection) => section.key),
	)
	const [elevations, setElevations] = createSignal('both')
	const [days, setDays] = createSignal(String(CHANGES_DEFAULT_DAYS))

	const query = (): Record<string, string> => ({
		template: String(props.template.id),
		...documentTarget.options(),
		...(selected().length < chapters().length ? { chapters: selected().join(',') } : {}),
		...(props.needs.elevations ? { elevations: elevations() } : {}),
		...(props.needs.days ? { days: String(Number(days()) || CHANGES_DEFAULT_DAYS) } : {}),
	})
	/** The tenant once everything needed is picked. */
	const target = (): number | null => (selected().length > 0 ? documentTarget.complete() : null)

	async function downloadPdf(): Promise<void> {
		const id = target()
		if (id === null) {
			return
		}
		setError(null)
		setCreating(true)
		const result = await download_document_pdf('template_doc', id, query())
		setCreating(false)
		if (Result.isError(result)) {
			setError(result.error.message)
			return
		}
		props.on_close()
	}
	function open(): void {
		const id = target()
		if (id !== null) {
			openPrintPage('template_doc', id, query())
			props.on_close()
		}
	}

	const name = (): string => [props.template.name, props.subject].filter(Boolean).join(' – ')
	return (
		<Modal title={t('print.title', { name: name() })} on_close={props.on_close}>
			<form
				class="form-stacked"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					open()
				}}
			>
				<DocumentTargetFields id="print" target={documentTarget} />
				<Show when={chapters().length > 1}>
					<MultiSelectField
						id="print-chapters"
						label={t('print.sections')}
						values={selected()}
						onChange={setSelected}
						required
						options={chapters().map((section: DocumentTemplateSection) => ({
							value: section.key,
							label: section.heading,
						}))}
					/>
				</Show>
				<Show when={props.needs.elevations}>
					<SelectField
						id="print-elevations"
						label={t('print.elevations')}
						value={elevations()}
						onChange={setElevations}
						options={ELEVATION_OPTIONS.map((value) => ({
							value,
							label: t(ELEVATION_LABELS[value]),
						}))}
					/>
				</Show>
				<Show when={props.needs.days && can('changelog.view')}>
					<TextField
						id="print-days"
						label={t('print.changeDays')}
						value={days()}
						onInput={(value: string) => setDays(value.replace(/\D/g, '').slice(0, 4))}
					/>
				</Show>
				<InlineError message={error()} alert />
				<div class="modal-actions">
					<button type="submit" autofocus disabled={target() === null}>
						{t('print.open')}
					</button>
					<Show when={pdfAvailable()}>
						<button
							type="button"
							disabled={creating() || target() === null}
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
