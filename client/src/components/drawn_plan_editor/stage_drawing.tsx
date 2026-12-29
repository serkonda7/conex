import { For, type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import { distance, type Point } from '../drawn_plan_geometry'
import { formatLength } from '../drawn_plan_stage'
import type { PlanEditor } from './context'
import { midpoint } from './model'

export function StageDrawing(own: { editor: PlanEditor }): JSX.Element {
	const {
		typed,
		snapMark,
		sequence,
		tool,
		setHover,
		setSpanHover,
		setQuickGhost,
		setSnapMark,
		setGuides,
		setChain,
	} = own.editor.session
	const { toPercent } = own.editor.view
	const { dimensions } = own.editor.geometry
	const { finishRoom, finishStair } = own.editor.edits
	const { placeNext, drawsOnSheet, toolPress, toolHover } = own.editor.tools
	const {
		draftStairEdge,
		draftDesk,
		draftTray,
		draftPartition,
		draftWall,
		draftRoomEdge,
		draftSpan,
		spanMarks,
	} = own.editor.previews

	return (
		<>
			<Show
				when={
					draftStairEdge() ??
					draftDesk() ??
					draftTray() ??
					draftPartition() ??
					draftWall() ??
					draftRoomEdge() ??
					draftSpan()
				}
			>
				{(line: () => { a: Point; b: Point }) => (
					<span
						class="drawn-plan-label"
						classList={{ 'drawn-plan-label-typed': typed() !== '' }}
						style={toPercent(midpoint(line().a, line().b))}
					>
						{typed() !== ''
							? t('floorplan.centimeters', { value: typed() })
							: formatLength(distance(line().a, line().b))}
					</span>
				)}
			</Show>
			<For each={spanMarks()}>
				{(point: Point) => (
					<span class="floorplan-snap-mark" style={toPercent(point)} aria-hidden="true" />
				)}
			</For>
			<Show when={snapMark()}>
				{(point: () => Point) => (
					<span
						class="floorplan-snap-mark"
						style={toPercent(point())}
						aria-hidden="true"
					/>
				)}
			</Show>
			<Show when={sequence() !== null}>
				<div class="floorplan-sequence-layer" onPointerDown={placeNext} />
			</Show>
			<Show when={drawsOnSheet()}>
				{/* Covers the sheet so the pointer draws instead of moving what lies below. */}
				{/* Pointer-only drawing; Enter and Escape end a wall chain from the keyboard. */}
				<div
					class="floorplan-draw-layer"
					classList={{
						'drawn-plan-move-layer': tool() === 'image' || tool() === 'align',
					}}
					onPointerDown={toolPress}
					onPointerMove={toolHover}
					onPointerLeave={() => {
						setHover(null)
						setSpanHover(null)
						setQuickGhost(null)
						setSnapMark(null)
						setGuides([])
					}}
					onDblClick={() => {
						setChain(null)
						if (tool() === 'room') {
							finishRoom()
						}
						if (tool() === 'stairs') {
							finishStair()
						}
					}}
				/>
			</Show>
			<For each={dimensions()}>
				{(line: { a: Point; b: Point }) => (
					<span
						class="drawn-plan-label drawn-plan-label-dimension"
						style={toPercent(midpoint(line.a, line.b))}
					>
						{formatLength(distance(line.a, line.b))}
					</span>
				)}
			</For>
		</>
	)
}
