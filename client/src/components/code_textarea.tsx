import type { JSX } from 'solid-js'

/**
 * Monospace textarea with a line-number gutter. Lines don't wrap, so each
 * number stays next to its line; the gutter follows the textarea's scroll.
 */
export function CodeTextArea(props: {
	id: string
	value: string
	onInput: (value: string) => void
	rows?: number
	placeholder?: string
	readOnly?: boolean
}): JSX.Element {
	let gutter: HTMLDivElement | undefined
	const numbers = (): string =>
		Array.from({ length: props.value.split('\n').length }, (_, i) => i + 1).join('\n')

	return (
		<div class="code-textarea">
			<div class="code-textarea-gutter" ref={gutter} aria-hidden="true">
				{numbers()}
			</div>
			<textarea
				id={props.id}
				rows={props.rows ?? 10}
				wrap="off"
				spellcheck={false}
				placeholder={props.placeholder}
				readOnly={props.readOnly}
				value={props.value}
				onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) =>
					props.onInput(e.currentTarget.value)
				}
				onScroll={(e: Event & { currentTarget: HTMLTextAreaElement }) => {
					if (gutter) {
						gutter.scrollTop = e.currentTarget.scrollTop
					}
				}}
			/>
		</div>
	)
}
