import type { KpiBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'
import { documentText } from '../text'

export function KpiBlockView(props: { block: KpiBlock }): JSX.Element {
	return (
		<dl class="print-kpis">
			<For each={props.block.tiles}>
				{(tile: KpiBlock['tiles'][number]) => (
					<div
						class="print-kpi"
						classList={{
							'print-kpi-good': tile.tone === 'good',
							'print-kpi-warning': tile.tone === 'warning',
						}}
					>
						<dt>{documentText(tile.label)}</dt>
						<dd class="print-kpi-value">
							{documentText(tile.value)}
							<Show when={tile.unit !== undefined}>
								{' '}
								{documentText(tile.unit ?? '')}
							</Show>
						</dd>
						<Show when={tile.delta !== undefined}>
							<dd class="print-kpi-delta">{documentText(tile.delta ?? '')}</dd>
						</Show>
					</div>
				)}
			</For>
		</dl>
	)
}
