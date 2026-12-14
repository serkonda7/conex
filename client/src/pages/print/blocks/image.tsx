import type { DocumentText, ImageBlock } from 'shared/src/documents'
import { type JSX, Show } from 'solid-js'
import { documentText } from '../text'

export function ImageBlockView(props: { block: ImageBlock }): JSX.Element {
	return (
		<figure class="print-image">
			<img src={props.block.src} alt={documentText(props.block.alt)} />
			<Show when={props.block.caption}>
				{(caption: () => DocumentText) => (
					<figcaption>{documentText(caption())}</figcaption>
				)}
			</Show>
		</figure>
	)
}
