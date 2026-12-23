import { SegmentedControl, type SegmentedControlOption } from '@serkonda7/solid-components'
import {
	IconArrowDown,
	IconArrowUp,
	IconChevronRight,
	IconCopy,
	IconPlus,
	IconRowInsertBottom,
	IconTrash,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	DOCUMENT_DATA_BLOCKS,
	DOCUMENT_SECTION_HELP_MAX_LENGTH,
	DOCUMENT_TEMPLATE_MAX_SECTIONS,
	DOCUMENT_TEXT_MAX_LENGTH,
	DOCUMENT_TEXT_MODES,
	type DocumentDataBlock,
	type DocumentObjectKind,
	type DocumentTemplateSection,
	type DocumentTextMode,
	newSectionKey,
	objectKindOf,
	templateNeeds,
	unknownTokens,
} from 'shared/src/documents'
import type { DocumentTemplateCreate, DocumentTemplateUpdate } from 'shared/src/types'
import { type Component, createMemo, createSignal, For, type JSX, Show, untrack } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import {
	create_document_template,
	type DocumentTemplateRow,
	fetch_document_template,
	update_document_template,
} from '../../api/document_templates'
import { DocumentPreview } from '../../components/document_preview'
import {
	CheckboxField,
	DescriptionField,
	Field,
	FormPage,
	FormSection,
	Hint,
	MultiSelectField,
	NameField,
	SelectField,
	TextAreaField,
} from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { MarkdownEditor } from '../../components/markdown_editor'
import { t } from '../../i18n'
import { type FormValues, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { queryParam, useFormReturnRoute, useLeaveGuard } from '../../lib/router'
import {
	BLOCK_HINTS,
	BLOCK_LABELS,
	BlockReference,
	exportedPer,
	sectionNumbers,
	TEXT_MODE_LABELS,
	TokenReference,
	tokenPlaceholders,
} from './common'

const blankSection = (taken: readonly string[]): DocumentTemplateSection => ({
	key: newSectionKey(taken),
	heading: '',
	level: 1,
	text: 'tenant',
	template: '',
	help: '',
	blocks: [],
})

const headingId = (key: string): string => `doc-template-section-${key}-heading`

/** Icon button of a section's tool row. */
function Tool(props: {
	icon: Component<{ size?: number }>
	label: string
	class?: string
	disabled?: boolean
	onClick: (button: HTMLButtonElement) => void
}): JSX.Element {
	return (
		<button
			type="button"
			class={`icon-btn ${props.class ?? ''}`}
			disabled={props.disabled}
			aria-label={props.label}
			title={props.label}
			onClick={(e: MouseEvent & { currentTarget: HTMLButtonElement }) =>
				props.onClick(e.currentTarget)
			}
		>
			<Dynamic component={props.icon} size={16} aria-hidden="true" />
		</button>
	)
}

/**
 * One section: its heading with the tools to arrange it, and below, when
 * `open`, its fields. The heading always shows, so a missing one can be
 * reported by the browser.
 */
function SectionEditor(props: {
	section: DocumentTemplateSection
	/** What the template is about: blocks about other objects are not offered. */
	object: DocumentObjectKind | null
	number: string
	index: number
	count: number
	open: boolean
	onToggle: () => void
	update: (patch: Partial<DocumentTemplateSection>) => void
	move: (by: -1 | 1) => void
	/** Adds a blank section, or a copy of this one, below. */
	add: (copy: boolean) => void
	remove: () => void
	onActive: () => void
}): JSX.Element {
	const prefix = (): string => `doc-template-section-${props.section.key}`
	const unknown = (): string[] => unknownTokens(props.section.template)
	const offered = (block: DocumentDataBlock): boolean => {
		const kind = objectKindOf(block)
		return kind === null || props.object === null || kind === props.object
	}
	const full = (): boolean => props.count >= DOCUMENT_TEMPLATE_MAX_SECTIONS
	/** Moving the section in the page drops the focus of its button. */
	function move(button: HTMLButtonElement, by: -1 | 1): void {
		props.move(by)
		queueMicrotask(() => {
			if (button.disabled) {
				document.querySelector<HTMLElement>(`#${headingId(props.section.key)}`)?.focus()
			} else {
				button.focus()
			}
		})
	}
	return (
		<section
			id={prefix()}
			class="doc-template-section card"
			classList={{ 'doc-template-section-sub': props.section.level === 2 }}
			aria-label={`${props.number} ${props.section.heading || t('docTemplate.newSection')}`}
			onFocusIn={() => props.onActive()}
		>
			<div class="doc-template-section-head">
				<button
					type="button"
					class="icon-btn doc-template-section-toggle"
					aria-expanded={props.open}
					aria-label={t('docTemplate.sectionDetails')}
					title={t('docTemplate.sectionDetails')}
					onClick={() => props.onToggle()}
				>
					<IconChevronRight size={16} aria-hidden="true" />
				</button>
				<span class="doc-template-outline-number">{props.number}</span>
				<input
					id={headingId(props.section.key)}
					aria-label={t('docTemplate.heading')}
					placeholder={t('docTemplate.heading')}
					value={props.section.heading}
					maxLength={200}
					required
					onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
						props.update({ heading: e.currentTarget.value })
					}
				/>
				<div class="doc-template-section-tools">
					<Tool
						icon={IconArrowUp}
						label={t('docTemplate.moveUp')}
						disabled={props.index === 0}
						onClick={(button: HTMLButtonElement) => move(button, -1)}
					/>
					<Tool
						icon={IconArrowDown}
						label={t('docTemplate.moveDown')}
						disabled={props.index === props.count - 1}
						onClick={(button: HTMLButtonElement) => move(button, 1)}
					/>
					<Tool
						icon={IconRowInsertBottom}
						label={t('docTemplate.addBelow')}
						disabled={full()}
						onClick={() => props.add(false)}
					/>
					<Tool
						icon={IconCopy}
						label={t('docTemplate.duplicateSection')}
						disabled={full()}
						onClick={() => props.add(true)}
					/>
					<Tool
						icon={IconTrash}
						class="icon-btn-danger"
						label={t('docTemplate.removeSection')}
						onClick={() => props.remove()}
					/>
				</div>
			</div>
			<Show when={!props.open}>
				<p class="doc-template-section-summary">
					<span class="badge">{t(TEXT_MODE_LABELS[props.section.text])}</span>
					<For each={props.section.blocks}>
						{(block: DocumentDataBlock) => (
							<span class="badge badge-planned">{t(BLOCK_LABELS[block])}</span>
						)}
					</For>
					<Show when={props.section.text !== 'none' && unknown().length > 0}>
						<span class="badge badge-warning">
							{t('docTemplate.unknownTokens', {
								tokens: unknown()
									.map((token: string) => `{{${token}}}`)
									.join(', '),
							})}
						</span>
					</Show>
				</p>
			</Show>
			<Show when={props.open}>
				<SelectField
					id={`${prefix()}-level`}
					label={t('docTemplate.level')}
					value={String(props.section.level)}
					onChange={(value: string) => props.update({ level: value === '2' ? 2 : 1 })}
					options={[
						{ value: '1', label: t('docTemplate.level1') },
						{ value: '2', label: t('docTemplate.level2') },
					]}
					disabled={props.index === 0}
				/>
				<SelectField
					id={`${prefix()}-text`}
					label={t('docTemplate.textSource')}
					value={props.section.text}
					onChange={(value: string) => props.update({ text: value as DocumentTextMode })}
					options={DOCUMENT_TEXT_MODES.map((mode: DocumentTextMode) => ({
						value: mode,
						label: t(TEXT_MODE_LABELS[mode]),
					}))}
					hint={<Hint>{t(`docTemplate.textHint.${props.section.text}`)}</Hint>}
				/>
				<Show when={props.section.text !== 'none'}>
					<Field
						for={`${prefix()}-template`}
						label={
							props.section.text === 'fixed'
								? t('docTemplate.fixedText')
								: t('docTemplate.startingText')
						}
						hint={
							<Show when={unknown().length > 0}>
								<Hint>
									{t('docTemplate.unknownTokens', {
										tokens: unknown()
											.map((token: string) => `{{${token}}}`)
											.join(', '),
									})}
								</Hint>
							</Show>
						}
					>
						<MarkdownEditor
							id={`${prefix()}-template`}
							maxLength={DOCUMENT_TEXT_MAX_LENGTH}
							placeholders={tokenPlaceholders()}
							value={props.section.template}
							onInput={(template: string) => props.update({ template })}
						/>
					</Field>
				</Show>
				<Show when={props.section.text === 'tenant'}>
					<TextAreaField
						id={`${prefix()}-help`}
						label={t('docTemplate.help')}
						rows={2}
						maxLength={DOCUMENT_SECTION_HELP_MAX_LENGTH}
						value={props.section.help}
						onInput={(help: string) => props.update({ help })}
						hint={<Hint>{t('docTemplate.helpHint')}</Hint>}
					/>
				</Show>
				<MultiSelectField
					id={`${prefix()}-blocks`}
					label={t('docTemplate.blocks')}
					values={props.section.blocks}
					sortable
					onChange={(values: string[]) =>
						props.update({ blocks: values as DocumentDataBlock[] })
					}
					options={DOCUMENT_DATA_BLOCKS.filter(offered).map(
						(block: DocumentDataBlock) => ({
							value: block,
							label: t(BLOCK_LABELS[block]),
						}),
					)}
					hint={
						<Show
							when={props.section.blocks.length > 0}
							fallback={<Hint>{t('docTemplate.blocksHint')}</Hint>}
						>
							<ul class="field-hint doc-template-block-hints">
								<For each={props.section.blocks}>
									{(block: DocumentDataBlock) => (
										<li>
											<strong>{t(BLOCK_LABELS[block])}:</strong>{' '}
											{t(BLOCK_HINTS[block])}
										</li>
									)}
								</For>
							</ul>
						</Show>
					}
				/>
			</Show>
		</section>
	)
}

type AsideView = 'outline' | 'preview'

/** Document template create (`id` omitted) or edit form. */
function DocumentTemplateForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal(queryParam('name'))
	const [description, setDescription] = createSignal('')
	const [cover, setCover] = createSignal(true)
	const [toc, setToc] = createSignal(true)
	const [numbered, setNumbered] = createSignal(true)
	const [pageBreaks, setPageBreaks] = createSignal(false)
	const [landscape, setLandscape] = createSignal(false)
	const [sections, setSections] = createSignal<DocumentTemplateSection[]>([blankSection([])])

	const fields = (): string =>
		JSON.stringify([
			name(),
			description(),
			cover(),
			toc(),
			numbered(),
			pageBreaks(),
			landscape(),
			sections(),
		])
	/** The fields as last loaded, saved or reset. */
	let pristine = fields()
	useLeaveGuard(
		() => fields() !== pristine,
		() => t('common.confirmDiscard'),
	)
	/** Saved fields may be left without asking. */
	function settle<T>(res: Result<T, Error>): Result<T, Error> {
		if (Result.isOk(res)) {
			pristine = fields()
		}
		return res
	}

	const form = useEntityForm({
		id: props.id,
		load: fetch_document_template,
		fill: (row: DocumentTemplateRow) => {
			setName(row.name)
			setDescription(row.description ?? '')
			setCover(row.cover)
			setToc(row.toc)
			setNumbered(row.numbered)
			setPageBreaks(row.page_breaks)
			setLandscape(row.landscape)
			setSections(row.sections)
			setOpened(new Set<string>())
			setRemoved(null)
			pristine = fields()
		},
	})
	const prefix = form.editing ? 'doc-template-edit' : 'doc-template'
	const backTo = useFormReturnRoute('/document-templates', props.id)

	function reset(): void {
		setName('')
		setDescription('')
		setCover(true)
		setToc(true)
		setNumbered(true)
		setPageBreaks(false)
		setLandscape(false)
		const first = blankSection([])
		setSections([first])
		setOpened(new Set([first.key]))
		setRemoved(null)
		pristine = fields()
	}

	/** Sections whose fields show; the others are only their heading. */
	const [opened, setOpened] = createSignal<ReadonlySet<string>>(
		new Set(untrack(sections).map((section: DocumentTemplateSection) => section.key)),
	)
	const [removed, setRemoved] = createSignal<{
		section: DocumentTemplateSection
		index: number
	} | null>(null)
	const [view, setView] = createSignal<AsideView>('outline')
	/** The section worked on, for the preview. */
	const [active, setActive] = createSignal<string | null>(null)
	const keys = createMemo((): string[] =>
		sections().map((section: DocumentTemplateSection) => section.key),
	)
	const numbers = createMemo((): string[] => sectionNumbers(sections()))

	function setOpen(key: string, open: boolean): void {
		setOpened((set: ReadonlySet<string>) => {
			const next = new Set(set)
			if (open) {
				next.add(key)
			} else {
				next.delete(key)
			}
			return next
		})
	}

	/** Changes the list; the first section is always a chapter. */
	function arrange(change: (list: DocumentTemplateSection[]) => void): void {
		setSections((list: DocumentTemplateSection[]) => {
			const next = [...list]
			change(next)
			return next.map((section: DocumentTemplateSection, i: number) =>
				i === 0 && section.level !== 1 ? { ...section, level: 1 } : section,
			)
		})
	}

	function update(key: string, patch: Partial<DocumentTemplateSection>): void {
		setSections((list: DocumentTemplateSection[]) =>
			list.map((section: DocumentTemplateSection) =>
				section.key === key ? { ...section, ...patch } : section,
			),
		)
	}

	function move(index: number, by: -1 | 1): void {
		arrange((list) => {
			list.splice(index + by, 0, ...list.splice(index, 1))
		})
	}

	function insert(index: number, section: DocumentTemplateSection): void {
		arrange((list) => {
			list.splice(index, 0, section)
		})
	}

	function remove(index: number): void {
		const section = sections()[index]
		if (section) {
			arrange((list) => {
				list.splice(index, 1)
			})
			setRemoved({ section, index })
		}
	}

	function undoRemove(): void {
		const last = removed()
		if (last) {
			insert(Math.min(last.index, sections().length), last.section)
			setRemoved(null)
			document.querySelector<HTMLElement>(`#${headingId(last.section.key)}`)?.focus()
		}
	}

	/** Adds a section at `index`: like `source`, or a blank one of `level`. */
	function add(index: number, level: 1 | 2 = 1, source?: DocumentTemplateSection): void {
		const blank = blankSection(keys())
		insert(index, source ? { ...source, key: blank.key } : { ...blank, level })
		setOpen(blank.key, true)
		const heading = document.querySelector<HTMLElement>(`#${headingId(blank.key)}`)
		heading?.focus()
		if (heading instanceof HTMLInputElement) {
			heading.select()
		}
	}

	function goTo(key: string): void {
		setOpen(key, true)
		document.querySelector(`#doc-template-section-${key}`)?.scrollIntoView({ block: 'start' })
		document.querySelector<HTMLElement>(`#${headingId(key)}`)?.focus({ preventScroll: true })
	}

	/** The document as sent to the server. */
	const documentBody = (): Pick<
		Required<DocumentTemplateCreate>,
		'cover' | 'toc' | 'numbered' | 'page_breaks' | 'landscape' | 'sections'
	> => ({
		cover: cover(),
		toc: toc(),
		numbered: numbered(),
		page_breaks: pageBreaks(),
		landscape: landscape(),
		sections: sections().map((section: DocumentTemplateSection) => ({
			...section,
			heading: section.heading.trim(),
			// Only what the text source uses is kept.
			template: section.text === 'none' ? '' : section.template,
			help: section.text === 'tenant' ? section.help.trim() : '',
		})),
	})

	/** The unsaved template; names still to be filled in get a stand-in. */
	const previewDraft = (): DocumentTemplateCreate => {
		const body = documentBody()
		return {
			...body,
			name: name().trim() || t('docTemplate.newDocument'),
			sections: body.sections.map((section: DocumentTemplateSection) => ({
				...section,
				heading: section.heading || t('docTemplate.newSection'),
				help: '',
			})),
		}
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			body: (values: FormValues) => ({
				name: values.name,
				description: text(description()),
				...documentBody(),
			}),
			create: async (body: DocumentTemplateCreate) =>
				settle(await create_document_template(body)),
			update: async (id: number, patch: DocumentTemplateUpdate) =>
				settle(await update_document_template(id, patch)),
			navigateTo: backTo(),
			reset,
		})
	}

	const views = (): SegmentedControlOption<AsideView>[] => [
		{ value: 'outline', label: t('docTemplate.outline') },
		{ value: 'preview', label: t('docPreview.title') },
	]

	return (
		<FormPage
			form={form}
			title={form.editing ? t('docTemplate.editTitle') : t('docTemplate.addTitle')}
			name={form.record()?.name}
			loadingText={t('docTemplate.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
			aside={
				<div
					class="doc-template-aside"
					classList={{ 'doc-template-aside-preview': view() === 'preview' }}
				>
					<SegmentedControl
						ariaLabel={t('docTemplate.asideView')}
						value={view()}
						options={views()}
						onChange={setView}
					/>
					<Show
						when={view() === 'outline'}
						fallback={
							<DocumentPreview
								id="doc-template-preview"
								sections={sections()}
								source={{ draft: previewDraft() }}
								section={active()}
								onSelect={goTo}
							/>
						}
					>
						<ol class="document-outline">
							<For each={sections()}>
								{(section: DocumentTemplateSection, index: () => number) => (
									<li classList={{ 'document-outline-sub': section.level === 2 }}>
										<button type="button" onClick={() => goTo(section.key)}>
											<span>
												{numbers()[index()]}{' '}
												{section.heading || t('docTemplate.newSection')}
											</span>
										</button>
									</li>
								)}
							</For>
						</ol>
						<h3>{t('docTemplate.placeholders')}</h3>
						<TokenReference />
						<h3>{t('docTemplate.blocks')}</h3>
						<BlockReference />
					</Show>
				</div>
			}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('docTemplate.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<DescriptionField
				id={`${prefix}-description`}
				value={description()}
				onInput={setDescription}
			/>
			<CheckboxField
				id={`${prefix}-cover`}
				label={t('docTemplate.cover')}
				checked={cover()}
				onChange={setCover}
			/>
			<CheckboxField
				id={`${prefix}-toc`}
				label={t('docTemplate.toc')}
				checked={toc()}
				onChange={setToc}
			/>
			<CheckboxField
				id={`${prefix}-numbered`}
				label={t('docTemplate.numbered')}
				checked={numbered()}
				onChange={setNumbered}
			/>
			<CheckboxField
				id={`${prefix}-page-breaks`}
				label={t('docTemplate.pageBreaks')}
				checked={pageBreaks()}
				onChange={setPageBreaks}
			/>
			<CheckboxField
				id={`${prefix}-landscape`}
				label={t('docTemplate.landscape')}
				checked={landscape()}
				onChange={setLandscape}
				title={t('docTemplate.landscapeHint')}
			/>
			<FormSection title={t('docTemplate.sections')}>
				<Hint>
					{t('docTemplate.exportedPerHint', { subject: exportedPer(sections()) })}
				</Hint>
				<For each={keys()}>
					{(key: string, index: () => number) => {
						const section = createMemo(
							(before: DocumentTemplateSection): DocumentTemplateSection =>
								sections().find((s: DocumentTemplateSection) => s.key === key) ??
								before,
							blankSection([]),
						)
						return (
							<SectionEditor
								section={section()}
								object={templateNeeds(sections()).object}
								number={numbers()[index()] ?? ''}
								index={index()}
								count={keys().length}
								open={opened().has(key)}
								onToggle={() => setOpen(key, !opened().has(key))}
								update={(patch: Partial<DocumentTemplateSection>) =>
									update(key, patch)
								}
								move={(by: -1 | 1) => move(index(), by)}
								add={(copy: boolean) =>
									add(index() + 1, section().level, copy ? section() : undefined)
								}
								remove={() => remove(index())}
								onActive={() => setActive(key)}
							/>
						)
					}}
				</For>
				<div class="form-actions">
					<button
						type="button"
						disabled={keys().length >= DOCUMENT_TEMPLATE_MAX_SECTIONS}
						onClick={() => add(keys().length)}
					>
						<IconLabel icon={IconPlus}>{t('docTemplate.addSection')}</IconLabel>
					</button>
					<div role="status">
						<Show when={removed()}>
							{(last: () => { section: DocumentTemplateSection }) => (
								<>
									{t('docTemplate.sectionRemoved', {
										name: last().section.heading || t('docTemplate.newSection'),
									})}{' '}
									<button
										type="button"
										disabled={keys().length >= DOCUMENT_TEMPLATE_MAX_SECTIONS}
										onClick={undoRemove}
									>
										{t('docTemplate.undo')}
									</button>
								</>
							)}
						</Show>
					</div>
				</div>
			</FormSection>
		</FormPage>
	)
}

/** /document-templates/add — document template create form. */
export function DocumentTemplateAddPage(): JSX.Element {
	return <DocumentTemplateForm />
}

/** /document-templates/:id/edit — document template edit form. */
export function DocumentTemplateEditPage(props: { id: number }): JSX.Element {
	return <DocumentTemplateForm id={props.id} />
}
