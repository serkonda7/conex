import type { KeyValuesBlock } from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import { documentText } from '../text'

export function KeyValuesBlockView(props: { block: KeyValuesBlock }): JSX.Element {
	return (
		<dl class="print-key-values">
			<For each={props.block.items}>
				{(item: KeyValuesBlock['items'][number]) => (
					<>
						<dt>{documentText(item.label)}</dt>
						<dd>{documentText(item.value)}</dd>
					</>
				)}
			</For>
		</dl>
	)
}
