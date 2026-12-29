import { For, type JSX, Show } from 'solid-js'
import type { FloorplanStair } from '../../api/floorplan_drawings'
import {
	DESK_GROUP_DESKS,
	type DeskGroupShape,
	deskGroupDesk,
	deskOutline,
	type openingShape,
	type PillarShapeOf,
	type Point,
	partitionOutline,
	pillarOutline,
	spanDoorShape,
	stairShape,
} from '../drawn_plan_geometry'
import { type Box, boxOf, type Guide } from '../drawn_plan_snap'
import { OpeningGlyph, StairGlyph, svgPoints } from '../drawn_plan_stage'
import type { PlanEditor } from './context'

export function StagePreviews(own: { editor: PlanEditor }): JSX.Element {
	const { mountedFace } = own.editor.draft
	const {
		tool,
		quickGhost,
		deskDepth,
		trayWidth,
		partitionThickness,
		thickness,
		marquee,
		guides,
	} = own.editor.session
	const { dimensions, itemsBox } = own.editor.geometry
	const {
		ghostOpening,
		draftSpan,
		draftStair,
		draftRoom,
		fillGhost,
		draftDesk,
		draftGroup,
		draftTray,
		draftPartition,
		draftPillar,
		draftWall,
		calibrationLine,
	} = own.editor.previews

	return (
		<>
			<Show when={ghostOpening()}>
				{(shape: () => ReturnType<typeof openingShape>) => (
					<g class="drawn-plan-opening drawn-plan-ghost">
						<OpeningGlyph shape={shape()} />
					</g>
				)}
			</Show>
			<Show when={draftSpan()}>
				{(draft: () => { a: Point; b: Point; fits: boolean }) => (
					<Show
						when={draft().fits}
						fallback={
							<line
								class="drawn-plan-draft"
								x1={draft().a[0]}
								y1={draft().a[1]}
								x2={draft().b[0]}
								y2={draft().b[1]}
								stroke-width={2}
							/>
						}
					>
						<g class="drawn-plan-opening drawn-plan-ghost">
							<OpeningGlyph
								shape={spanDoorShape({
									a: draft().a,
									b: draft().b,
									hinge: 'start',
									side: 'left',
								})}
							/>
						</g>
					</Show>
				)}
			</Show>
			<Show when={draftStair()}>
				{(stair: () => FloorplanStair) => (
					<g class="drawn-plan-stairs drawn-plan-ghost">
						<StairGlyph shape={stairShape(stair())} />
					</g>
				)}
			</Show>
			<Show when={draftRoom() ?? fillGhost()}>
				{(points: () => Point[]) => (
					<polygon
						class="drawn-plan-room-area drawn-plan-ghost"
						points={svgPoints(points())}
					/>
				)}
			</Show>
			<Show when={draftDesk() ?? (tool() === 'desk' ? quickGhost() : null)}>
				{(line: () => { a: Point; b: Point }) => (
					<polygon
						class="drawn-plan-desk drawn-plan-ghost"
						points={svgPoints(deskOutline({ ...line(), depth: deskDepth() }))}
					/>
				)}
			</Show>
			<Show when={draftGroup()}>
				{(group: () => DeskGroupShape) => (
					<g class="drawn-plan-ghost">
						<For each={DESK_GROUP_DESKS}>
							{(index: number) => (
								<polygon
									class="drawn-plan-desk"
									points={svgPoints(deskGroupDesk(group(), index))}
								/>
							)}
						</For>
					</g>
				)}
			</Show>
			<Show when={draftTray()}>
				{(line: () => { a: Point; b: Point }) => (
					<g class="drawn-plan-trays drawn-plan-ghost">
						<line
							class="drawn-plan-tray-body"
							x1={line().a[0]}
							y1={line().a[1]}
							x2={line().b[0]}
							y2={line().b[1]}
							stroke-width={trayWidth()}
						/>
					</g>
				)}
			</Show>
			<Show when={draftPartition()}>
				{(line: () => { a: Point; b: Point }) => (
					<polygon
						class="drawn-plan-partition drawn-plan-ghost"
						points={svgPoints(
							partitionOutline({
								...line(),
								thickness: partitionThickness(),
							}),
						)}
					/>
				)}
			</Show>
			<Show when={draftPillar()}>
				{(pillar: () => PillarShapeOf) => (
					<polygon
						class="drawn-plan-pillar drawn-plan-ghost"
						points={svgPoints(pillarOutline(pillar()))}
					/>
				)}
			</Show>
			<Show when={draftWall()}>
				{(line: () => { a: Point; b: Point }) => (
					<line
						class="drawn-plan-draft"
						x1={line().a[0]}
						y1={line().a[1]}
						x2={line().b[0]}
						y2={line().b[1]}
						stroke-width={thickness()}
					/>
				)}
			</Show>
			<For each={dimensions()}>
				{(line: { a: Point; b: Point }) => (
					<line
						class="drawn-plan-dimension"
						x1={line.a[0]}
						y1={line.a[1]}
						x2={line.b[0]}
						y2={line.b[1]}
					/>
				)}
			</For>
			<Show when={itemsBox()}>
				{(box: () => Box) => (
					<rect
						class="drawn-plan-items-box"
						x={box().x0}
						y={box().y0}
						width={box().x1 - box().x0}
						height={box().y1 - box().y0}
					/>
				)}
			</Show>
			{own.editor.bulk.preview()}
			<Show when={marquee()}>
				{(line: () => { a: Point; b: Point }) => {
					const box = (): Box => boxOf([line().a, line().b])
					return (
						<rect
							class="drawn-plan-marquee"
							x={box().x0}
							y={box().y0}
							width={box().x1 - box().x0}
							height={box().y1 - box().y0}
						/>
					)
				}}
			</Show>
			<Show when={mountedFace()}>
				{(face: () => [Point, Point]) => (
					<line
						class="drawn-plan-mounted-face"
						x1={face()[0][0]}
						y1={face()[0][1]}
						x2={face()[1][0]}
						y2={face()[1][1]}
					/>
				)}
			</Show>
			<For each={guides()}>
				{(guide: Guide) => (
					<line
						class="floorplan-guide"
						x1={guide.axis === 'x' ? guide.at : guide.from}
						x2={guide.axis === 'x' ? guide.at : guide.to}
						y1={guide.axis === 'x' ? guide.from : guide.at}
						y2={guide.axis === 'x' ? guide.to : guide.at}
					/>
				)}
			</For>
			<Show when={calibrationLine()}>
				{(line: () => { a: Point; b: Point }) => (
					<line
						class="floorplan-scale-line floorplan-scale-line-draft"
						x1={line().a[0]}
						y1={line().a[1]}
						x2={line().b[0]}
						y2={line().b[1]}
					/>
				)}
			</Show>
		</>
	)
}
