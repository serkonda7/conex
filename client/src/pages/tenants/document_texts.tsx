/**
 * Document texts on the tenant page: the hand-written Markdown chapters of the
 * customer documents (backup and restore plan, BCM concept). Pick a document,
 * edit its sections, save each section on its own. Read-only without edit.
 */
import {
	DOCUMENT_TEXT_KINDS,
	DOCUMENT_TEXT_MAX_LENGTH,
	DOCUMENT_TEXT_SECTIONS,
	type DocumentTextKind,
	type DocumentTextSection,
} from 'shared/src/documents'
import { createEffect, createSignal, For, type JSX, on, Show } from 'solid-js'
import { fetch_document_texts, save_document_text } from '../../api/document_texts'
import { InlineError } from '../../components/feedback'
import { Hint, SelectField, TextAreaField } from '../../components/form'
import type { MessageKey } from '../../i18n'
import { t } from '../../i18n'
import { createRowsFor, useAction } from '../../lib/resource'
import { canGlobal } from '../../lib/session'

/** Message keys of the document kinds. */
const KIND_KEYS: Record<DocumentTextKind, MessageKey> = {
	backup_plan: 'docText.kind.backup_plan',
	bcm_concept: 'docText.kind.bcm_concept',
}

/** Message keys of the section titles (shared where a title is the same). */
const SECTION_KEYS: Record<DocumentTextSection, MessageKey> = {
	introduction: 'docText.sec.introduction',
	scope: 'docText.sec.scope',
	critical_processes: 'docText.sec.critical_processes',
	emergency_organisation: 'docText.sec.emergency_organisation',
	escalation: 'docText.sec.escalation',
	recovery_strategy: 'docText.sec.recovery_strategy',
	communication: 'docText.sec.communication',
	tests_and_reviews: 'docText.sec.tests_and_reviews',
	backup_strategy: 'docText.sec.backup_strategy',
	restore_procedure: 'docText.sec.restore_procedure',
	notes: 'docText.sec.notes',
}

/** One section's editor: a Markdown textarea with its own save. */
function SectionText(props: {
	tenantId: number
	kind: DocumentTextKind
	section: DocumentTextSection
	/** Saved body of the section ('' when none). */
	stored: string
	editable: boolean
	setError: (message: string | null) => void
	on_saved: () => Promise<void>
}): JSX.Element {
	const [draft, setDraft] = createSignal(props.stored)
	// Another save or reload replaces the saved body; the draft follows it.
	createEffect(
		on(
			() => props.stored,
			(stored: string) => setDraft(stored),
			{ defer: true },
		),
	)
	const action = useAction(props.setError)
	const dirty = (): boolean => draft() !== props.stored
	const label = (): string => t(SECTION_KEYS[props.section])
	const fieldId = `document-text-${props.kind}-${props.section}`

	async function handleSave(): Promise<void> {
		const saved = await action.run(() =>
			save_document_text(props.tenantId, props.kind, props.section, draft()),
		)
		if (saved) {
			await props.on_saved()
		}
	}

	return (
		<div class="document-text-section">
			<TextAreaField
				id={fieldId}
				label={label()}
				rows={6}
				maxLength={DOCUMENT_TEXT_MAX_LENGTH}
				value={draft()}
				onInput={setDraft}
				disabled={!props.editable}
				hint={t('docText.markdown')}
			/>
			<Show when={props.editable}>
				<div class="form-actions">
					<button
						type="button"
						disabled={!dirty() || action.pending()}
						onClick={() => void handleSave()}
					>
						{action.pending() ? t('common.saving') : t('common.save')}
					</button>
				</div>
			</Show>
		</div>
	)
}

/** The sections of one document kind, with their stored texts. */
function KindSections(props: {
	tenantId: number
	kind: DocumentTextKind
	setError: (message: string | null) => void
}): JSX.Element {
	const [texts, { refetch }] = createRowsFor(
		() => props.kind,
		(kind: DocumentTextKind) => fetch_document_texts(props.tenantId, kind),
		props.setError,
	)
	const storedOf = (section: DocumentTextSection): string =>
		(texts() ?? []).find((row) => row.section === section)?.body ?? ''
	return (
		<For each={[...DOCUMENT_TEXT_SECTIONS[props.kind]] as DocumentTextSection[]}>
			{(section: DocumentTextSection) => (
				<SectionText
					tenantId={props.tenantId}
					kind={props.kind}
					section={section}
					stored={storedOf(section)}
					// Like other tenant edits: global users only.
					editable={canGlobal('edit')}
					setError={props.setError}
					on_saved={() => refetch()}
				/>
			)}
		</For>
	)
}

/** Card of the tenant page: the document picker and the sections of the picked one. */
export function DocumentTextsCard(props: { tenantId: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [kind, setKind] = createSignal<DocumentTextKind>('backup_plan')
	return (
		<section class="card document-texts" aria-labelledby="tenant-document-texts">
			<h3 id="tenant-document-texts">{t('docText.section')}</h3>
			<Hint>{t('docText.hint')}</Hint>
			<SelectField
				id="document-text-kind"
				label={t('docText.document')}
				value={kind()}
				onChange={(value: string) => setKind(value as DocumentTextKind)}
				options={DOCUMENT_TEXT_KINDS.map((k: DocumentTextKind) => ({
					value: k,
					label: t(KIND_KEYS[k]),
				}))}
			/>
			<Show when={kind()} keyed>
				{(current: DocumentTextKind) => (
					<KindSections tenantId={props.tenantId} kind={current} setError={setError} />
				)}
			</Show>
			<InlineError message={error()} />
		</section>
	)
}
