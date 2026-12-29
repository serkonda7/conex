/**
 * The layers of a drawn floor plan without any handlers, cropped to `view`:
 * the figure of printed documents and of plan previews. Markers and labels
 * are the caller's HTML on top.
 */
import type { FloorplanView } from 'shared/src/documents'
import { type JSX, Show } from 'solid-js'
import { attachment_file_url } from '../api/attachments'
import type { FloorplanDrawingJson } from '../api/floorplan_drawings'
import {
	DeskGroupLayer,
	DeskLayer,
	drawingSpanDoors,
	drawingWalls,
	PartitionLayer,
	PillarLayer,
	RoomLayer,
	SpanDoorLayer,
	type StageReference,
	StairLayer,
	stageItems,
	TrayLayer,
	WallLayer,
} from './drawn_plan_stage'

export function StaticPlan(props: {
	drawing: FloorplanDrawingJson
	view: FloorplanView
	reference_opacity: number
	/** Keys of highlighted rooms and desks (`room:0`, `desk:1`, `group:2:0`). */
	selected?: ReadonlySet<string>
}): JSX.Element {
	return (
		<svg
			class="drawn-plan-svg"
			viewBox={`${props.view.x} ${props.view.y} ${props.view.width} ${props.view.height}`}
			aria-hidden="true"
		>
			{/* A nested viewport clips a moved or scaled reference image to the sheet. */}
			<svg
				aria-hidden="true"
				x="0"
				y="0"
				width={props.drawing.width}
				height={props.drawing.height}
				viewBox={`0 0 ${props.drawing.width} ${props.drawing.height}`}
			>
				<rect class="drawn-plan-sheet" width="100%" height="100%" />
				<Show when={props.drawing.reference}>
					{(reference: () => StageReference) => (
						<image
							href={attachment_file_url(reference().attachment)}
							x={reference().x}
							y={reference().y}
							width={reference().width}
							height={
								(reference().width * reference().attachment.height_px) /
								reference().attachment.width_px
							}
							preserveAspectRatio="none"
							opacity={props.reference_opacity}
						/>
					)}
				</Show>
			</svg>
			<RoomLayer rooms={stageItems('room', props.drawing.rooms)} selected={props.selected} />
			<StairLayer
				stairs={props.drawing.stairs.map((stair, i: number) => ({
					key: `stair:${i}`,
					stair,
				}))}
			/>
			<DeskLayer desks={stageItems('desk', props.drawing.desks)} selected={props.selected} />
			<DeskGroupLayer
				groups={stageItems('group', props.drawing.desk_groups)}
				selected={props.selected}
			/>
			<TrayLayer trays={stageItems('tray', props.drawing.trays)} />
			<PartitionLayer partitions={stageItems('partition', props.drawing.partitions)} />
			<SpanDoorLayer doors={drawingSpanDoors(props.drawing)} />
			<WallLayer walls={drawingWalls(props.drawing)} />
			<PillarLayer pillars={stageItems('pillar', props.drawing.pillars)} />
		</svg>
	)
}
