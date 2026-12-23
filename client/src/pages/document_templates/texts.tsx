/**
 * The per-customer texts of a document template, on its detail page. The
 * tenant follows the top-bar tenant context (the picker here sets it). The
 * sections read like the document; each customer section opens in the editor
 * and is saved on its own, which counts as its review. The outline shows what
 * is still open. Read-only without global edit.
 */
import {
	IconArrowDown,
	IconBulb,
	IconCheck,
	IconEye,
	IconFileImport,
	IconLayoutSidebarRight,
	IconPencil,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	DOCUMENT_TEXT_MAX_LENGTH,
	type DocumentDataBlock,
	type DocumentTemplateSection,
	resolveTokens,
	reviewDueAt,
	type SectionTextStatus,
	sectionTextStatus,
	tenantTokenValues,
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
	untrack,
} from 'solid-js'
import { has_status } from '../../api/client'
import {
	type DocumentTextRow,
	fetch_document_texts,
	review_document_text,
	save_document_text,
} from '../../api/document_texts'
import { fetch_tenant } from '../../api/tenancy'
import { DocumentExportDialog } from '../../components/document_export_dialog'
import { DocumentPreview } from '../../components/document_preview'
import { Loading } from '../../components/feedback'
import { SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { Markdown } from '../../components/markdown'
import { MarkdownEditor, type MarkdownEditorControl } from '../../components/markdown_editor'
import { t, tp } from '../../i18n'
import { createRecord, createRowsFor, useAction } from '../../lib/resource'
import { useLeaveGuard } from '../../lib/router'
import { canGlobal, sessionTenantId } from '../../lib/session'
import {
	contextTenantRows,
	newObjectTenantId,
	switchTenantContext,
	useTenantSwitchGuard,
} from '../../lib/tenant_context'
import { formatDay } from '../../lib/time'
import { BLOCK_LABELS, sectionNumbers, TEXT_MODE_LABELS, tokenPlaceholders } from './common'

/** What the texts need of a template. */
type TextTemplate = {
	id: number
	name: string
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

/** What the page's outline and toolbar need of a customer section. */
interface SectionHandle {
	status: () => SectionTextStatus
	draft: () => string
	/** Opens the editor, when the text may be edited. */
	open: () => void
	dirty: () => boolean
	/** Unsaved, and nobody else changed the stored text. */
	savable: () => boolean
	save: () => Promise<boolean>
	/**
	 * Goes to the next thing to fill in: a field, or the empty text itself.
	 * `after` starts behind the selection; false when nothing is left there.
	 */
	fillNext: (after: boolean) => boolean
}

const sectionId = (key: string): string => `document-text-${key}`
const isComplete = (status: SectionTextStatus): boolean =>
	!status.missing && !status.due && status.open === 0 && status.unknown.length === 0

/** Heading row of a section, as numbered in the document. */
function SectionHead(props: {
	section: DocumentTemplateSection
	label: string
	children?: JSX.Element
}): JSX.Element {
	return (
		<div class="document-text-head">
			<h4 id={`${sectionId(props.section.key)}-heading`}>{props.label}</h4>
			{props.children}
		</div>
	)
}

/** One customer section: its text as printed, or the editor with its own save. */
function SectionText(props: {
	tenantId: number
	templateId: number
	section: DocumentTemplateSection
	label: string
	row: DocumentTextRow | undefined
	editable: boolean
	/** The text with its placeholders filled in. */
	resolve: (text: string) => string
	setError: (message: string | null) => void
	/** Loads the stored texts again. */
	reload: () => Promise<void>
	/** Announces the section to the page while it is shown. */
	register: (key: string, handle: SectionHandle) => void
	onActive: () => void
}): JSX.Element {
	const stored = (): string => props.row?.body ?? ''
	/** The stored body the draft started from. */
	const [base, setBase] = createSignal(stored())
	const [draft, setDraft] = createSignal(stored())
	/** Sections without a text start in the editor. */
	const [editing, setEditing] = createSignal(untrack(() => props.editable && stored() === ''))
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
	const action = useAction(props.setError)
	const status = createMemo(
		(): SectionTextStatus => sectionTextStatus(draft(), props.row?.reviewed_at ?? null),
	)
	const fieldId = `${sectionId(props.section.key)}-body`
	let editor: MarkdownEditorControl | undefined
	let editButton: HTMLButtonElement | undefined

	async function save(): Promise<boolean> {
		if (!dirty() || conflict() || action.pending()) {
			return false
		}
		const sent = draft()
		return await action.run(async (): Promise<Result<unknown, Error>> => {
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

	/** Back to the printed text, keeping the keyboard focus in the section. */
	function closeEditor(): void {
		if (draft().trim() !== '') {
			setEditing(false)
			editButton?.focus()
		}
	}

	async function handleSave(): Promise<void> {
		if ((await save()) && !dirty()) {
			closeEditor()
		}
	}

	function handleCancel(): void {
		if (dirty() && !window.confirm(t('common.confirmDiscard'))) {
			return
		}
		show(stored())
		closeEditor()
	}

	function openEditor(): void {
		setEditing(true)
		editor?.focus()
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
		if (editor?.selectOpenField() === false) {
			editor.focus()
		}
	}

	function fillNext(after: boolean): boolean {
		const { missing, open } = status()
		// The empty text is one stop: from there it goes on to the next section.
		if (missing ? after : open === 0) {
			return false
		}
		const continued = after && editing()
		setEditing(true)
		if (missing) {
			editor?.focus()
			return true
		}
		return editor?.selectOpenField(continued) ?? false
	}

	props.register(props.section.key, {
		status,
		draft,
		open: () => {
			if (props.editable) {
				openEditor()
			}
		},
		dirty,
		savable: () => dirty() && !conflict(),
		save,
		fillNext,
	})

	return (
		<section
			id={sectionId(props.section.key)}
			class="document-text-section"
			aria-labelledby={`${sectionId(props.section.key)}-heading`}
			onFocusIn={() => props.onActive()}
		>
			<SectionHead section={props.section} label={props.label}>
				<StatusBadges status={status()} row={props.row} />
				<Show when={props.editable && !editing()}>
					<div class="document-text-head-actions">
						<Show when={props.row}>
							<button
								type="button"
								disabled={action.pending()}
								onClick={() => void handleReview()}
							>
								<IconLabel icon={IconCheck}>{t('docText.markReviewed')}</IconLabel>
							</button>
						</Show>
						<button
							type="button"
							ref={editButton}
							aria-describedby={`${sectionId(props.section.key)}-heading`}
							onClick={openEditor}
						>
							<IconLabel icon={IconPencil}>{t('common.edit')}</IconLabel>
						</button>
					</div>
				</Show>
			</SectionHead>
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
			<Show
				when={editing()}
				fallback={
					<div class="document-text-body">
						<Markdown
							text={props.resolve(draft())}
							openFields
							fallback={<p class="field-hint">{t('docText.status.missing')}</p>}
						/>
					</div>
				}
			>
				<Show when={props.section.help}>
					<p class="document-text-help">
						<IconBulb size={16} aria-hidden="true" />
						<span>{props.section.help}</span>
					</p>
				</Show>
				<MarkdownEditor
					id={fieldId}
					labelledBy={`${sectionId(props.section.key)}-heading`}
					maxLength={DOCUMENT_TEXT_MAX_LENGTH}
					placeholder={props.section.template}
					placeholders={tokenPlaceholders()}
					previewText={props.resolve}
					value={draft()}
					onInput={setDraft}
					onSave={() => void save()}
					control={(control: MarkdownEditorControl) => {
						editor = control
					}}
				/>
				<div class="form-actions">
					<button
						type="button"
						class="btn-primary"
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
					<Show when={dirty() || stored() !== ''}>
						<button type="button" disabled={action.pending()} onClick={handleCancel}>
							{t('common.cancel')}
						</button>
					</Show>
				</div>
			</Show>
			<GeneratedLine blocks={props.section.blocks} />
		</section>
	)
}

/** A section without a customer text: the fixed text, or only generated data. */
function FixedSection(props: {
	section: DocumentTemplateSection
	label: string
	resolve: (text: string) => string
}): JSX.Element {
	return (
		<section
			id={sectionId(props.section.key)}
			class="document-text-section"
			aria-labelledby={`${sectionId(props.section.key)}-heading`}
		>
			<SectionHead section={props.section} label={props.label}>
				<Show when={props.section.text === 'fixed'}>
					<span class="badge" title={t('docText.fixedText')}>
						{t(TEXT_MODE_LABELS.fixed)}
					</span>
				</Show>
			</SectionHead>
			<Show when={props.section.text === 'fixed' && props.section.template.trim() !== ''}>
				<div class="document-text-body">
					<Markdown text={props.resolve(props.section.template)} openFields />
				</div>
			</Show>
			<GeneratedLine blocks={props.section.blocks} />
		</section>
	)
}

/** What is open across the customer sections of a template. */
function Summary(props: { statuses: SectionTextStatus[] }): JSX.Element {
	const count = (test: (status: SectionTextStatus) => boolean): number =>
		props.statuses.filter(test).length
	const done = (): number => count(isComplete)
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
		<div class="document-text-summary">
			<strong>{t('docText.progress', { done: done(), total: props.statuses.length })}</strong>
			<progress
				max={props.statuses.length}
				value={done()}
				aria-label={t('docText.progressLabel')}
			/>
			<p class="field-hint" role="status">
				{parts().length > 0 ? parts().join(' · ') : t('docText.summary.complete')}
			</p>
		</div>
	)
}

interface OutlineMark {
	text: string
	hint: string
	done: boolean
}

/** The document's sections with what is open in each; a click goes there. */
function Outline(props: {
	sections: readonly DocumentTemplateSection[]
	label: (section: DocumentTemplateSection, index: number) => string
	handles: ReadonlyMap<string, SectionHandle>
}): JSX.Element {
	const mark = (key: string): OutlineMark | null => {
		const status = props.handles.get(key)?.status()
		if (!status) {
			return null
		}
		const hints = [
			...(status.missing ? [t('docText.status.missing')] : []),
			...(status.open > 0 ? [tp('docText.status.open', status.open)] : []),
			...(status.unknown.length > 0
				? [t('docText.status.unknown', { tokens: status.unknown.join(', ') })]
				: []),
			...(status.due ? [t('docText.reviewDue')] : []),
		]
		return isComplete(status)
			? { text: '✓', hint: t('docText.complete'), done: true }
			: {
					text: status.open > 0 ? String(status.open) : '!',
					hint: hints.join(', '),
					done: false,
				}
	}
	return (
		<nav aria-label={t('docTemplate.outline')}>
			<ol class="document-outline">
				<For each={props.sections}>
					{(section: DocumentTemplateSection, index: () => number) => (
						<li classList={{ 'document-outline-sub': section.level === 2 }}>
							<button
								type="button"
								onClick={() =>
									document
										.querySelector<HTMLElement>(`#${sectionId(section.key)}`)
										?.scrollIntoView({ block: 'start' })
								}
							>
								<span>{props.label(section, index())}</span>
								<Show when={props.handles.get(section.key)?.dirty()}>
									<span class="document-outline-unsaved">
										{t('docText.unsaved')}
									</span>
								</Show>
								<Show when={mark(section.key)}>
									{(m: () => OutlineMark) => (
										<span
											class="document-outline-mark"
											classList={{ 'document-outline-done': m().done }}
											role="img"
											aria-label={m().hint}
											title={m().hint}
										>
											{m().text}
										</span>
									)}
								</Show>
							</button>
						</li>
					)}
				</For>
			</ol>
		</nav>
	)
}

/** The document of one template and tenant: outline left, its sections right. */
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
	const [tenant] = createRecord(() => props.tenantId, fetch_tenant, props.setError)
	const [handles, setHandles] = createSignal<ReadonlyMap<string, SectionHandle>>(new Map())
	/** The section worked on last; "next open field" goes on from there. */
	const [active, setActive] = createSignal<string | null>(null)
	const [previewing, setPreviewing] = createSignal(false)
	function register(key: string, handle: SectionHandle): void {
		setHandles((map) => new Map(map).set(key, handle))
		onCleanup(() =>
			setHandles((map) => {
				const next = new Map(map)
				next.delete(key)
				return next
			}),
		)
	}
	/** Customer sections in document order. */
	const sections = createMemo((): { key: string; handle: SectionHandle }[] =>
		props.template.sections.flatMap(({ key }: DocumentTemplateSection) => {
			const handle = handles().get(key)
			return handle ? [{ key, handle }] : []
		}),
	)
	const unsaved = (): boolean => sections().some(({ handle }) => handle.dirty())
	const savable = (): SectionHandle[] =>
		sections()
			.map(({ handle }) => handle)
			.filter((handle) => handle.savable())
	const fillable = (): boolean =>
		sections().some(({ handle }) => handle.status().missing || handle.status().open > 0)
	const [saving, setSaving] = createSignal(false)
	const [exporting, setExporting] = createSignal(false)
	useLeaveGuard(unsaved, () => t('common.confirmDiscard'))
	useTenantSwitchGuard(() => !unsaved() || window.confirm(t('common.confirmDiscard')))

	async function saveAll(): Promise<void> {
		setSaving(true)
		for (const handle of savable()) {
			// The first failure stays on the page's error line.
			if (!(await handle.save())) {
				break
			}
		}
		setSaving(false)
	}

	function fillNext(): void {
		const all = sections()
		const at = all.findIndex(({ key }) => key === active())
		if (at !== -1 && all[at]?.handle.fillNext(true)) {
			return
		}
		// The following sections, then from the top up to the one left.
		for (let step = 1; step <= all.length; step += 1) {
			if (all[(at + step) % all.length]?.handle.fillNext(false)) {
				return
			}
		}
	}

	/** The unsaved texts by section. */
	const drafts = (): Record<string, string> =>
		Object.fromEntries(
			sections()
				.filter(({ handle }) => handle.dirty())
				.map(({ key, handle }) => [key, handle.draft()]),
		)
	/** Goes to a section clicked in the preview. */
	function goTo(key: string): void {
		handles().get(key)?.open()
		document.querySelector(`#${sectionId(key)}`)?.scrollIntoView({ block: 'start' })
	}

	const rowOf = (key: string): DocumentTextRow | undefined =>
		(texts() ?? []).find((row: DocumentTextRow) => row.section === key)
	const numbers = createMemo((): string[] => sectionNumbers(props.template.sections))
	const label = (section: DocumentTemplateSection, index: number): string =>
		props.template.numbered ? `${numbers()[index] ?? ''} ${section.heading}` : section.heading
	const resolve = (text: string): string => {
		const record = tenant()
		return record
			? resolveTokens(text, {
					...tenantTokenValues(record, '—'),
					'document.title': props.template.name,
					today: formatDay(Date.now() / 1000),
					// Whoever prints the document.
					author: '{{author}}',
				})
			: text
	}
	// Like other tenant edits: global users only.
	const editable = (): boolean => canGlobal('edit')
	return (
		<Show when={texts() !== undefined} fallback={<Loading message={t('common.loading')} />}>
			<Show
				when={props.template.sections.length > 0}
				fallback={<p>{t('docTemplate.noSections')}</p>}
			>
				<div class="document-texts-layout">
					<div class="document-texts-side">
						<Show when={sections().length > 0}>
							<Summary statuses={sections().map(({ handle }) => handle.status())} />
						</Show>
						<div class="document-texts-actions">
							<Show when={editable() && fillable()}>
								<button type="button" onClick={fillNext}>
									<IconLabel icon={IconArrowDown}>
										{t('docText.nextOpen')}
									</IconLabel>
								</button>
							</Show>
							<Show when={savable().length > 0 || saving()}>
								<button
									type="button"
									class="btn-primary"
									disabled={saving()}
									onClick={() => void saveAll()}
								>
									{saving()
										? t('common.saving')
										: t('docText.saveAll', { count: savable().length })}
								</button>
							</Show>
							<Show when={editable()}>
								<button
									type="button"
									aria-pressed={previewing()}
									onClick={() => setPreviewing(!previewing())}
								>
									<IconLabel icon={IconLayoutSidebarRight}>
										{t('docPreview.title')}
									</IconLabel>
								</button>
							</Show>
							<button
								type="button"
								title={t('docText.openDocumentHint')}
								onClick={() => setExporting(true)}
							>
								<IconLabel icon={IconEye}>{t('docText.openDocument')}</IconLabel>
							</button>
							<Show when={exporting()}>
								<DocumentExportDialog
									template={props.template}
									tenantId={props.tenantId}
									subject={tenant()?.name}
									on_close={() => setExporting(false)}
								/>
							</Show>
						</div>
						<Outline
							sections={props.template.sections}
							label={label}
							handles={handles()}
						/>
					</div>
					<div class="document-texts-sections">
						<For each={props.template.sections}>
							{(section: DocumentTemplateSection, index: () => number) => (
								<Show
									when={section.text === 'tenant'}
									fallback={
										<FixedSection
											section={section}
											label={label(section, index())}
											resolve={resolve}
										/>
									}
								>
									<SectionText
										tenantId={props.tenantId}
										templateId={props.template.id}
										section={section}
										label={label(section, index())}
										row={rowOf(section.key)}
										editable={editable()}
										resolve={resolve}
										setError={props.setError}
										reload={refetch}
										register={register}
										onActive={() => {
											setActive(section.key)
										}}
									/>
								</Show>
							)}
						</For>
					</div>
					<Show when={previewing()}>
						<DocumentPreview
							id="document-text-preview"
							sections={props.template.sections}
							source={{ template: props.template.id, texts: drafts() }}
							tenantId={props.tenantId}
							section={active()}
							onSelect={goTo}
						/>
					</Show>
				</div>
			</Show>
		</Show>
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
