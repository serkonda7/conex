/**
 * Bars and lines as plain SVG. Series differ by fill (solid, hatched, pale)
 * or dash and marker, and every value is written out, so a black and white
 * print loses nothing. Hatching is drawn as lines: a `<pattern>` referenced
 * by id would resolve into the hidden source copy of the document.
 */
import type { ChartBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'
import { documentText } from '../text'

type Series = ChartBlock['series'][number]

const WIDTH = 700
const HEIGHT = 210
const TOP = 16
const BOTTOM = 22
const LEFT = 30
const PLOT_HEIGHT: number = HEIGHT - TOP - BOTTOM
const MAX_BAR = 26
const GAP = 3
const HATCH = 5
const DASHES = ['none', '7 4', '2 3']

/** The axis maximum and its ticks: whole steps of 1, 2 or 5 × 10ⁿ. */
function ticks(max: number): number[] {
	const raw = Math.max(1, max) / 4
	const power = 10 ** Math.floor(Math.log10(raw))
	const step = Math.max(1, ([1, 2, 5, 10].find((f) => f * power >= raw) ?? 10) * power)
	const count = Math.max(1, Math.ceil(max / step))
	return Array.from({ length: count + 1 }, (_, i) => i * step)
}

/** 45° lines across a rectangle, clipped to it. */
function hatching(x: number, y: number, width: number, height: number): string {
	let path = ''
	for (let offset = HATCH; offset < width + height; offset += HATCH) {
		const startX = Math.max(0, offset - height)
		const endX = Math.min(width, offset)
		path += `M${x + startX} ${y + offset - startX}L${x + endX} ${y + offset - endX}`
	}
	return path
}

function Bar(props: {
	index: number
	x: number
	y: number
	width: number
	height: number
}): JSX.Element {
	return (
		<>
			<rect
				class={`print-chart-bar print-chart-bar-${props.index}`}
				x={props.x}
				y={props.y}
				width={props.width}
				height={props.height}
			/>
			<Show when={props.index === 1 && props.height > 0}>
				<path
					class="print-chart-hatch"
					d={hatching(props.x, props.y, props.width, props.height)}
				/>
			</Show>
		</>
	)
}

function Marker(props: { index: number; x: number; y: number }): JSX.Element {
	return (
		<Show
			when={props.index === 0}
			fallback={
				<rect
					class="print-chart-marker"
					x={props.x - 3}
					y={props.y - 3}
					width={6}
					height={6}
				/>
			}
		>
			<circle class="print-chart-marker" cx={props.x} cy={props.y} r={3.5} />
		</Show>
	)
}

export function ChartBlockView(props: { block: ChartBlock }): JSX.Element {
	const bars = (): Series[] => props.block.series.filter((series) => series.kind === 'bar')
	const scale = (): number[] => ticks(Math.max(0, ...props.block.series.flatMap((s) => s.values)))
	const max = (): number => scale().at(-1) ?? 1
	const slot = (): number => (WIDTH - LEFT) / Math.max(1, props.block.categories.length)
	const barWidth = (): number =>
		Math.min(MAX_BAR, (slot() * 0.8) / Math.max(1, bars().length) - GAP)
	const y = (value: number): number => TOP + PLOT_HEIGHT * (1 - value / max())
	const center = (category: number): number => LEFT + slot() * (category + 0.5)
	const barX = (category: number, index: number): number =>
		center(category) -
		(bars().length * (barWidth() + GAP) - GAP) / 2 +
		index * (barWidth() + GAP)
	return (
		<figure class="print-chart">
			<figcaption>{documentText(props.block.title)}</figcaption>
			<Show when={props.block.series.length > 1}>
				<ul class="print-chart-legend">
					<For each={props.block.series}>
						{(series: Series, index: () => number) => (
							<li>
								<svg viewBox="0 0 24 12" aria-hidden="true">
									<Show
										when={series.kind === 'bar'}
										fallback={
											<>
												<path
													class="print-chart-line"
													stroke-dasharray={DASHES[index()]}
													d="M0 6H24"
												/>
												<Marker index={index()} x={12} y={6} />
											</>
										}
									>
										<Bar index={index()} x={5} y={1} width={14} height={10} />
									</Show>
								</svg>
								{documentText(series.label)}
							</li>
						)}
					</For>
				</ul>
			</Show>
			<svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img">
				<title>{documentText(props.block.title)}</title>
				<desc>
					{props.block.series
						.map(
							(series: Series) =>
								`${documentText(series.label)}: ${series.values
									.map(
										(value, i) =>
											`${documentText(props.block.categories[i] ?? '')} ${value}`,
									)
									.join(', ')}`,
						)
						.join('. ')}
				</desc>
				<For each={scale()}>
					{(tick: number) => (
						<>
							<line
								class="print-chart-grid"
								x1={LEFT}
								x2={WIDTH}
								y1={y(tick)}
								y2={y(tick)}
							/>
							<text class="print-chart-tick" x={LEFT - 5} y={y(tick) + 3}>
								{tick}
							</text>
						</>
					)}
				</For>
				<For each={props.block.categories}>
					{(category: ChartBlock['categories'][number], i: () => number) => (
						<text class="print-chart-category" x={center(i())} y={HEIGHT - 6}>
							{documentText(category)}
						</text>
					)}
				</For>
				<For each={bars()}>
					{(series: Series) => {
						const index = (): number => props.block.series.indexOf(series)
						return (
							<For each={series.values}>
								{(value: number, i: () => number) => {
									const x = (): number => barX(i(), bars().indexOf(series))
									return (
										<>
											<Bar
												index={index()}
												x={x()}
												y={y(value)}
												width={barWidth()}
												height={y(0) - y(value)}
											/>
											<Show when={value > 0}>
												<text
													class="print-chart-value"
													x={x() + barWidth() / 2}
													y={y(value) - 3}
												>
													{value}
												</text>
											</Show>
										</>
									)
								}}
							</For>
						)
					}}
				</For>
				<For each={props.block.series}>
					{(series: Series, index: () => number) => (
						<Show when={series.kind === 'line'}>
							<polyline
								class="print-chart-line"
								stroke-dasharray={DASHES[index()]}
								points={series.values
									.map((value, i) => `${center(i)},${y(value)}`)
									.join(' ')}
							/>
							<For each={series.values}>
								{(value: number, i: () => number) => (
									<>
										<Marker index={index()} x={center(i())} y={y(value)} />
										<text
											class="print-chart-value"
											x={center(i())}
											y={y(value) - 7}
										>
											{value}
										</text>
									</>
								)}
							</For>
						</Show>
					)}
				</For>
			</svg>
		</figure>
	)
}
