/**
 * Export of a document template: asks for what its data blocks need (site,
 * month, …) and opens the print page in a new tab, or downloads the PDF.
 */
import { IconPrinter } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	CHANGES_DEFAULT_DAYS,
	type DocumentTemplateNeeds,
	type DocumentTemplateSection,
	ELEVATION_OPTIONS,
	previousMonth,
	templateNeeds,
} from 'shared/src/documents'
import { createEffect, createMemo, createSignal, type JSX, onMount, Show } from 'solid-js'
import { download_document_pdf, fetch_pdf_available } from '../api/documents'
import { fetch_sites } from '../api/tenancy'
import { type MessageKey, t, tp } from '../i18n'
import { createRowsFor } from '../lib/resource'
import { can } from '../lib/session'
import { contextTenantRows, newObjectTenantId } from '../lib/tenant_context'
import type { DetailDropdown } from './detail_page'
import { InlineError } from './feedback'
import { Field, MultiSelectField, SelectField, TextField } from './form'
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
	/** Name of the documented object, for the title. */
	subject?: string
	on_close: () => void
}

/** The options of the export, or straight to the print page when it has none. */
export function DocumentExportDialog(props: DocumentExportDialogProps): JSX.Element {
	const needs = templateNeeds(props.template.sections)
	if (props.tenantId === undefined || needs.site || needs.period) {
		return <OptionsDialog {...props} needs={needs} />
	}
	onMount(() => {
		if (props.tenantId !== undefined) {
			openPrintPage('template_doc', props.tenantId, { template: String(props.template.id) })
		}
		props.on_close()
	})
	return null
}

const fetch_tenant_sites = (tenant: number): ReturnType<typeof fetch_sites> =>
	fetch_sites({ tenant })

function OptionsDialog(
	props: DocumentExportDialogProps & { needs: DocumentTemplateNeeds },
): JSX.Element {
	const [pdfAvailable, setPdfAvailable] = createSignal(false)
	const [creating, setCreating] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	onMount(async () => setPdfAvailable(await fetch_pdf_available()))

	const [pickedTenant, setPickedTenant] = createSignal(newObjectTenantId())
	const tenant = (): number | null => props.tenantId ?? pickedTenant()
	const [sites] = createRowsFor(
		() => (props.needs.site && props.siteId === undefined ? tenant() : null),
		fetch_tenant_sites,
		setError,
	)
	const [site, setSite] = createSignal(props.siteId === undefined ? '' : String(props.siteId))
	createEffect(() => {
		if (props.siteId !== undefined) {
			return
		}
		// Another tenant has other sites; the only one needs no picking.
		const ids = tenant() === null ? [] : (sites() ?? []).map((row) => String(row.id))
		setSite((picked: string) =>
			ids.includes(picked) ? picked : ids.length === 1 ? (ids[0] ?? '') : '',
		)
	})

	const chapters = createMemo((): DocumentTemplateSection[] =>
		props.template.sections.filter((section: DocumentTemplateSection) => section.level === 1),
	)
	const [selected, setSelected] = createSignal(
		chapters().map((section: DocumentTemplateSection) => section.key),
	)
	const [period, setPeriod] = createSignal(previousMonth())
	const [elevations, setElevations] = createSignal('both')
	const [days, setDays] = createSignal(String(CHANGES_DEFAULT_DAYS))

	const query = (): Record<string, string> => ({
		template: String(props.template.id),
		...(props.needs.site ? { site: site() } : {}),
		...(selected().length < chapters().length ? { chapters: selected().join(',') } : {}),
		// A cleared field leaves the server's default.
		...(props.needs.period && period() ? { period: period() } : {}),
		...(props.needs.elevations ? { elevations: elevations() } : {}),
		...(props.needs.days ? { days: String(Number(days()) || CHANGES_DEFAULT_DAYS) } : {}),
	})
	/** The tenant once everything needed is picked. */
	const target = (): number | null =>
		selected().length > 0 && !(props.needs.site && site() === '') ? tenant() : null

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
				<Show when={props.tenantId === undefined}>
					<SelectField
						id="print-tenant"
						label={tp('entity.tenant', 1)}
						value={pickedTenant() === null ? '' : String(pickedTenant())}
						onChange={(value: string) =>
							setPickedTenant(value === '' ? null : Number(value))
						}
						required
						emptyLabel={t('docText.pickTenant')}
						options={contextTenantRows().map((row) => ({
							value: String(row.id),
							label: row.name,
						}))}
					/>
				</Show>
				<Show when={props.needs.site && props.siteId === undefined}>
					<SelectField
						id="print-site"
						label={tp('entity.site', 1)}
						value={site()}
						onChange={setSite}
						required
						disabled={tenant() === null}
						emptyLabel={t('print.pickSite')}
						options={(sites() ?? []).map((row) => ({
							value: String(row.id),
							label: row.name,
						}))}
					/>
				</Show>
				<Show when={props.needs.period}>
					<Field label={t('print.month')} for="print-period">
						<input
							id="print-period"
							type="month"
							pattern="\d{4}-(0[1-9]|1[0-2])"
							placeholder="YYYY-MM"
							required
							value={period()}
							onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
								setPeriod(e.currentTarget.value)
							}
						/>
					</Field>
				</Show>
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
