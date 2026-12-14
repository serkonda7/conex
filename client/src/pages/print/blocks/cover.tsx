import type { CoverBlock } from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import { DocumentLogos } from '../logos'
import { documentText } from '../text'

export function CoverBlockView(props: { block: CoverBlock }): JSX.Element {
	return (
		<div class="print-cover">
			<DocumentLogos class="print-cover-logos" />
			<h1>{documentText(props.block.title)}</h1>
			<p class="print-cover-subject">{props.block.subject}</p>
			<dl class="print-key-values">
				<For each={props.block.items}>
					{(item: CoverBlock['items'][number]) => (
						<>
							<dt>{documentText(item.label)}</dt>
							<dd>{documentText(item.value)}</dd>
						</>
					)}
				</For>
			</dl>
		</div>
	)
}
