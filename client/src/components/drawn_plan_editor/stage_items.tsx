import { IconX } from '@tabler/icons-solidjs'
import { For, type JSX, Show } from 'solid-js'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import { t } from '../../i18n'
import { polygonCenter } from '../drawn_plan_geometry'
import { layerVisible } from '../drawn_plan_panels'
import type { DeskSeat } from '../drawn_plan_stage'
import { MarkerGlyph, MarkerName, markerClasses, markerTitle } from '../plan_markers'
import type { PlanEditor } from './context'
import type { EditRoom } from './model'

export function StageItems(own: { editor: PlanEditor }): JSX.Element {
	const { rooms, selectedKeys, placements } = own.editor.draft
	const { setHoveredRoom } = own.editor.session
	const { labelOf, toPercent, seats, seatLabel } = own.editor.view
	const { removeMarker } = own.editor.edits
	const { pressRoom, dragMarker } = own.editor.drags
	const { withRailTool, railPress } = own.editor.tools

	return (
		<>
			<For each={layerVisible('rooms') ? rooms() : []}>
				{(room: EditRoom) => (
					<Show when={labelOf(room)}>
						{(text: () => string) => (
							<span
								class="drawn-plan-name drawn-plan-name-editing"
								classList={{
									selected: selectedKeys().has(`room:${room.id}`),
								}}
								style={toPercent(polygonCenter(room.points))}
								onPointerDown={(e: PointerEvent) =>
									withRailTool(pressRoom)(e, `room:${room.id}`)
								}
								onPointerEnter={() => setHoveredRoom(`room:${room.id}`)}
								onPointerLeave={() => setHoveredRoom(null)}
							>
								{text()}
							</span>
						)}
					</Show>
				)}
			</For>
			<For each={layerVisible('desks') && layerVisible('labels') ? seats() : []}>
				{(seat: DeskSeat) => (
					<Show when={seatLabel(seat)}>
						{(text: () => string) => (
							<span
								class="drawn-plan-name drawn-plan-name-desk drawn-plan-name-passive"
								style={toPercent(seat.at)}
							>
								{text()}
							</span>
						)}
					</Show>
				)}
			</For>
			<For each={layerVisible('network') ? placements() : []}>
				{(placement: FloorplanDrawingPlacementJson) => (
					<div
						class="floorplan-marker floorplan-marker-editing"
						classList={{
							...markerClasses(placement),
							selected: selectedKeys().has(`marker:${placement.id}`),
						}}
						style={toPercent([placement.x, placement.y])}
						title={markerTitle(placement)}
						onPointerDown={(e: PointerEvent) => {
							if (!railPress(e, `marker:${placement.id}`)) {
								dragMarker(e, placement)
							}
						}}
					>
						<MarkerGlyph placement={placement} size={16} />
						<MarkerName placement={placement} />
						<button
							type="button"
							class="floorplan-marker-remove"
							aria-label={t('floorplan.removeMarker', {
								name: placement.name,
							})}
							title={t('floorplan.removeMarker', {
								name: placement.name,
							})}
							onPointerDown={(e: PointerEvent) => e.stopPropagation()}
							onClick={() => removeMarker(placement.id)}
						>
							<IconX size={10} />
						</button>
					</div>
				)}
			</For>
		</>
	)
}
