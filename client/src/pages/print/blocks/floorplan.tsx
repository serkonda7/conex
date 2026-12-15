/**
 * A drawn floor plan for printing: the layers of the plan view without any
 * handlers, the reference image and the markers, cropped to `view`. All
 * positions are relative, so the figure survives being copied into pages.
 */
import type { FloorplanBlock, FloorplanView } from 'shared/src/documents'
import type {
	FloorplanDesk,
	FloorplanDeskGroup,
	FloorplanDrawingJson,
	FloorplanDrawingPlacementJson,
} from 'shared/src/schemas'
import { For, type JSX, Show } from 'solid-js'
import { attachment_file_url } from '../../../api/attachments'
import { type PlanLabel, planLabels } from '../../../components/drawn_plan'
import {
	DeskGroupLayer,
	DeskLayer,
	deskSeats,
	drawingSpanDoors,
	drawingWalls,
	locationNames,
	PartitionLayer,
	PillarLayer,
	percentOf,
	RoomLayer,
	SpanDoorLayer,
	type StageItem,
	type StageReference,
	StairLayer,
	stageItems,
	TrayLayer,
	WallLayer,
} from '../../../components/drawn_plan_stage'
import { MarkerGlyph, markerClasses } from '../../../components/plan_markers'
import { t } from '../../../i18n'

const MAX_HEIGHT_MM = 160
const REFERENCE_OPACITY = 0.5

export function FloorplanBlockView(props: { block: FloorplanBlock }): JSX.Element {
	const drawing = (): FloorplanDrawingJson => props.block.drawing
	const view = (): FloorplanView =>
		props.block.view ?? { x: 0, y: 0, width: drawing().width, height: drawing().height }
	const desks = (): StageItem<FloorplanDesk>[] => stageItems('desk', drawing().desks)
	const groups = (): StageItem<FloorplanDeskGroup>[] => stageItems('group', drawing().desk_groups)
	const inView = (x: number, y: number): boolean =>
		x >= view().x &&
		x <= view().x + view().width &&
		y >= view().y &&
		y <= view().y + view().height
	const at = (x: number, y: number): { left: string; top: string } => ({
		left: percentOf(x - view().x, view().width),
		top: percentOf(y - view().y, view().height),
	})
	const labels = (): PlanLabel[] =>
		planLabels(
			drawing().rooms.map((room, i: number) => ({ key: `room:${i}`, room })),
			deskSeats(desks(), groups()),
			locationNames(drawing().linked_locations),
		).filter((label: PlanLabel) => inView(...label.at))
	/** Width at which the figure reaches its greatest height. */
	const maxWidth = (): number =>
		((props.block.max_height_mm ?? MAX_HEIGHT_MM) * view().width) / view().height

	return (
		<figure
			class="print-floorplan"
			aria-label={t('document.floorplan', { name: props.block.name })}
			style={{
				width: `min(100%, ${maxWidth()}mm)`,
				'aspect-ratio': `${view().width} / ${view().height}`,
			}}
		>
			<svg
				class="drawn-plan-svg"
				viewBox={`${view().x} ${view().y} ${view().width} ${view().height}`}
				aria-hidden="true"
			>
				{/* A nested viewport clips a moved or scaled reference image to the sheet. */}
				<svg
					aria-hidden="true"
					x="0"
					y="0"
					width={drawing().width}
					height={drawing().height}
					viewBox={`0 0 ${drawing().width} ${drawing().height}`}
				>
					<rect class="drawn-plan-sheet" width="100%" height="100%" />
					<Show when={drawing().reference}>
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
								opacity={REFERENCE_OPACITY}
							/>
						)}
					</Show>
				</svg>
				<RoomLayer rooms={stageItems('room', drawing().rooms)} />
				<StairLayer
					stairs={drawing().stairs.map((stair, i: number) => ({
						key: `stair:${i}`,
						stair,
					}))}
				/>
				<DeskLayer desks={desks()} />
				<DeskGroupLayer groups={groups()} />
				<TrayLayer trays={stageItems('tray', drawing().trays)} />
				<PartitionLayer partitions={stageItems('partition', drawing().partitions)} />
				<SpanDoorLayer doors={drawingSpanDoors(drawing())} />
				<WallLayer walls={drawingWalls(drawing())} />
				<PillarLayer pillars={stageItems('pillar', drawing().pillars)} />
			</svg>
			<For each={labels()}>
				{(label: PlanLabel) => (
					<span class="print-plan-label" style={at(...label.at)}>
						{label.text}
					</span>
				)}
			</For>
			<For each={drawing().placements.filter((p) => inView(p.x, p.y))}>
				{(placement: FloorplanDrawingPlacementJson) => (
					<span
						class="floorplan-marker"
						classList={markerClasses(placement)}
						style={at(placement.x, placement.y)}
					>
						<MarkerGlyph placement={placement} size={10} />
						<span class="print-plan-name">{placement.name}</span>
					</span>
				)}
			</For>
		</figure>
	)
}
