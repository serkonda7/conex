/**
 * /global-settings — installation-wide settings for global `settings.manage`
 * holders: the default AI model and effort, the model and effort pairs users may
 * pick instead, and the cutoff of the billing periods.
 */
import { Result } from 'better-result'
import {
	AI_DEFAULT_MODEL,
	AI_EFFORTS,
	type AiChoiceJson,
	type AiEffort,
	BILLING_CUTOFF_LAST_FRIDAY,
	type BillingCutoff,
} from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import { createResource, createSignal, type JSX, Show } from 'solid-js'
import {
	type AiModelJson,
	fetch_ai_models,
	fetch_global_settings,
	type GlobalSettingsJson,
	save_global_settings,
} from '../../api/global_settings'
import { ContactListField, RowSelect } from '../../components/contacts'
import { InlineError, Loading } from '../../components/feedback'
import { type FormOption, Hint, SelectField, TextField } from '../../components/form'
import { t } from '../../i18n'
import { aiEffortLabel } from '../../i18n/labels'
import { useAction } from '../../lib/resource'
import { SettingsSection } from '../integrations/detail_parts'

/** Highest fixed cutoff day: one every month has. */
const MAX_CUTOFF_DAY = 28

/** Cutoff choices besides the empty one (the month's last day). */
function cutoffOptions(): FormOption[] {
	return [
		{ value: BILLING_CUTOFF_LAST_FRIDAY, label: t('billing.cutoffLastFriday') },
		...Array.from({ length: MAX_CUTOFF_DAY }, (_, i) => ({
			value: String(i + 1),
			label: t('billing.cutoffDayOption', { day: i + 1 }),
		})),
	]
}

/** Picker value of a cutoff; `''` = the month's last day. */
function cutoffValue(cutoff: BillingCutoff | null): string {
	return cutoff === null ? '' : String(cutoff)
}

/** Cutoff of a picker value. */
function cutoffOf(value: string): BillingCutoff | null {
	if (value === '') {
		return null
	}
	return value === BILLING_CUTOFF_LAST_FRIDAY ? BILLING_CUTOFF_LAST_FRIDAY : Number(value)
}

/** Picker options: the provider's models, plus a stored one it no longer lists. */
function modelOptions(models: readonly AiModelJson[], current: AiModelJson): FormOption[] {
	const listed = models.map((m) => ({
		value: m.id,
		label: m.name,
		...(m.name !== m.id && { detail: m.id }),
	}))
	return current.id === '' || models.some((m) => m.id === current.id)
		? listed
		: [{ value: current.id, label: current.name }, ...listed]
}

const EFFORT_OPTIONS = (): { value: string; label: string }[] =>
	AI_EFFORTS.map((e) => ({ value: e, label: aiEffortLabel(e) }))

/** Effort of a picker value; `''` = the model's default. */
const effortOf = (value: string): AiEffort | null => (value === '' ? null : (value as AiEffort))

/** One offered pair: a model and an effort picker, or a typed model id without the list. */
function ChoiceRow(props: {
	id: string
	entry: AiChoiceJson
	update: (patch: Partial<AiChoiceJson>) => void
	models: AiModelJson[] | null
}): JSX.Element {
	return (
		<>
			<Show
				when={props.models}
				fallback={
					<input
						id={props.id}
						aria-label={t('globalSettings.choiceModel')}
						value={props.entry.id}
						placeholder="claude-opus-5-5"
						maxLength={200}
						autocomplete="off"
						onInput={(e: InputEventAndTarget) => {
							const id = e.currentTarget.value.trim()
							props.update({ id, name: id })
						}}
					/>
				}
			>
				{(models: () => AiModelJson[]) => (
					<RowSelect
						label={t('globalSettings.choiceModel')}
						value={props.entry.id}
						options={modelOptions(models(), props.entry).map((o) => ({
							value: String(o.value),
							label: o.label,
						}))}
						onChange={(id: string) =>
							props.update({
								id,
								name: models().find((m) => m.id === id)?.name ?? id,
							})
						}
					/>
				)}
			</Show>
			<RowSelect
				label={t('globalSettings.choiceEffort')}
				value={props.entry.effort ?? ''}
				options={[{ value: '', label: t('aiUpdate.modelDefault') }, ...EFFORT_OPTIONS()]}
				onChange={(value: string) => props.update({ effort: effortOf(value) })}
			/>
		</>
	)
}

/**
 * Default Claude model and effort, and the pairs users may pick instead:
 * pickers over the models the API reports. When the list cannot be loaded
 * (API not reachable or not configured), models are typed as ids.
 */
function AiFields(props: {
	model: string
	onModelChange: (value: string) => void
	effort: string
	onEffortChange: (value: string) => void
	choices: AiChoiceJson[]
	onChoicesChange: (choices: AiChoiceJson[]) => void
}): JSX.Element {
	const [models] = createResource(fetch_ai_models)
	const id = 'global-settings-claude-model'
	const loaded = (): AiModelJson[] | null => {
		const res = models()
		return res && Result.isOk(res) ? res.value : null
	}
	const loadError = (): string | null => {
		const res = models()
		return res && Result.isError(res) ? res.error.message : null
	}

	return (
		<Show
			when={!models.loading}
			fallback={<Loading message={t('globalSettings.loadingModels')} />}
		>
			<Show
				when={loaded()}
				fallback={
					<TextField
						id={id}
						label={t('globalSettings.claudeModel')}
						value={props.model}
						onInput={props.onModelChange}
						placeholder={AI_DEFAULT_MODEL}
						maxLength={200}
						autocomplete="off"
						hint={
							<Hint>
								{t('globalSettings.modelsUnavailable', {
									error: loadError() ?? '',
								})}
							</Hint>
						}
					/>
				}
			>
				{(list: () => AiModelJson[]) => (
					<SelectField
						id={id}
						label={t('globalSettings.claudeModel')}
						value={props.model}
						onChange={props.onModelChange}
						options={modelOptions(list(), { id: props.model, name: props.model })}
						emptyLabel={t('aiUpdate.default', { value: AI_DEFAULT_MODEL })}
					/>
				)}
			</Show>
			<SelectField
				id="global-settings-effort"
				label={t('globalSettings.effort')}
				value={props.effort}
				onChange={props.onEffortChange}
				options={EFFORT_OPTIONS()}
				emptyLabel={t('aiUpdate.default', { value: t('aiUpdate.modelDefault') })}
			/>
			<ContactListField
				id="global-settings-choice"
				label={t('globalSettings.choices')}
				addLabel={t('globalSettings.addChoice')}
				rows={props.choices}
				onChange={props.onChoicesChange}
				blank={(): AiChoiceJson => {
					const first = loaded()?.[0]
					return { id: first?.id ?? '', name: first?.name ?? '', effort: null }
				}}
				row={(
					entry: () => AiChoiceJson,
					update: (patch: Partial<AiChoiceJson>) => void,
					index: number,
				) => (
					<ChoiceRow
						id={`global-settings-choice-${index}`}
						entry={entry()}
						update={update}
						models={loaded()}
					/>
				)}
				hint={<Hint>{t('globalSettings.choicesHint')}</Hint>}
			/>
		</Show>
	)
}

/** Settings form; the fields start from the stored values. */
function SettingsForm(props: {
	settings: GlobalSettingsJson
	onSaved: (settings: GlobalSettingsJson) => void
}): JSX.Element {
	const [claudeModel, setClaudeModel] = createSignal(props.settings.ai_claude_model ?? '')
	const [effort, setEffort] = createSignal<string>(props.settings.ai_effort ?? '')
	const [choices, setChoices] = createSignal(props.settings.ai_choices)
	const [cutoff, setCutoff] = createSignal(cutoffValue(props.settings.billing_cutoff))
	const [error, setError] = createSignal<string | null>(null)
	const [saved, setSaved] = createSignal(false)
	const action = useAction(setError)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setSaved(false)
		let next: GlobalSettingsJson | null = null
		const ok = await action.run(async () => {
			const res = await save_global_settings({
				ai_claude_model: claudeModel().trim() || null,
				ai_effort: effortOf(effort()),
				// Rows without a model (typed ids left blank) are dropped.
				ai_choices: choices().filter((c) => c.id !== ''),
				billing_cutoff: cutoffOf(cutoff()),
			})
			if (Result.isOk(res)) {
				next = res.value
			}
			return res
		})
		if (ok && next) {
			setSaved(true)
			props.onSaved(next)
		}
	}

	return (
		<div class="integration-settings">
			<form class="form-stacked" onSubmit={(e: SubmitEvent) => void handleSave(e)}>
				<SettingsSection
					title={t('globalSettings.sectionAi')}
					description={
						!props.settings.ai_configured
							? t('globalSettings.aiNotConfigured')
							: t('globalSettings.sectionAiHint')
					}
				>
					<AiFields
						model={claudeModel()}
						onModelChange={setClaudeModel}
						effort={effort()}
						onEffortChange={setEffort}
						choices={choices()}
						onChoicesChange={setChoices}
					/>
				</SettingsSection>
				<SettingsSection title={t('globalSettings.sectionBilling')}>
					<SelectField
						id="global-settings-billing-cutoff"
						label={t('billing.cutoffDay')}
						value={cutoff()}
						onChange={setCutoff}
						options={cutoffOptions()}
						emptyLabel={t('billing.cutoffLastDay')}
						hint={<Hint>{t('billing.cutoffDayHint')}</Hint>}
					/>
				</SettingsSection>
				<div class="form-actions">
					<button type="submit" disabled={action.pending()}>
						{action.pending() ? t('common.saving') : t('common.save')}
					</button>
					<Show when={saved() && !action.pending()}>
						<span class="text-success" role="status">
							{t('integration.saved')}
						</span>
					</Show>
				</div>
			</form>
			<InlineError message={error()} />
		</div>
	)
}

/** Global settings of the installation. */
export function GlobalSettingsPage(): JSX.Element {
	const [settings, { mutate }] = createResource(fetch_global_settings)
	const loaded = (): GlobalSettingsJson | null => {
		const res = settings()
		return res && Result.isOk(res) ? res.value : null
	}
	const loadError = (): string | null => {
		const res = settings()
		return res && Result.isError(res) ? res.error.message : null
	}

	return (
		<div class="settings-page">
			<div class="page-header">
				<h2>{t('globalSettings.title')}</h2>
			</div>
			<p class="page-subtitle">{t('globalSettings.subtitle')}</p>

			<Show
				when={loaded()}
				fallback={
					<Show
						when={settings.loading}
						fallback={<InlineError message={loadError()} alert />}
					>
						<Loading message={t('common.loading')} />
					</Show>
				}
			>
				{(value: () => GlobalSettingsJson) => (
					<SettingsForm
						settings={value()}
						onSaved={(next: GlobalSettingsJson) => mutate(Result.ok(next))}
					/>
				)}
			</Show>
		</div>
	)
}
