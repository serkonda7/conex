/**
 * The user's pick of model and variant (reasoning effort) for an AI generation: one
 * option per pair the global settings offer. Empty = the default.
 */
import type { AiChoiceJson, AiGenerate, AiStatusJson } from 'shared/src/types'
import { createSignal, type JSX, Show } from 'solid-js'
import { t } from '../i18n'
import { aiVariantLabel } from '../i18n/labels'
import type { Assistant } from '../lib/assistant'
import { type FormOption, SelectField } from './form'

/** Option value of a pair. */
function keyOf(id: string, variant: string | null): string {
	return `${id}|${variant ?? ''}`
}

/** `Model · Effort`; the variant is left out when it is the model's default. */
export function aiChoiceLabel(name: string, variant: string | null): string {
	return variant ? t('aiUpdate.choice', { model: name, effort: aiVariantLabel(variant) }) : name
}

export interface AiChoice {
	value: () => string
	setValue: (value: string) => void
	/** Request body of a generation. */
	body: () => AiGenerate
}

export function createAiChoice(assistant: Assistant): AiChoice {
	const [value, setValue] = createSignal('')
	return {
		value,
		setValue,
		body: (): AiGenerate => {
			const picked = assistant
				.status()
				?.choices.find((c: AiChoiceJson) => keyOf(c.id, c.variant) === value())
			return picked ? { model: picked.id, variant: picked.variant } : {}
		},
	}
}

/** Picker of the offered pairs; only when there is more than the default. */
export function AiChoiceField(props: {
	id: string
	assistant: Assistant
	choice: AiChoice
	disabled?: boolean
}): JSX.Element {
	const status = (): AiStatusJson | null => {
		const s = props.assistant.status()
		return props.assistant.available() && s ? s : null
	}
	const options = (): FormOption[] => {
		const s = status()
		if (!s) {
			return []
		}
		const fallback = keyOf(s.model ?? '', s.variant)
		return s.choices
			.filter((c) => keyOf(c.id, c.variant) !== fallback)
			.map((c) => ({
				value: keyOf(c.id, c.variant),
				label: aiChoiceLabel(c.name, c.variant),
			}))
	}
	const defaultLabel = (): string => {
		const s = status()
		if (!s?.model) {
			return ''
		}
		const name = s.choices.find((c) => c.id === s.model)?.name ?? s.model
		return aiChoiceLabel(name, s.variant)
	}

	return (
		<Show when={options().length > 0}>
			<SelectField
				id={props.id}
				label={t('aiUpdate.model')}
				value={props.choice.value()}
				onChange={props.choice.setValue}
				options={options()}
				emptyLabel={t('aiUpdate.default', { value: defaultLabel() })}
				disabled={props.disabled}
			/>
		</Show>
	)
}
