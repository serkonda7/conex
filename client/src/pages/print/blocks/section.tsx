import type { Block, DocumentText, SectionBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { useDocument } from '../context'
import { documentText } from '../text'
import { BlockView } from './block'

export function SectionBlockView(props: { block: SectionBlock }): JSX.Element {
	const context = useDocument()
	return (
		<section
			class="print-section"
			data-section={props.block.key}
			classList={{
				'print-toc': props.block.toc,
				'print-break-before': props.block.break_before,
			}}
		>
			<Show when={props.block.heading}>
				{(heading: () => DocumentText) => (
					<Dynamic
						component={`h${props.block.level + 1}`}
						id={context?.anchors.get(props.block)}
					>
						{documentText(heading())}
					</Dynamic>
				)}
			</Show>
			<For each={props.block.blocks}>{(block: Block) => <BlockView block={block} />}</For>
		</section>
	)
}
