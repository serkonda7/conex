import { type Accessor, createMemo } from 'solid-js'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import { t } from '../../i18n'
import {
	along,
	type Chair,
	deskChair,
	deskGroupChairs,
	deskGroupCorners,
	deskOutline,
	direction,
	distance,
	openingShape,
	openingSpan,
	type Point,
	partitionOutline,
	pillarOutline,
	spanDoorShape,
	stairPath,
	stairShape,
	wallLength,
} from '../drawn_plan_geometry'
import { type Box, boxOf, rayHit } from '../drawn_plan_snap'
import {
	type EditDesk,
	type EditOpening,
	type EditPartition,
	type EditPillar,
	type EditSpanDoor,
	type EditStair,
	type EditTray,
	type EditWall,
	keyOf,
	type Selected,
	spanEnds,
} from './model'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export interface SelectionGeometry {
	furnitureBox: Accessor<Box | null>
	itemsOutline: (items: Selected[]) => Point[]
	selectionPoints: (current: Selected) => Point[]
	selectionOutline: (current: Selected) => Point[]
	canRotate: (current: Selected) => boolean
	canFlip: (current: Selected) => boolean
	hingeLabel: (opening: EditOpening) => string
	flipLabel: (current: Selected) => string
	itemsBox: Accessor<Box | null>
	actionsBox: () => Box | null
	dimensions: Accessor<{ a: Point; b: Point }[]>
}

export function createSelectionGeometry(deps: {
	draft: PlanDraft
	snaps: Snapping
}): SelectionGeometry {
	const {
		selectedDesk,
		selectedGroup,
		walls,
		partitions,
		stairs,
		trays,
		desks,
		pillars,
		openings,
		spanDoors,
		deskGroups,
		rooms,
		placements,
		selectedPillar,
		selectedOpening,
		selected,
		multiple,
		selection,
	} = deps.draft
	const { faces, objectTargets } = deps.snaps

	/**
	 * Box of the selected desk or desk group with its chairs, which its size
	 * chip sits under and the selection card keeps clear of; `null` for
	 * anything else.
	 */
	const furnitureBox = createMemo((): Box | null => {
		const desk = selectedDesk()
		const group = selectedGroup()
		const [outline, chairs] = desk
			? [deskOutline(desk), [deskChair(desk)]]
			: group
				? [deskGroupCorners(group), deskGroupChairs(group)]
				: [[], []]
		if (outline.length === 0) {
			return null
		}
		const reach = 30
		return boxOf([
			...outline,
			...chairs.flatMap(({ at }: Chair): Point[] => [
				[at[0] - reach, at[1] - reach],
				[at[0] + reach, at[1] + reach],
			]),
		])
	})

	/** Outline of all of `items`, which keeps them on the sheet and boxes them. */
	function itemsOutline(items: Selected[]): Point[] {
		return items.flatMap((item: Selected) => selectionOutline(item))
	}

	/** The points that place `current` on the sheet; the first one anchors it. */
	function selectionPoints(current: Selected): Point[] {
		const { kind, id } = current
		const find = <T extends { id: number }>(all: T[]): T | undefined =>
			all.find((x: T) => x.id === id)
		if (
			kind === 'wall' ||
			kind === 'partition' ||
			kind === 'stair' ||
			kind === 'tray' ||
			kind === 'desk'
		) {
			const line = find<EditWall | EditPartition | EditStair | EditTray | EditDesk>(
				kind === 'wall'
					? walls()
					: kind === 'partition'
						? partitions()
						: kind === 'stair'
							? stairs()
							: kind === 'tray'
								? trays()
								: desks(),
			)
			if (line && kind === 'stair') {
				return stairPath(line as EditStair)
			}
			return line ? [line.a, line.b] : []
		}
		if (kind === 'pillar') {
			const pillar = find(pillars())
			return pillar ? [pillar.center, ...pillarOutline(pillar)] : []
		}
		if (kind === 'opening') {
			const opening = find(openings())
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			return opening && wall ? [along(wall.a, direction(wall.a, wall.b), opening.offset)] : []
		}
		if (kind === 'spanDoor') {
			const door = find(spanDoors())
			return (door && spanEnds(walls(), door)) ?? []
		}
		if (kind === 'deskGroup') {
			const group = find(deskGroups())
			return group ? [group.center, ...deskGroupCorners(group)] : []
		}
		if (kind === 'room') {
			return find(rooms())?.points ?? []
		}
		const placement = placements().find((p: FloorplanDrawingPlacementJson) => p.id === id)
		return placement ? [[placement.x, placement.y]] : []
	}

	/** The outline of `current` on the sheet, for its box. */
	function selectionOutline(current: Selected): Point[] {
		const { kind, id } = current
		if (kind === 'pillar') {
			const pillar = pillars().find((x: EditPillar) => x.id === id)
			return pillar ? pillarOutline(pillar) : []
		}
		if (kind === 'partition') {
			const partition = partitions().find((x: EditPartition) => x.id === id)
			return partition ? partitionOutline(partition) : []
		}
		if (kind === 'stair') {
			const stair = stairs().find((x: EditStair) => x.id === id)
			return stair ? stairShape(stair).outline : []
		}
		if (kind === 'desk') {
			const desk = desks().find((x: EditDesk) => x.id === id)
			return desk ? deskOutline(desk) : []
		}
		if (kind === 'opening') {
			const opening = openings().find((o: EditOpening) => o.id === id)
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			return opening && wall ? openingShape(wall, opening).extent : []
		}
		if (kind === 'spanDoor') {
			const door = spanDoors().find((x: EditSpanDoor) => x.id === id)
			const ends = door ? spanEnds(walls(), door) : null
			return door && ends
				? spanDoorShape({ a: ends[0], b: ends[1], hinge: door.hinge, side: door.side })
						.extent
				: []
		}
		return selectionPoints(current)
	}

	/** Whether the selection turns by 90° and flips (a window does not flip). */
	const canRotate = (current: Selected): boolean =>
		(current.kind === 'pillar' && selectedPillar()?.shape === 'rect') ||
		current.kind === 'desk' ||
		current.kind === 'deskGroup' ||
		current.kind === 'stair'
	const canFlip = (current: Selected): boolean =>
		current.kind === 'desk' ||
		current.kind === 'stair' ||
		current.kind === 'spanDoor' ||
		(current.kind === 'opening' && selectedOpening()?.kind !== 'window')

	/** Label of `flipHinge` for `opening`. */
	const hingeLabel = (opening: EditOpening): string =>
		t(opening.kind === 'sliding_door' ? 'drawnPlan.flipSlide' : 'drawnPlan.flipHinge')

	/** Title of the flip action of the selection. */
	function flipLabel(current: Selected): string {
		if (current.kind === 'desk') {
			return t('drawnPlan.flipDesk')
		}
		if (current.kind === 'stair') {
			return t('drawnPlan.flipStairs')
		}
		return t(
			current.kind === 'spanDoor' || selectedOpening()?.kind === 'sliding_door'
				? 'drawnPlan.flipSlideSide'
				: 'drawnPlan.flipSwing',
		)
	}

	/**
	 * Box of the selection; the actions sit off one of its corners, clear of
	 * the selection and of its distances (from the middle of each side).
	 * None for a marker, which has its own remove button.
	 */
	const selectionBox = createMemo((): Box | null => {
		const current = selected()
		if (!current || current.kind === 'marker') {
			return null
		}
		const outline = selectionOutline(current)
		return outline.length > 0 ? boxOf(outline) : null
	})

	/** Box of several selected items, outlined on the sheet; their actions sit off it. */
	const itemsBox = createMemo((): Box | null => {
		if (!multiple()) {
			return null
		}
		const outline = itemsOutline(selection())
		return outline.length > 0 ? boxOf(outline) : null
	})

	/** The box the selection's actions sit off: of the one item or of several. */
	const actionsBox = (): Box | null => itemsBox() ?? selectionBox()

	/**
	 * Distances to show for the selection: from a pillar, desk, desk group or stairs
	 * to the nearest object on each side (from the middle of each side of
	 * its box), from a door or window to what ends its stretch of wall (a
	 * crossing wall's face, another opening, or the wall's end).
	 */
	const dimensions = createMemo((): { a: Point; b: Point }[] => {
		const current = selected()
		if (!current) {
			return []
		}
		const keep = (a: Point, b: Point): { a: Point; b: Point }[] =>
			distance(a, b) >= 1 ? [{ a, b }] : []
		if (current.kind === 'opening') {
			const opening = selectedOpening()
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			if (!opening || !wall) {
				return []
			}
			const length = wallLength(wall)
			const u = direction(wall.a, wall.b)
			const [from, to] = openingSpan(wall, opening)
			const crossing = faces().faces.map(([a, b]) => ({ a, b, reach: 0 }))
			const others = openings()
				.filter((o: EditOpening) => o.wall_id === wall.id && o.id !== opening.id)
				.map((o: EditOpening) => openingSpan(wall, o))
			const ahead = rayHit(along(wall.a, u, to), u, crossing)
			const behind = rayHit(along(wall.a, u, from), [-u[0], -u[1]], crossing)
			const end = Math.min(
				length,
				ahead === null ? length : to + ahead,
				...others.filter(([f]) => f >= to).map(([f]) => f),
			)
			const start = Math.max(
				0,
				behind === null ? 0 : from - behind,
				...others.filter(([, e]) => e <= from).map(([, e]) => e),
			)
			return [
				...keep(along(wall.a, u, to), along(wall.a, u, end)),
				...keep(along(wall.a, u, from), along(wall.a, u, start)),
			]
		}
		if (
			current.kind !== 'pillar' &&
			current.kind !== 'desk' &&
			current.kind !== 'deskGroup' &&
			current.kind !== 'stair'
		) {
			return []
		}
		const box = selectionBox()
		if (!box) {
			return []
		}
		const lines = objectTargets(new Set([keyOf(current)])).lines
		const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]
		const rays: [Point, Point][] = [
			[
				[box.x0, cy],
				[-1, 0],
			],
			[
				[box.x1, cy],
				[1, 0],
			],
			[
				[cx, box.y0],
				[0, -1],
			],
			[
				[cx, box.y1],
				[0, 1],
			],
		]
		return rays.flatMap(([from, u]) => {
			const by = rayHit(from, u, lines)
			return by === null ? [] : keep(from, along(from, u, by))
		})
	})

	return {
		furnitureBox,
		itemsOutline,
		selectionPoints,
		selectionOutline,
		canRotate,
		canFlip,
		hingeLabel,
		flipLabel,
		itemsBox,
		actionsBox,
		dimensions,
	}
}
