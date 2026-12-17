import type { SignaturesBlock } from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import { documentText } from '../text'

/** Lines to sign by hand, side by side, each with its caption below. */
export function SignaturesBlockView(props: { block: SignaturesBlock }): JSX.Element {
	return (
		<div class="print-signatures">
			<For each={props.block.lines}>
				{(line: SignaturesBlock['lines'][number]) => (
					<div class="print-signature">
						<strong>{documentText(line.label)}</strong>
						<span class="print-signature-line" />
						<span class="print-signature-caption">{documentText(line.caption)}</span>
					</div>
				)}
			</For>
		</div>
	)
}
