import type { DocumentText, TableBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'
import { documentText } from '../text'

export function TableBlockView(props: { block: TableBlock }): JSX.Element {
	const right = (index: number): boolean => props.block.columns[index]?.align === 'right'
	return (
		<Show
			when={props.block.rows.length > 0 || !props.block.empty}
			fallback={<p class="print-empty">{documentText(props.block.empty ?? '')}</p>}
		>
			<table class="print-table">
				<thead>
					<tr>
						<For each={props.block.columns}>
							{(column: TableBlock['columns'][number]) => (
								<th classList={{ 'print-right': column.align === 'right' }}>
									{documentText(column.label)}
								</th>
							)}
						</For>
					</tr>
				</thead>
				<tbody>
					<For each={props.block.rows}>
						{(row: DocumentText[]) => (
							<tr>
								<For each={row}>
									{(cell: DocumentText, index: () => number) => (
										<td
											classList={{
												'print-right': right(index()),
												'print-nowrap':
													props.block.columns[index()]?.nowrap,
											}}
										>
											{documentText(cell)}
										</td>
									)}
								</For>
							</tr>
						)}
					</For>
				</tbody>
			</table>
		</Show>
	)
}
