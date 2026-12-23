import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	DOCUMENT_DATA_BLOCKS,
	DOCUMENT_SECTION_HELP_MAX_LENGTH,
	DOCUMENT_TEMPLATE_MAX_SECTIONS,
	DOCUMENT_TEXT_MAX_LENGTH,
	DOCUMENT_TEXT_MODES,
	type DocumentDataBlock,
	type DocumentTemplateSection,
	type DocumentTextMode,
	newSectionKey,
	unknownTokens,
} from 'shared/src/documents'
import type { DocumentTemplateCreate, DocumentTemplateUpdate } from 'shared/src/types'
import { createSignal, For, Index, type JSX, Show } from 'solid-js'
import {
	create_document_template,
	type DocumentTemplateRow,
	fetch_document_template,
	update_document_template,
} from '../../api/document_templates'
import {
	CheckboxField,
	DescriptionField,
	FormPage,
	FormSection,
	Hint,
	MultiSelectField,
	NameField,
	SelectField,
	TextAreaField,
	TextField,
} from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t } from '../../i18n'
import { type FormValues, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { queryParam, useFormReturnRoute, useLeaveGuard } from '../../lib/router'
import {
	BLOCK_HINTS,
	BLOCK_LABELS,
	BlockReference,
	sectionNumbers,
	TEXT_MODE_LABELS,
	TokenReference,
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

/** One section's fields, with buttons to move and remove it. */
function SectionEditor(props: {
	section: DocumentTemplateSection
	number: string
	index: number
	count: number
	update: (patch: Partial<DocumentTemplateSection>) => void
	move: (by: -1 | 1) => void
	remove: () => void
}): JSX.Element {
	const prefix = (): string => `doc-template-section-${props.section.key}`
	const unknown = (): string[] => unknownTokens(props.section.template)
	return (
		<fieldset class="doc-template-section card">
			<legend>
				{props.number} {props.section.heading || t('docTemplate.newSection')}
			</legend>
			<div class="doc-template-section-tools">
				<button
					type="button"
					class="icon-btn"
					disabled={props.index === 0}
					aria-label={t('docTemplate.moveUp')}
					title={t('docTemplate.moveUp')}
					onClick={() => props.move(-1)}
				>
					<IconArrowUp size={16} aria-hidden="true" />
				</button>
				<button
					type="button"
					class="icon-btn"
					disabled={props.index === props.count - 1}
					aria-label={t('docTemplate.moveDown')}
					title={t('docTemplate.moveDown')}
					onClick={() => props.move(1)}
				>
					<IconArrowDown size={16} aria-hidden="true" />
				</button>
				<button
					type="button"
					class="icon-btn icon-btn-danger"
					aria-label={t('docTemplate.removeSection')}
					title={t('docTemplate.removeSection')}
					onClick={() => props.remove()}
				>
					<IconTrash size={16} aria-hidden="true" />
				</button>
			</div>
			<TextField
				id={`${prefix()}-heading`}
				label={t('docTemplate.heading')}
				value={props.section.heading}
				maxLength={200}
				required
				onInput={(heading: string) => props.update({ heading })}
			/>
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
				<TextAreaField
					id={`${prefix()}-template`}
					label={
						props.section.text === 'fixed'
							? t('docTemplate.fixedText')
							: t('docTemplate.startingText')
					}
					rows={6}
					maxLength={DOCUMENT_TEXT_MAX_LENGTH}
					value={props.section.template}
					onInput={(template: string) => props.update({ template })}
					hint={
						<Hint>
							{unknown().length > 0
								? t('docTemplate.unknownTokens', {
										tokens: unknown()
											.map((token: string) => `{{${token}}}`)
											.join(', '),
									})
								: t('docTemplate.templateHint')}
						</Hint>
					}
				/>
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
				options={DOCUMENT_DATA_BLOCKS.map((block: DocumentDataBlock) => ({
					value: block,
					label: t(BLOCK_LABELS[block]),
				}))}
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
		</fieldset>
	)
}

/** Document template create (`id` omitted) or edit form. */
function DocumentTemplateForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal(queryParam('name'))
	const [description, setDescription] = createSignal('')
	const [cover, setCover] = createSignal(true)
	const [toc, setToc] = createSignal(true)
	const [numbered, setNumbered] = createSignal(true)
	const [sections, setSections] = createSignal<DocumentTemplateSection[]>([blankSection([])])

	const fields = (): string =>
		JSON.stringify([name(), description(), cover(), toc(), numbered(), sections()])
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
			setSections(row.sections)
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
		setSections([blankSection([])])
		pristine = fields()
	}

	function update(index: number, patch: Partial<DocumentTemplateSection>): void {
		setSections((list: DocumentTemplateSection[]) =>
			list.map((section: DocumentTemplateSection, i: number) =>
				i === index ? { ...section, ...patch } : section,
			),
		)
	}

	function move(index: number, by: -1 | 1): void {
		setSections((list: DocumentTemplateSection[]) => {
			const next = [...list]
			const [moved] = next.splice(index, 1)
			if (moved) {
				next.splice(index + by, 0, moved)
			}
			// The first section is always a chapter.
			return next.map((section: DocumentTemplateSection, i: number) =>
				i === 0 ? { ...section, level: 1 } : section,
			)
		})
	}

	function remove(index: number): void {
		setSections((list: DocumentTemplateSection[]) =>
			list
				.filter((_, i: number) => i !== index)
				.map((section: DocumentTemplateSection, i: number) =>
					i === 0 ? { ...section, level: 1 } : section,
				),
		)
	}

	function add(): void {
		setSections((list: DocumentTemplateSection[]) => [
			...list,
			blankSection(list.map((section: DocumentTemplateSection) => section.key)),
		])
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			body: (values: FormValues) => ({
				name: values.name,
				description: text(description()),
				cover: cover(),
				toc: toc(),
				numbered: numbered(),
				sections: sections().map((section: DocumentTemplateSection) => ({
					...section,
					heading: section.heading.trim(),
					// Only what the text source uses is kept.
					template: section.text === 'none' ? '' : section.template,
					help: section.text === 'tenant' ? section.help.trim() : '',
				})),
			}),
			create: async (body: DocumentTemplateCreate) =>
				settle(await create_document_template(body)),
			update: async (id: number, patch: DocumentTemplateUpdate) =>
				settle(await update_document_template(id, patch)),
			navigateTo: backTo(),
			reset,
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('docTemplate.editTitle') : t('docTemplate.addTitle')}
			name={form.record()?.name}
			loadingText={t('docTemplate.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
			aside={
				<div class="doc-template-aside">
					<h3>{t('docTemplate.placeholders')}</h3>
					<TokenReference />
					<h3>{t('docTemplate.blocks')}</h3>
					<BlockReference />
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
			<FormSection title={t('docTemplate.sections')}>
				<Index each={sections()}>
					{(section: () => DocumentTemplateSection, index: number) => (
						<SectionEditor
							section={section()}
							number={sectionNumbers(sections())[index] ?? ''}
							index={index}
							count={sections().length}
							update={(patch: Partial<DocumentTemplateSection>) =>
								update(index, patch)
							}
							move={(by: -1 | 1) => move(index, by)}
							remove={() => remove(index)}
						/>
					)}
				</Index>
				<div class="form-actions">
					<button
						type="button"
						disabled={sections().length >= DOCUMENT_TEMPLATE_MAX_SECTIONS}
						onClick={add}
					>
						<IconLabel icon={IconPlus}>{t('docTemplate.addSection')}</IconLabel>
					</button>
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
