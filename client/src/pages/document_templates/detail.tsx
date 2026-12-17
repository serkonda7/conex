import { IconEye } from '@tabler/icons-solidjs'
import type { DocumentDataBlock, DocumentTemplateSection } from 'shared/src/documents'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { delete_document_template, fetch_document_template } from '../../api/document_templates'
import {
	DetailCard,
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { Markdown } from '../../components/markdown'
import { Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { createRecord } from '../../lib/resource'
import { contextTenantRows, newObjectTenantId } from '../../lib/tenant_context'
import { BLOCK_HINTS, BLOCK_LABELS, TEXT_MODE_LABELS } from './common'

/** `1`, `1.1`, … for the sections as the document numbers them (empty ones included). */
export function sectionNumbers(sections: readonly DocumentTemplateSection[]): string[] {
	let chapter = 0
	let sub = 0
	return sections.map((section: DocumentTemplateSection) => {
		if (section.level === 1 || chapter === 0) {
			chapter += 1
			sub = 0
			return String(chapter)
		}
		sub += 1
		return `${chapter}.${sub}`
	})
}

/** Opens the template's document for a tenant picked here (the top-bar tenant first). */
function PreviewDialog(props: { templateId: number; on_close: () => void }): JSX.Element {
	const [tenant, setTenant] = createSignal(
		newObjectTenantId() === null ? '' : String(newObjectTenantId()),
	)
	return (
		<Modal title={t('docTemplate.preview')} on_close={props.on_close}>
			<form
				class="form-stacked"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					if (tenant() === '') {
						return
					}
					window.open(
						`/print/template_doc/${tenant()}?template=${props.templateId}`,
						'_blank',
						'noopener',
					)
					props.on_close()
				}}
			>
				<SelectField
					id="doc-template-preview-tenant"
					label={tp('entity.tenant', 1)}
					value={tenant()}
					onChange={setTenant}
					required
					autofocus
					emptyLabel={t('docText.pickTenant')}
					options={contextTenantRows().map((row) => ({
						value: String(row.id),
						label: row.name,
					}))}
				/>
				<div class="modal-actions">
					<button type="submit" disabled={tenant() === ''}>
						{t('print.open')}
					</button>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		</Modal>
	)
}

/** One section of the outline: where its text comes from and what it shows. */
function OutlineSection(props: { section: DocumentTemplateSection; number: string }): JSX.Element {
	return (
		<li class={`doc-template-outline-item doc-template-outline-level-${props.section.level}`}>
			<div class="doc-template-outline-head">
				<span class="doc-template-outline-number">{props.number}</span>
				<strong>{props.section.heading}</strong>
				<span class="badge">{t(TEXT_MODE_LABELS[props.section.text])}</span>
			</div>
			<Show when={props.section.help}>
				<p class="field-hint">{props.section.help}</p>
			</Show>
			<Show when={props.section.text !== 'none' && props.section.template.trim() !== ''}>
				<details class="doc-template-outline-text">
					<summary>
						{props.section.text === 'fixed'
							? t('docTemplate.fixedText')
							: t('docTemplate.startingText')}
					</summary>
					<Markdown text={props.section.template} />
				</details>
			</Show>
			<Show when={props.section.blocks.length > 0}>
				<ul class="doc-template-outline-blocks">
					<For each={props.section.blocks}>
						{(block: DocumentDataBlock) => (
							<li>
								<span class="badge badge-planned">{t(BLOCK_LABELS[block])}</span>{' '}
								<span class="field-hint">{t(BLOCK_HINTS[block])}</span>
							</li>
						)}
					</For>
				</ul>
			</Show>
		</li>
	)
}

/**
 * /document-templates/:id — a template as the document it builds: options,
 * then the sections in order with their text source and data blocks.
 */
export function DocumentTemplateDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [previewing, setPreviewing] = createSignal(false)
	const id = (): number => props.id
	const [template] = createRecord(id, fetch_document_template, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.documentTemplate',
		name: () => template()?.name,
		id: props.id,
		remove: delete_document_template,
		setError,
		listRoute: '/document-templates',
	})
	const yesNo = (value: boolean | undefined): string => (value ? t('common.yes') : t('common.no'))

	return (
		<div>
			<DetailShell
				name={template()?.name}
				record={template}
				loadingText={t('docTemplate.loadingOne')}
				emptyText={t('docTemplate.notFound')}
			>
				<DetailHeader
					name={template()?.name}
					editHref={`/document-templates/${props.id}/edit`}
					onDelete={handleDelete}
					viewActions={
						<button type="button" onClick={() => setPreviewing(true)}>
							<IconLabel icon={IconEye}>{t('docTemplate.preview')}</IconLabel>
						</button>
					}
				/>
				<DetailSubtitle description={template()?.description} />
				<Show when={previewing()}>
					<PreviewDialog templateId={props.id} on_close={() => setPreviewing(false)} />
				</Show>

				<DetailCard label={t('docTemplate.options')}>
					<dt>{t('docTemplate.cover')}</dt>
					<dd>{yesNo(template()?.cover)}</dd>
					<dt>{t('docTemplate.toc')}</dt>
					<dd>{yesNo(template()?.toc)}</dd>
					<dt>{t('docTemplate.numbered')}</dt>
					<dd>{yesNo(template()?.numbered)}</dd>
				</DetailCard>

				<section class="card" aria-label={t('docTemplate.outline')}>
					<h3>{t('docTemplate.outline')}</h3>
					<p class="field-hint">{t('docTemplate.outlineHint')}</p>
					<Show
						when={(template()?.sections.length ?? 0) > 0}
						fallback={<p>{t('docTemplate.noSections')}</p>}
					>
						<ol class="doc-template-outline">
							<For each={template()?.sections ?? []}>
								{(section: DocumentTemplateSection, index: () => number) => (
									<OutlineSection
										section={section}
										number={
											sectionNumbers(template()?.sections ?? [])[index()] ??
											''
										}
									/>
								)}
							</For>
						</ol>
					</Show>
				</section>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
