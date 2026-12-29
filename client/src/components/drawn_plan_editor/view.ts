import { type Accessor, createEffect, createMemo, on } from 'solid-js'
import { t } from '../../i18n'
import type { Point } from '../drawn_plan_geometry'
import { type LayerCounts, showLayer } from '../drawn_plan_panels'
import {
	type DeskSeat,
	deskSeats,
	percentOf,
	referenceVisible,
	type StageWall,
	toggleReferenceVisible,
} from '../drawn_plan_stage'
import type { PlanData } from './data'
import {
	createWrapped,
	type EditDesk,
	type EditDeskGroup,
	type EditOpening,
	type EditPartition,
	type EditPillar,
	type EditRoom,
	type EditSpanDoor,
	type EditStair,
	type EditTray,
	type EditWall,
	keyOf,
	kindShown,
	type Selected,
	spanEnds,
	TOOL_LAYERS,
	type Tool,
} from './model'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'

export interface StageView {
	stageWalls: Accessor<StageWall[]>
	stageSpanDoors: Accessor<
		{
			key: string
			item: { a: Point; b: Point; hinge: 'start' | 'end'; side: 'left' | 'right' }
		}[]
	>
	stagePillars: Accessor<{ key: string; item: EditPillar }[]>
	stagePartitions: Accessor<{ key: string; item: EditPartition }[]>
	stageStairs: Accessor<{ key: string; stair: EditStair }[]>
	stageTrays: Accessor<{ key: string; item: EditTray }[]>
	stageDesks: Accessor<{ key: string; item: EditDesk }[]>
	stageGroups: Accessor<{ key: string; item: EditDeskGroup }[]>
	seats: Accessor<DeskSeat[]>
	layerCounts: () => LayerCounts
	stageRooms: Accessor<{ key: string; item: EditRoom }[]>
	toPercent: (p: Point) => { left: string; top: string }
	seatLabel: (seat: DeskSeat) => string | undefined
	labelOf: (item: { location_id?: number }) => string | undefined
}

export function createStageView(deps: {
	draft: PlanDraft
	session: ToolSession
	data: PlanData
}): StageView {
	const {
		walls,
		openings,
		spanDoors,
		pillars,
		partitions,
		stairs,
		trays,
		desks,
		deskGroups,
		rooms,
		placements,
		selection,
		setSelection,
		sheet,
		selected,
	} = deps.draft
	const { tool } = deps.session
	const { knownLocations } = deps.data

	/** Stage walls by wall, reused while the wall and its openings stay the same. */
	const wrappedWalls = new WeakMap<EditWall, { openings: EditOpening[]; item: StageWall }>()
	const stageWalls = createMemo((): StageWall[] =>
		walls().map((wall: EditWall): StageWall => {
			const own = openings().filter((opening: EditOpening) => opening.wall_id === wall.id)
			const known = wrappedWalls.get(wall)
			if (
				known &&
				known.openings.length === own.length &&
				own.every((opening: EditOpening, i: number) => opening === known.openings[i])
			) {
				return known.item
			}
			const item: StageWall = {
				key: `wall:${wall.id}`,
				wall,
				openings: own.map((opening: EditOpening) => ({
					key: `opening:${opening.id}`,
					opening: { ...opening, wall: 0 },
				})),
			}
			wrappedWalls.set(wall, { openings: own, item })
			return item
		}),
	)
	const stageSpanDoors = createMemo(() =>
		spanDoors().flatMap((door: EditSpanDoor) => {
			const ends = spanEnds(walls(), door)
			return ends
				? [
						{
							key: `spanDoor:${door.id}`,
							item: { a: ends[0], b: ends[1], hinge: door.hinge, side: door.side },
						},
					]
				: []
		}),
	)
	const stagePillars = createWrapped(pillars, (pillar: EditPillar) => ({
		key: `pillar:${pillar.id}`,
		item: pillar,
	}))
	const stagePartitions = createWrapped(partitions, (partition: EditPartition) => ({
		key: `partition:${partition.id}`,
		item: partition,
	}))
	const stageStairs = createWrapped(stairs, (stair: EditStair) => ({
		key: `stair:${stair.id}`,
		stair,
	}))
	const stageTrays = createWrapped(trays, (tray: EditTray) => ({
		key: `tray:${tray.id}`,
		item: tray,
	}))
	const stageDesks = createWrapped(desks, (desk: EditDesk) => ({
		key: `desk:${desk.id}`,
		item: desk,
	}))
	const stageGroups = createWrapped(deskGroups, (group: EditDeskGroup) => ({
		key: `deskGroup:${group.id}`,
		item: group,
	}))
	/** Every desk, alone or of a group, for its location label. */
	const seats = createMemo((): DeskSeat[] => deskSeats(stageDesks(), stageGroups()))
	const layerCounts = (): LayerCounts => ({
		rooms: rooms().length,
		desks: desks().length + deskGroups().length,
		network: placements().length,
		labels:
			seats().filter((seat: DeskSeat) => seatLabel(seat) !== undefined).length +
			placements().length,
	})
	// What a tool draws shows; what a hidden layer hides drops out of the selection.
	createEffect(
		on(tool, (current: Tool) => {
			const layer = TOOL_LAYERS[current]
			if (layer) {
				showLayer(layer)
			}
			if ((current === 'image' || current === 'calibrate') && !referenceVisible()) {
				toggleReferenceVisible()
			}
		}),
	)
	createEffect(() => {
		const current = selection()
		if (!current.every((item: Selected) => kindShown(item.kind))) {
			setSelection(current.filter((item: Selected) => kindShown(item.kind)))
		}
	})
	const stageRooms = createWrapped(rooms, (room: EditRoom) => ({
		key: `room:${room.id}`,
		item: room,
	}))

	// --- rendering ------------------------------------------------------------

	const toPercent = (p: Point): { left: string; top: string } => ({
		left: percentOf(p[0], sheet().width),
		top: percentOf(p[1], sheet().height),
	})

	/**
	 * Label of a desk in the editor: the linked location's name; the desks of
	 * the selected group show their number too, which the inspector's
	 * location fields go by.
	 */
	const seatLabel = (seat: DeskSeat): string | undefined => {
		const name =
			seat.location_id === undefined ? undefined : knownLocations().get(seat.location_id)
		const current = selected()
		const prefix = current?.kind === 'deskGroup' ? `${keyOf(current)}:` : null
		if (prefix === null || !seat.key.startsWith(prefix)) {
			return name
		}
		const number = Number(seat.key.slice(prefix.length)) + 1
		return name ? t('drawnPlan.deskNumbered', { number, name }) : String(number)
	}

	/** Label of a room or desk in the editor: the linked location's name. */
	const labelOf = (item: { location_id?: number }): string | undefined =>
		item.location_id === undefined ? undefined : knownLocations().get(item.location_id)

	return {
		stageWalls,
		stageSpanDoors,
		stagePillars,
		stagePartitions,
		stageStairs,
		stageTrays,
		stageDesks,
		stageGroups,
		seats,
		layerCounts,
		stageRooms,
		toPercent,
		seatLabel,
		labelOf,
	}
}
