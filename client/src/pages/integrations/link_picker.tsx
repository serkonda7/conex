import type { ComboboxOption } from '@serkonda7/solid-components'
import { createEffect, createSignal, type JSX, on } from 'solid-js'
import { Combobox } from '../../components/combobox'
import { t } from '../../i18n'
import type { Writer } from './link_writes'

/**
 * Always visible picker of an object's counterpart; a pick saves at once. The
 * pick stays shown until the refreshed data arrives, a failed one is taken back.
 */
export function LinkPicker(props: {
	/** Saved value (see `linkValue`). */
	value: string
	options: ComboboxOption[]
	label: string
	placeholder: string
	/** Offers "Not linked"; highlighted first while open, so Tab picks nothing by accident. */
	clearable: boolean
	disabled?: boolean
	writer: Writer
	/** Saves the pick; resolves to whether it succeeded. */
	onPick: (value: string) => Promise<boolean>
}): JSX.Element {
	const [picked, setPicked] = createSignal<string | null>(null)
	const reset = (): void => {
		setPicked(null)
	}
	createEffect(on(() => props.value, reset, { defer: true }))
	// A cleared status line is an undo or a newer write: show what is saved.
	createEffect(on(props.writer.last, (last) => last === null && reset(), { defer: true }))

	async function pick(value: string): Promise<void> {
		const saving = props.onPick(value)
		setPicked(value)
		if (!(await saving)) {
			reset()
		}
	}

	return (
		<Combobox
			value={picked() ?? props.value}
			onChange={(value: string) => void pick(value)}
			options={props.options}
			emptyLabel={props.clearable ? t('matching.notLinked') : undefined}
			ariaLabel={props.label}
			placeholder={props.placeholder}
			disabled={props.disabled === true || picked() !== null}
		/>
	)
}
