import type { Block, ColumnsBlock } from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import { BlockView } from './block'

export function ColumnsBlockView(props: { block: ColumnsBlock }): JSX.Element {
	return (
		<div
			class="print-columns"
			style={{
				'grid-template-columns': props.block.widths
					?.map((width: number) => `minmax(0, ${width}fr)`)
					.join(' '),
			}}
		>
			<For each={props.block.columns}>
				{(column: Block[]) => (
					<div class="print-column">
						<For each={column}>{(block: Block) => <BlockView block={block} />}</For>
					</div>
				)}
			</For>
		</div>
	)
}
