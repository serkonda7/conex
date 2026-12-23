/**
 * /global-settings — installation-wide settings for global `settings.manage`
 * holders: the MSP logo, the default AI model (a free OpenCode model) and
 * variant, the model and variant pairs users may pick instead, and the cutoff
 * of the billing periods.
 */
import { Result } from 'better-result'
import {
	type AiChoiceJson,
	BILLING_CUTOFF_LAST_FRIDAY,
	type BillingCutoff,
	formatDeviceId,
} from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import { createResource, createSignal, type JSX, Show } from 'solid-js'
import {
	type AiModelJson,
	fetch_ai_models,
	fetch_global_settings,
	type GlobalSettingsJson,
	remove_msp_logo,
	save_global_settings,
	upload_msp_logo,
} from '../../api/global_settings'
import { ContactListField, RowSelect } from '../../components/contacts'
import { InlineError, Loading } from '../../components/feedback'
import { type FormOption, Hint, SelectField, TextField } from '../../components/form'
import { LogoField } from '../../components/logo_field'
import { t } from '../../i18n'
import { aiVariantLabel } from '../../i18n/labels'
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

/** Picker options: the free models, plus a stored one that is no longer listed. */
function modelOptions(
	models: readonly AiModelJson[],
	current: { id: string; name: string },
): FormOption[] {
	const listed = models.map((m) => ({
		value: m.id,
		label: m.name,
		...(m.name !== m.id && { detail: m.id }),
	}))
	return current.id === '' || models.some((m) => m.id === current.id)
		? listed
		: [
				{ value: current.id, label: t('globalSettings.notFree', { model: current.name }) },
				...listed,
			]
}

/**
 * Variants of `model` (none without the model list), plus the stored
 * `current` one; `''` (the model's default) is the picker's empty option.
 */
function variantOptions(
	models: readonly AiModelJson[] | null,
	model: string,
	current: string,
): FormOption[] {
	const variants = models?.find((m) => m.id === model)?.variants ?? []
	const all = current === '' || variants.includes(current) ? variants : [current, ...variants]
	return all.map((v) => ({ value: v, label: aiVariantLabel(v) }))
}

/** The variant kept after picking `model`: the current one if the model has it. */
function keptVariant(
	models: readonly AiModelJson[] | null,
	model: string,
	current: string,
): string {
	const variants = models?.find((m) => m.id === model)?.variants
	return !variants || variants.includes(current) ? current : ''
}

/** Variant of a picker value; `''` = the model's default. */
const variantOf = (value: string): string | null => (value === '' ? null : value)

/** One offered pair: a model and a variant picker, or a typed model id without the list. */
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
						placeholder="big-pickle"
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
								variant: variantOf(
									keptVariant(models(), id, props.entry.variant ?? ''),
								),
							})
						}
					/>
				)}
			</Show>
			<RowSelect
				label={t('globalSettings.choiceEffort')}
				value={props.entry.variant ?? ''}
				options={[
					{ value: '', label: t('aiUpdate.modelDefault') },
					...variantOptions(props.models, props.entry.id, props.entry.variant ?? '').map(
						(o) => ({ value: String(o.value), label: o.label }),
					),
				]}
				onChange={(value: string) => props.update({ variant: variantOf(value) })}
			/>
		</>
	)
}

/**
 * Default model and variant, and the pairs users may pick instead: pickers
 * over the free models opencode reports. When the list cannot be loaded
 * (opencode not reachable or not configured), models are typed as ids.
 */
function AiFields(props: {
	model: string
	onModelChange: (value: string) => void
	variant: string
	onVariantChange: (value: string) => void
	choices: AiChoiceJson[]
	onChoicesChange: (choices: AiChoiceJson[]) => void
}): JSX.Element {
	const [models] = createResource(fetch_ai_models)
	const id = 'global-settings-ai-model'
	const loaded = (): AiModelJson[] | null => {
		const res = models()
		return res && Result.isOk(res) ? res.value : null
	}
	const loadError = (): string | null => {
		const res = models()
		return res && Result.isError(res) ? res.error.message : null
	}
	const pickModel = (model: string): void => {
		props.onModelChange(model)
		props.onVariantChange(keptVariant(loaded(), model, props.variant))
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
						label={t('globalSettings.model')}
						value={props.model}
						onInput={props.onModelChange}
						placeholder="big-pickle"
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
						label={t('globalSettings.model')}
						value={props.model}
						onChange={pickModel}
						options={modelOptions(list(), { id: props.model, name: props.model })}
						emptyLabel={t('globalSettings.noModel')}
						hint={
							<Hint>
								{list().length === 0
									? t('globalSettings.noFreeModels')
									: t('globalSettings.modelHint')}
							</Hint>
						}
					/>
				)}
			</Show>
			<SelectField
				id="global-settings-variant"
				label={t('globalSettings.effort')}
				value={props.variant}
				onChange={props.onVariantChange}
				options={variantOptions(loaded(), props.model, props.variant)}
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
					return { id: first?.id ?? '', name: first?.name ?? '', variant: null }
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
	const [model, setModel] = createSignal(props.settings.ai_model ?? '')
	const [variant, setVariant] = createSignal(props.settings.ai_variant ?? '')
	const [choices, setChoices] = createSignal(props.settings.ai_choices)
	const [cutoff, setCutoff] = createSignal(cutoffValue(props.settings.billing_cutoff))
	const [logoId, setLogoId] = createSignal(props.settings.logo_attachment_id)
	const initialDeviceId = formatDeviceId(props.settings.next_device_id ?? '')
	const [nextDeviceId, setNextDeviceId] = createSignal(initialDeviceId)
	const [error, setError] = createSignal<string | null>(null)
	const [saved, setSaved] = createSignal(false)
	const action = useAction(setError)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setSaved(false)
		let next: GlobalSettingsJson | null = null
		const ok = await action.run(async () => {
			const res = await save_global_settings({
				ai_model: model().trim() || null,
				ai_variant: variantOf(variant()),
				// Rows without a model (typed ids left blank) are dropped.
				ai_choices: choices().filter((c) => c.id !== ''),
				billing_cutoff: cutoffOf(cutoff()),
				// Unchanged keeps the counter; empty resets it to the default.
				...(nextDeviceId() !== initialDeviceId && {
					next_device_id: nextDeviceId() || null,
				}),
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
			<SettingsSection title={t('globalSettings.sectionLogo')}>
				<LogoField
					id="global-settings-logo"
					alt={t('logo.msp')}
					logoId={logoId()}
					hint={t('globalSettings.logoHint')}
					upload={upload_msp_logo}
					remove={remove_msp_logo}
					onChanged={(next: GlobalSettingsJson) => {
						setLogoId(next.logo_attachment_id)
						props.onSaved(next)
					}}
				/>
			</SettingsSection>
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
						model={model()}
						onModelChange={setModel}
						variant={variant()}
						onVariantChange={setVariant}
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
				<SettingsSection title={t('globalSettings.sectionDevices')}>
					<TextField
						id="global-settings-next-device-id"
						label={t('globalSettings.nextDeviceId')}
						placeholder="100 000"
						inputmode="numeric"
						maxLength={7}
						pattern="\d{3} ?\d{3}"
						value={nextDeviceId()}
						onInput={setNextDeviceId}
						hint={<Hint>{t('globalSettings.nextDeviceIdHint')}</Hint>}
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
