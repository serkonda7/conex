import { IconCopy } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { buildAiPrompt } from 'shared/src/ai_prompt'
import type { ImportRowResult } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import {
	type DeviceTypeListRow,
	fetch_all_device_types,
	fetch_manufacturers,
	update_device_type,
} from '../../api/templates'
import { upload_yaml } from '../../api/transfer'
import { DataTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import { Field, row_options, SelectField, TextField } from '../../components/form'
import { t, tp } from '../../i18n'
import { createRows } from '../../lib/resource'
import { navigate, parseId, queryParam } from '../../lib/router'
import { AiUpdateDialog } from './ai_update_dialog'
import { findSimilarTypes } from './similar'

/** Similar existing types linked in the hint; the hint's count covers all of them. */
const MAX_SIMILAR_LINKS = 5

const SAMPLE_YAML = `manufacturer: Acme
model: Example Switch 48
u_height: 1
is_full_depth: true
interfaces:
  - name: GigabitEthernet
    type: 1000base-t
`

/**
 * /device-types/import — NetBox YAML import for device types (no manual add form).
 * Posts the file text as `{ yaml }` JSON. The import is all-or-nothing: if any
 * document fails, nothing is created and the response reports per-row errors
 * below. The pasted text is kept on failure; rows clashing with an existing
 * device type offer to update it with the pasted YAML or to rename it. The AI
 * prompt form hints at existing types similar to the typed model before one
 * gets generated.
 */
export function DeviceTypeImportPage(): JSX.Element {
	const [promptManufacturerId, setPromptManufacturerId] = createSignal('')
	// `?name=` comes from the search typed into an opener's dropdown.
	const [promptModel, setPromptModel] = createSignal(queryParam('name'))
	const [copyingPrompt, setCopyingPrompt] = createSignal(false)
	const [promptCopied, setPromptCopied] = createSignal(false)
	const [promptError, setPromptError] = createSignal<string | null>(null)
	const [yamlText, setYamlText] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)
	const [importing, setImporting] = createSignal(false)
	const [results, setResults] = createSignal<ImportRowResult[] | null>(null)
	const [created, setCreated] = createSignal(0)
	const [failed, setFailed] = createSignal(0)
	/** Existing device type ids renamed since the last import, with their new model. */
	const [renamedTypes, setRenamedTypes] = createSignal<Record<number, string>>({})
	const [renameDraft, setRenameDraft] = createSignal<{ id: number; model: string } | null>(null)
	const [renamingType, setRenamingType] = createSignal(false)
	const [updatingType, setUpdatingType] = createSignal<{ id: number; model: string } | null>(null)
	const [manufacturers, { refetch: refetchManufacturers }] = createRows(
		fetch_manufacturers,
		setPromptError,
	)
	const [roles] = createRows(fetch_device_roles, setPromptError)
	const [deviceTypes] = createRows(fetch_all_device_types, setPromptError)
	const similarTypes = createMemo(() =>
		findSimilarTypes(promptModel(), parseId(promptManufacturerId()), deviceTypes() ?? []),
	)

	/** Name of the manufacturer picked for the AI prompt, `''` when none. */
	function promptManufacturer(): string {
		const id = parseId(promptManufacturerId())
		return manufacturers()?.find((m) => m.id === id)?.name ?? ''
	}

	function resetPromptFeedback(): void {
		setPromptCopied(false)
		setPromptError(null)
	}

	async function handleCopyPrompt(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const manufacturer = promptManufacturer().trim()
		const model = promptModel().trim()
		if (!manufacturer || !model || copyingPrompt()) {
			return
		}
		resetPromptFeedback()
		setCopyingPrompt(true)
		const res = await Result.tryPromise({
			try: () =>
				navigator.clipboard.writeText(buildAiPrompt(manufacturer, model, roles() ?? [])),
			catch: () => new Error(t('import.promptCopyFailed')),
		})
		setCopyingPrompt(false)
		if (Result.isError(res)) {
			setPromptError(res.error.message)
			return
		}
		setPromptCopied(true)
	}

	async function handleRenameType(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const draft = renameDraft()
		if (draft === null) {
			return
		}
		setError(null)
		setRenamingType(true)
		const res = await update_device_type(draft.id, { model: draft.model })
		setRenamingType(false)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		setRenamedTypes((prev) => ({ ...prev, [draft.id]: res.value.model }))
		setRenameDraft(null)
	}

	function RenameExisting(props: { id: number; model: string }): JSX.Element {
		return (
			<Show
				when={renamedTypes()[props.id] === undefined}
				fallback={t('import.deviceTypeRenamed', {
					name: props.model,
					newName: renamedTypes()[props.id] ?? '',
				})}
			>
				<Show
					when={renameDraft()?.id === props.id}
					fallback={
						<>
							<button
								type="button"
								disabled={renamingType()}
								onClick={() =>
									setUpdatingType({ id: props.id, model: props.model })
								}
							>
								{t('import.updateExisting')}
							</button>{' '}
							<button
								type="button"
								disabled={renamingType()}
								onClick={() => setRenameDraft({ id: props.id, model: props.model })}
							>
								{t('import.renameExisting')}
							</button>
						</>
					}
				>
					<form class="import-rename" onSubmit={handleRenameType}>
						<input
							type="text"
							aria-label={t('import.newName')}
							value={renameDraft()?.model ?? ''}
							onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
								setRenameDraft({ id: props.id, model: e.currentTarget.value })
							}
							required
						/>
						<button
							type="submit"
							disabled={
								renamingType() ||
								!renameDraft()?.model.trim() ||
								renameDraft()?.model.trim() === props.model
							}
						>
							{t('import.rename')}
						</button>
						<button
							type="button"
							disabled={renamingType()}
							onClick={() => setRenameDraft(null)}
						>
							{t('common.cancel')}
						</button>
					</form>
				</Show>
			</Show>
		)
	}

	async function handleImport(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setError(null)
		setResults(null)
		setRenamedTypes({})
		setRenameDraft(null)
		if (!yamlText().trim()) {
			setError(t('import.pasteFirst'))
			return
		}
		setImporting(true)
		const res = await upload_yaml(yamlText())
		setImporting(false)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		setCreated(res.value.created)
		setFailed(res.value.failed)
		setResults(res.value.rows)
		if (res.value.failed === 0) {
			setYamlText('')
		}
	}

	return (
		<div class="form-page device-type-import-page">
			<form
				class="import-prompt-form"
				onSubmit={handleCopyPrompt}
				aria-labelledby="device-type-prompt-title"
				aria-describedby="device-type-prompt-hint"
			>
				<h3 id="device-type-prompt-title">{t('import.aiTitle')}</h3>
				<p class="field-hint import-prompt-hint" id="device-type-prompt-hint">
					{t('import.aiHint')}
				</p>
				<div class="import-prompt-controls">
					<SelectField
						id="device-type-prompt-manufacturer"
						label={tp('entity.manufacturer', 1)}
						value={promptManufacturerId()}
						onChange={(value: string) => {
							setPromptManufacturerId(value)
							resetPromptFeedback()
						}}
						options={row_options(manufacturers() ?? [])}
						emptyLabel={t('deviceType.manufacturerPlaceholder')}
						add={{ label: tp('entity.manufacturer', 1), href: '/manufacturers/add' }}
						reload={refetchManufacturers}
						required
						autofocus
						disabled={copyingPrompt()}
					/>
					<TextField
						id="device-type-prompt-model"
						label={t('common.model')}
						value={promptModel()}
						onInput={(value: string) => {
							setPromptModel(value)
							resetPromptFeedback()
						}}
						maxLength={100}
						required
						disabled={copyingPrompt()}
					/>
					<button
						type="submit"
						class="import-copy-prompt"
						title={
							promptManufacturer().trim() && promptModel().trim()
								? t('import.copyPromptFor', {
										manufacturer: promptManufacturer().trim(),
										model: promptModel().trim(),
									})
								: t('import.copyPrompt')
						}
						disabled={
							copyingPrompt() || !promptManufacturer().trim() || !promptModel().trim()
						}
					>
						<IconCopy size={16} aria-hidden="true" /> {t('import.copyPrompt')}
					</button>
				</div>
				<Show when={similarTypes().length > 0}>
					<div class="field-hint" role="status">
						{t('import.similarTypes', { count: similarTypes().length })}
						<ul class="import-similar-types">
							<For each={similarTypes().slice(0, MAX_SIMILAR_LINKS)}>
								{(type: DeviceTypeListRow) => (
									<li>
										<a href={`/device-types/${type.id}`}>{type.model}</a>
									</li>
								)}
							</For>
						</ul>
					</div>
				</Show>
				<InlineError message={promptError()} alert />
				<Show when={promptCopied()}>
					<p class="text-success" role="status">
						{t('import.promptCopied')}
					</p>
				</Show>
			</form>
			<h2>{t('import.title')}</h2>
			<form class="form-stacked" onSubmit={handleImport}>
				<Field label={t('import.data')} for="device-type-import-text">
					<textarea
						id="device-type-import-text"
						class="import-data"
						rows={10}
						placeholder={SAMPLE_YAML}
						value={yamlText()}
						onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) =>
							setYamlText(e.currentTarget.value)
						}
					/>
				</Field>
				<InlineError message={error()} alert />
				<div class="form-actions">
					<button type="submit" disabled={importing()}>
						{importing() ? t('import.importing') : t('import.import')}
					</button>
					<button
						type="button"
						onClick={() => navigate('/device-types', { back: true })}
						disabled={importing()}
					>
						{t('common.cancel')}
					</button>
				</div>
			</form>

			<Show when={results() !== null}>
				<h3>{t('import.result', { created: created(), failed: failed() })}</h3>
				<InlineError message={failed() > 0 ? t('import.rolledBack') : null} alert />
				<DataTable
					rows={() => results() ?? []}
					getRowId={(r: ImportRowResult): number => r.row}
					columns={[
						{
							key: 'row',
							label: t('import.row'),
							getValue: (r: ImportRowResult): number => r.row,
						},
						{
							key: 'status',
							label: t('common.status'),
							getValue: (r: ImportRowResult): JSX.Element => {
								if (r.ok) {
									return (
										<span class="badge badge-active">
											{t('import.created')}
										</span>
									)
								}
								// Valid rows rolled back because another row failed.
								if (r.error === null) {
									return (
										<span class="badge badge-planned">
											{t('import.notImported')}
										</span>
									)
								}
								return (
									<span class="badge badge-decommissioned">
										{t('import.failed')}
									</span>
								)
							},
						},
						{
							key: 'id',
							label: t('import.id'),
							getValue: (r: ImportRowResult): string =>
								r.id === null ? '—' : String(r.id),
						},
						{
							key: 'error',
							label: t('import.error'),
							getValue: (r: ImportRowResult): JSX.Element => {
								const existing = r.existing_device_type
								if (existing !== undefined) {
									return (
										<span>
											{r.error} <RenameExisting {...existing} />
										</span>
									)
								}
								return r.error ?? '—'
							},
						},
					]}
					emptyContent={<Empty message={t('import.noRows')} />}
				/>
			</Show>
			<Show when={updatingType()} keyed>
				{(target: { id: number; model: string }) => (
					<AiUpdateDialog
						device_type_id={target.id}
						model={target.model}
						initial_yaml={yamlText()}
						on_applied={() => {
							setUpdatingType(null)
							setYamlText('')
							setResults(null)
						}}
						on_close={() => setUpdatingType(null)}
					/>
				)}
			</Show>
		</div>
	)
}
