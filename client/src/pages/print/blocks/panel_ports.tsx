/** A patch panel's ports as a grid: per port both sides, the room and the switch port. */
import type { PanelPortCell, PanelPortSide, PanelPortsBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'
import { t } from '../../../i18n'

/** Ports per row; panels of more than 24 ports get narrower cells. */
const COLUMNS = 6
const COLUMNS_DENSE = 8

function Side(props: { label: string; side: PanelPortSide; end?: boolean }): JSX.Element {
	return (
		<>
			<dt>{props.label}</dt>
			<dd>
				<b>{props.side.name}</b> {props.side.peer ?? '—'}
				<Show when={props.end && props.side.end}>
					<span class="print-port-end">→ {props.side.end}</span>
				</Show>
			</dd>
		</>
	)
}

export function PanelPortsBlockView(props: { block: PanelPortsBlock }): JSX.Element {
	const columns = (): number => (props.block.ports.length > 24 ? COLUMNS_DENSE : COLUMNS)
	// Rows of their own, so a page breaks between them.
	const rows = (): PanelPortCell[][] =>
		Array.from({ length: Math.ceil(props.block.ports.length / columns()) }, (_, i) =>
			props.block.ports.slice(i * columns(), (i + 1) * columns()),
		)
	return (
		<div class="print-ports" style={{ '--print-port-columns': String(columns()) }}>
			<For each={rows()}>
				{(row: PanelPortCell[]) => (
					<div class="print-port-row">
						<For each={row}>
							{(port: PanelPortCell) => (
								<div class="print-port">
									<div class="print-port-head">
										<b>{port.number}</b>
										<span>{port.jack}</span>
									</div>
									<dl>
										<Show when={port.front}>
											{(front: () => PanelPortSide) => (
												<Side label={t('face.front')} side={front()} />
											)}
										</Show>
										<Side label={t('face.rear')} side={port.rear} end />
										<dt>{t('document.room')}</dt>
										<dd>{port.room ?? '—'}</dd>
										<dt>{t('document.switchPort')}</dt>
										<dd>
											<b>{port.switch_port ?? '—'}</b>
										</dd>
									</dl>
								</div>
							)}
						</For>
					</div>
				)}
			</For>
		</div>
	)
}
