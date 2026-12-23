/**
 * The per-customer texts of a document template, on its detail page. The
 * tenant follows the top-bar tenant context (the picker here sets it); each
 * customer section is saved on its own and shows where its content comes
 * from, what is still open and when its text is due for review. Read-only
 * without global edit.
 */
import { IconCheck, IconFileImport } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	DOCUMENT_TEXT_MAX_LENGTH,
	type DocumentDataBlock,
	type DocumentTemplateSection,
	reviewDueAt,
	type SectionTextStatus,
	sectionTextStatus,
} from 'shared/src/documents'
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	type JSX,
	on,
	onCleanup,
	Show,
} from 'solid-js'
import { has_status } from '../../api/client'
import {
	type DocumentTextRow,
	fetch_document_texts,
	review_document_text,
	save_document_text,
} from '../../api/document_texts'
import { Field, Hint, SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { Markdown } from '../../components/markdown'
import { t, tp } from '../../i18n'
import { createRowsFor, useAction } from '../../lib/resource'
import { useLeaveGuard } from '../../lib/router'
import { canGlobal, sessionTenantId } from '../../lib/session'
import {
	contextTenantRows,
	newObjectTenantId,
	switchTenantContext,
	useTenantSwitchGuard,
} from '../../lib/tenant_context'
import { formatDay } from '../../lib/time'
import { BLOCK_LABELS, sectionNumbers } from './common'

/** What the texts need of a template. */
type TextTemplate = {
	id: number
	numbered: boolean
	sections: readonly DocumentTemplateSection[]
}

/** Badges of what is open in a section's text. */
function StatusBadges(props: {
	status: SectionTextStatus
	row: DocumentTextRow | undefined
}): JSX.Element {
	return (
		<span class="document-text-status">
			<Show when={props.status.missing}>
				<span class="badge badge-warning">{t('docText.status.missing')}</span>
			</Show>
			<Show when={props.status.open > 0}>
				<span class="badge badge-warning">
					{tp('docText.status.open', props.status.open)}
				</span>
			</Show>
			<Show when={props.status.unknown.length > 0}>
				<span class="badge badge-warning">
					{t('docText.status.unknown', {
						tokens: props.status.unknown
							.map((token: string) => `{{${token}}}`)
							.join(', '),
					})}
				</span>
			</Show>
			<Show when={props.row}>
				{(row: () => DocumentTextRow): JSX.Element => (
					<Show
						when={props.status.due}
						fallback={
							<span class="badge">
								{t('docText.status.reviewed', {
									date: formatDay(row().reviewed_at),
								})}
							</span>
						}
					>
						<span class="badge badge-warning">
							{t('docText.status.due', {
								date: formatDay(reviewDueAt(row().reviewed_at)),
							})}
						</span>
					</Show>
				)}
			</Show>
		</span>
	)
}

/** The data blocks a section shows after its text. */
function GeneratedLine(props: { blocks: readonly DocumentDataBlock[] }): JSX.Element {
	return (
		<Show when={props.blocks.length > 0}>
			<p class="field-hint">
				{t('docText.generated', {
					blocks: props.blocks
						.map((block: DocumentDataBlock) => t(BLOCK_LABELS[block]))
						.join(', '),
				})}
			</p>
		</Show>
	)
}

/** One customer section's editor: a Markdown textarea with its own save. */
function SectionText(props: {
	tenantId: number
	templateId: number
	section: DocumentTemplateSection
	label: string
	row: DocumentTextRow | undefined
	editable: boolean
	setError: (message: string | null) => void
	/** Loads the stored texts again. */
	reload: () => Promise<void>
	/** Unsaved-work checks of the shown sections. */
	drafts: Set<() => boolean>
}): JSX.Element {
	const stored = (): string => props.row?.body ?? ''
	/** The stored body the draft started from. */
	const [base, setBase] = createSignal(stored())
	const [draft, setDraft] = createSignal(stored())
	const dirty = (): boolean => draft() !== base()
	/** Someone else saved the section while the draft was open. */
	const conflict = (): boolean => dirty() && stored() !== base()
	function show(body: string): void {
		setBase(body)
		setDraft(body)
	}
	// Another save or reload replaces the stored body; only an unchanged draft follows it.
	createEffect(
		on(
			stored,
			(body: string) => {
				if (!dirty() || draft() === body) {
					show(body)
				}
			},
			{ defer: true },
		),
	)
	props.drafts.add(dirty)
	onCleanup(() => props.drafts.delete(dirty))
	const action = useAction(props.setError)
	const status = createMemo(
		(): SectionTextStatus => sectionTextStatus(draft(), props.row?.reviewed_at ?? null),
	)
	const fieldId = `document-text-${props.templateId}-${props.section.key}`

	async function handleSave(): Promise<void> {
		const sent = draft()
		await action.run(async (): Promise<Result<unknown, Error>> => {
			const res = await save_document_text(
				props.tenantId,
				props.templateId,
				props.section.key,
				sent,
				base(),
			)
			if (Result.isError(res)) {
				if (!has_status(res.error, 409)) {
					return res
				}
				// The reloaded text differs from `base`, which shows the conflict.
			} else {
				const body = res.value?.body ?? ''
				if (draft() === sent) {
					setDraft(body)
				}
				setBase(body)
			}
			await props.reload()
			return Result.ok(null)
		})
	}

	async function handleReview(): Promise<void> {
		const reviewed = await action.run(() =>
			review_document_text(props.tenantId, props.templateId, props.section.key),
		)
		if (reviewed) {
			await props.reload()
		}
	}

	function insertTemplate(): void {
		if (draft().trim() !== '' && !window.confirm(t('docText.confirmReplace'))) {
			return
		}
		setDraft(props.section.template)
	}

	return (
		<div class="document-text-section">
			<Field
				label={props.label}
				for={fieldId}
				hint={
					<>
						<Hint>{props.section.help || t('docText.markdown')}</Hint>
						<GeneratedLine blocks={props.section.blocks} />
					</>
				}
			>
				<StatusBadges status={status()} row={props.row} />
				<textarea
					id={fieldId}
					rows={6}
					maxLength={DOCUMENT_TEXT_MAX_LENGTH}
					disabled={!props.editable}
					placeholder={props.section.template}
					value={draft()}
					onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) =>
						setDraft(e.currentTarget.value)
					}
				/>
			</Field>
			<Show when={conflict()}>
				<div class="form-warning" role="alert">
					<p>{t('docText.conflict')}</p>
					<details>
						<summary>{t('docText.storedText')}</summary>
						<pre class="document-text-stored">{stored() || '—'}</pre>
					</details>
					<div class="form-actions">
						<button type="button" onClick={() => setBase(stored())}>
							{t('docText.keepDraft')}
						</button>
						<button type="button" onClick={() => show(stored())}>
							{t('docText.useStored')}
						</button>
					</div>
				</div>
			</Show>
			<Show when={props.editable}>
				<div class="form-actions">
					<button
						type="button"
						disabled={!dirty() || conflict() || action.pending()}
						onClick={() => void handleSave()}
					>
						{action.pending() ? t('common.saving') : t('common.save')}
					</button>
					<Show when={props.section.template.trim() !== ''}>
						<button
							type="button"
							disabled={draft() === props.section.template}
							onClick={insertTemplate}
						>
							<IconLabel icon={IconFileImport}>
								{t('docText.insertTemplate')}
							</IconLabel>
						</button>
					</Show>
					<Show when={props.row && !dirty()}>
						<button
							type="button"
							disabled={action.pending()}
							onClick={() => void handleReview()}
						>
							<IconLabel icon={IconCheck}>{t('docText.markReviewed')}</IconLabel>
						</button>
					</Show>
				</div>
			</Show>
		</div>
	)
}

/** A section without a customer text: the fixed text, or only generated data. */
function FixedSection(props: { section: DocumentTemplateSection; label: string }): JSX.Element {
	return (
		<div class="document-text-section document-text-fixed">
			<Field label={props.label}>
				<Show
					when={props.section.text === 'fixed'}
					fallback={<GeneratedLine blocks={props.section.blocks} />}
				>
					<p class="field-hint">{t('docText.fixedText')}</p>
					<div class="document-text-fixed-body">
						<Markdown text={props.section.template} />
					</div>
					<GeneratedLine blocks={props.section.blocks} />
				</Show>
			</Field>
		</div>
	)
}

/** What is open across the customer sections of a template. */
function Summary(props: { statuses: SectionTextStatus[] }): JSX.Element {
	const count = (test: (status: SectionTextStatus) => boolean): number =>
		props.statuses.filter(test).length
	const parts = (): string[] =>
		[
			[count((s) => s.missing), 'docText.summary.missing'] as const,
			[count((s) => s.open > 0), 'docText.summary.open'] as const,
			[count((s) => s.unknown.length > 0), 'docText.summary.unknown'] as const,
			[count((s) => s.due), 'docText.summary.due'] as const,
		]
			.filter(([n]) => n > 0)
			.map(([n, key]) => tp(key, n))
	return (
		<p class="document-text-summary" role="status">
			{parts().length > 0 ? parts().join(' · ') : t('docText.summary.complete')}
		</p>
	)
}

/** The sections of one template, with the tenant's stored texts. */
function TemplateSections(props: {
	tenantId: number
	template: TextTemplate
	setError: (message: string | null) => void
}): JSX.Element {
	const [texts, { refetch }] = createRowsFor(
		() => props.template.id,
		(templateId: number) => fetch_document_texts(props.tenantId, templateId),
		props.setError,
	)
	const drafts = new Set<() => boolean>()
	const unsaved = (): boolean => [...drafts].some((dirty) => dirty())
	useLeaveGuard(unsaved, () => t('common.confirmDiscard'))
	useTenantSwitchGuard(() => !unsaved() || window.confirm(t('common.confirmDiscard')))
	const rowOf = (key: string): DocumentTextRow | undefined =>
		(texts() ?? []).find((row: DocumentTextRow) => row.section === key)
	const numbers = (): string[] => sectionNumbers(props.template.sections)
	const label = (section: DocumentTemplateSection, index: number): string =>
		props.template.numbered ? `${numbers()[index] ?? ''} ${section.heading}` : section.heading
	const statuses = (): SectionTextStatus[] =>
		props.template.sections
			.filter((section: DocumentTemplateSection) => section.text === 'tenant')
			.map((section: DocumentTemplateSection) => {
				const row = rowOf(section.key)
				return sectionTextStatus(row?.body ?? '', row?.reviewed_at ?? null)
			})
	return (
		<>
			<div class="document-text-toolbar">
				<Show when={texts() !== undefined}>
					<Summary statuses={statuses()} />
				</Show>
			</div>
			<Show
				when={props.template.sections.length > 0}
				fallback={<p>{t('docTemplate.noSections')}</p>}
			>
				<For each={props.template.sections}>
					{(section: DocumentTemplateSection, index: () => number) => (
						<Show
							when={section.text === 'tenant'}
							fallback={
								<FixedSection section={section} label={label(section, index())} />
							}
						>
							<SectionText
								tenantId={props.tenantId}
								templateId={props.template.id}
								section={section}
								label={label(section, index())}
								row={rowOf(section.key)}
								// Like other tenant edits: global users only.
								editable={canGlobal('edit')}
								setError={props.setError}
								reload={refetch}
								drafts={drafts}
							/>
						</Show>
					)}
				</For>
			</Show>
		</>
	)
}

/** Card: tenant picker, then the template's sections with that tenant's texts. */
export function CustomerTexts(props: {
	template: TextTemplate
	setError: (message: string | null) => void
}): JSX.Element {
	const tenantId = (): number | null => newObjectTenantId()
	return (
		<section class="card document-texts" aria-label={t('docText.title')}>
			<h3>{t('docText.title')}</h3>
			<p class="field-hint">{t('docText.hint')}</p>
			<Show when={sessionTenantId() === null}>
				<SelectField
					id="document-text-tenant"
					label={tp('entity.tenant', 1)}
					value={tenantId() === null ? '' : String(tenantId())}
					emptyLabel={t('docText.pickTenant')}
					onChange={(value: string) =>
						switchTenantContext(
							value === '' ? { kind: 'all' } : { kind: 'tenant', id: Number(value) },
						)
					}
					options={contextTenantRows().map((row) => ({
						value: String(row.id),
						label: row.name,
					}))}
				/>
			</Show>
			<Show when={tenantId()} keyed>
				{(tenant: number) => (
					<TemplateSections
						tenantId={tenant}
						template={props.template}
						setError={props.setError}
					/>
				)}
			</Show>
		</section>
	)
}
