/**
 * The user's pick of model and reasoning effort for an AI generation: one
 * option per pair the global settings offer. Empty = the default.
 */
import type { AiChoiceJson, AiEffort, AiGenerate, AiStatusJson } from 'shared/src/types'
import { createSignal, type JSX, Show } from 'solid-js'
import { t } from '../i18n'
import { aiEffortLabel } from '../i18n/labels'
import type { Assistant } from '../lib/assistant'
import { type FormOption, SelectField } from './form'

/** Option value of a pair. */
function keyOf(id: string, effort: AiEffort | null): string {
	return `${id}|${effort ?? ''}`
}

/** `Model · Effort`; the effort is left out when it is the model's default. */
export function aiChoiceLabel(name: string, effort: AiEffort | null): string {
	return effort ? t('aiUpdate.choice', { model: name, effort: aiEffortLabel(effort) }) : name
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
				?.choices.find((c: AiChoiceJson) => keyOf(c.id, c.effort) === value())
			return picked ? { model: picked.id, effort: picked.effort } : {}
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
		const fallback = keyOf(s.model ?? '', s.effort)
		return s.choices
			.filter((c) => keyOf(c.id, c.effort) !== fallback)
			.map((c) => ({ value: keyOf(c.id, c.effort), label: aiChoiceLabel(c.name, c.effort) }))
	}
	const defaultLabel = (): string => {
		const s = status()
		if (!s?.model) {
			return ''
		}
		const name = s.choices.find((c) => c.id === s.model)?.name ?? s.model
		return aiChoiceLabel(name, s.effort)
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
