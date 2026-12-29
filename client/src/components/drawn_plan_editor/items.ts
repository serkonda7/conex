import { batch } from 'solid-js'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import {
	deskGroupCorners,
	deskOutline,
	direction,
	distance,
	movedStair,
	type Point,
	pathStair,
	pillarOutline,
	polygonCenter,
	reversedStair,
	stairShape,
} from '../drawn_plan_geometry'
import { followWalls } from '../drawn_plan_rooms'
import { boxOf } from '../drawn_plan_snap'
import type { PlanEdits } from './edits'
import {
	allItems,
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
	FURNISHING_KINDS,
	idsOf,
	keyOf,
	kindShown,
	MIN_WALL,
	movedRunEnds,
	normalDegrees,
	type Run,
	runEndsAt,
	type Selected,
	type SelectedKind,
	SNAP_STEP,
	type Snapshot,
	slidSpanDoor,
	transformed,
} from './model'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export interface ItemOps {
	setItems: (state: Snapshot, from?: EditWall[]) => void
	itemsIn: (a: Point, b: Point, all: boolean) => Selected[]
	deleteSelected: () => void
	nudge: (e: KeyboardEvent) => boolean
	duplicateSelected: () => void
	duplicateItems: () => void
	rotateItems: () => void
	rotateSelected: () => void
	flipSelected: () => void
}

export function createItemOps(deps: {
	draft: PlanDraft
	session: ToolSession
	snaps: Snapping
	geometry: SelectionGeometry
	edits: PlanEdits
}): ItemOps {
	const {
		walls,
		setWallsOnly,
		setOpenings,
		setSpanDoors,
		setPillars,
		setPartitions,
		setStairs,
		setTrays,
		setDesks,
		setDeskGroups,
		setRooms,
		setPlacements,
		snapshot,
		spanDoors,
		openings,
		selection,
		checkpoint,
		setWalls,
		setSelection,
		selected,
		stairs,
		freshId,
		pillars,
		partitions,
		trays,
		desks,
		deskGroups,
		setSelected,
		rooms,
	} = deps.draft
	const { drawFrom, lineStart } = deps.session
	const { keepOnSheet } = deps.snaps
	const { itemsOutline, selectionOutline, selectionPoints, canRotate, canFlip } = deps.geometry
	const {
		patchPillar,
		patchOpening,
		clampOffset,
		patchSpanDoor,
		patchStair,
		patchDesk,
		patchDeskGroup,
		patchRoom,
		patchPlacement,
	} = deps.edits

	// --- several items -------------------------------------------------------

	/**
	 * Puts the draft's items (not the sheet, image or storey) as in `state`,
	 * made from the draft with walls `from`: the corners of rooms lying on a
	 * changed wall's faces follow it.
	 */
	function setItems(state: Snapshot, from: EditWall[] = walls()): void {
		batch(() => {
			setWallsOnly(state.walls)
			setOpenings(state.openings)
			setSpanDoors(state.spanDoors)
			setPillars(state.pillars)
			setPartitions(state.partitions)
			setStairs(state.stairs)
			setTrays(state.trays)
			setDesks(state.desks)
			setDeskGroups(state.deskGroups)
			setRooms(followWalls(state.rooms, from, state.walls))
			setPlacements(state.placements)
		})
	}

	/** Moves the selected items by `delta`, kept on the sheet. */
	function translateItems(items: Selected[], delta: Point): void {
		const [dx, dy] = keepOnSheet(itemsOutline(items), delta)
		setItems(transformed(snapshot(), items, (p: Point) => [p[0] + dx, p[1] + dy], 0, true))
	}

	/** Whether both walls of the sliding door `id` are among `wallIds`. */
	function spanWithWalls(id: number, wallIds: Set<number>): boolean {
		const door = spanDoors().find((x: EditSpanDoor) => x.id === id)
		return door !== undefined && wallIds.has(door.a.wall_id) && wallIds.has(door.b.wall_id)
	}

	/**
	 * The items inside the box from `a` to `b`: desks and markers, with `all`
	 * also the building (walls, rooms, …); doors and windows only with their wall.
	 */
	function itemsIn(a: Point, b: Point, all: boolean): Selected[] {
		const box = boxOf([a, b])
		const inside = (p: Point): boolean =>
			p[0] >= box.x0 && p[0] <= box.x1 && p[1] >= box.y0 && p[1] <= box.y1
		const found = allItems(snapshot()).filter((item: Selected) => {
			if ((!all && !FURNISHING_KINDS.has(item.kind)) || !kindShown(item.kind)) {
				return false
			}
			const outline = selectionOutline(item)
			return outline.length > 0 && outline.every(inside)
		})
		const wallIds = idsOf(found, 'wall')
		return found.filter(
			(item: Selected) =>
				(item.kind !== 'opening' ||
					wallIds.has(
						openings().find((o: EditOpening) => o.id === item.id)?.wall_id ??
							Number.NaN,
					)) &&
				(item.kind !== 'spanDoor' || spanWithWalls(item.id, wallIds)),
		)
	}

	/** Deletes the selected items; a wall takes its doors and windows along, and the sliding doors between it and another. */
	function deleteSelected(): void {
		const items = selection()
		if (items.length === 0) {
			return
		}
		checkpoint()
		const kept = <T extends { id: number }>(all: T[], kind: SelectedKind): T[] => {
			const gone = idsOf(items, kind)
			return all.filter((x: T) => !gone.has(x.id))
		}
		const wallIds = idsOf(items, 'wall')
		setWalls((all: EditWall[]) => kept(all, 'wall'))
		setOpenings((all: EditOpening[]) =>
			kept(all, 'opening').filter((opening: EditOpening) => !wallIds.has(opening.wall_id)),
		)
		setSpanDoors((all: EditSpanDoor[]) =>
			kept(all, 'spanDoor').filter(
				(door: EditSpanDoor) =>
					!wallIds.has(door.a.wall_id) && !wallIds.has(door.b.wall_id),
			),
		)
		setPillars((all: EditPillar[]) => kept(all, 'pillar'))
		setPartitions((all: EditPartition[]) => kept(all, 'partition'))
		setStairs((all: EditStair[]) => kept(all, 'stair'))
		setTrays((all: EditTray[]) => kept(all, 'tray'))
		setDesks((all: EditDesk[]) => kept(all, 'desk'))
		setDeskGroups((all: EditDeskGroup[]) => kept(all, 'deskGroup'))
		setRooms((all: EditRoom[]) => kept(all, 'room'))
		setPlacements((all: FloorplanDrawingPlacementJson[]) => kept(all, 'marker'))
		setSelection([])
	}

	/** Moves `current` by `delta` (kept on the sheet); joined walls, dividers and trays follow, a door or window slides along its wall. */
	function translate(current: Selected, delta: Point): void {
		const points = selectionPoints(current)
		if (points.length === 0) {
			return
		}
		const { id } = current
		const [dx, dy] =
			current.kind === 'opening' || current.kind === 'spanDoor'
				? delta
				: keepOnSheet(points, delta)
		const shift = (p: Point): Point => [p[0] + dx, p[1] + dy]
		if (current.kind === 'wall' || current.kind === 'tray' || current.kind === 'partition') {
			const [a, b] = points as [Point, Point]
			const move = <T extends Run>(all: T[]): T[] =>
				movedRunEnds(
					movedRunEnds(all, runEndsAt(all, a), shift(a)),
					runEndsAt(all, b),
					shift(b),
				)
			if (current.kind === 'wall') {
				setWalls(move)
			} else if (current.kind === 'partition') {
				setPartitions(move)
			} else {
				setTrays(move)
			}
		} else if (current.kind === 'pillar') {
			patchPillar(id, { center: shift(points[0] as Point) })
		} else if (current.kind === 'opening') {
			const opening = openings().find((o: EditOpening) => o.id === id)
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			if (opening && wall) {
				const u = direction(wall.a, wall.b)
				const offset = opening.offset + dx * u[0] + dy * u[1]
				patchOpening(id, { offset: clampOffset(wall, opening.width, offset) })
			}
		} else if (current.kind === 'spanDoor') {
			const door = spanDoors().find((x: EditSpanDoor) => x.id === id)
			if (door) {
				const next = slidSpanDoor(walls(), door, [dx, dy])
				patchSpanDoor(id, { a: next.a, b: next.b })
			}
		} else if (current.kind === 'stair') {
			patchStair(id, pathStair(points.map(shift)))
		} else if (current.kind === 'desk') {
			const [a, b] = points as [Point, Point]
			patchDesk(id, { a: shift(a), b: shift(b) })
		} else if (current.kind === 'deskGroup') {
			patchDeskGroup(id, { center: shift(points[0] as Point) })
		} else if (current.kind === 'room') {
			patchRoom(id, { points: points.map(shift) })
		} else {
			const [x, y] = shift(points[0] as Point)
			patchPlacement(id, { x, y })
		}
	}

	/** The last nudge, so a held arrow key records one undo step. */
	let lastNudge = { key: '', at: 0 }

	/** Moves the selection with an arrow key: 10 cm, Shift 1 m. */
	function nudge(e: KeyboardEvent): boolean {
		const items = selection()
		const unit: Point | undefined = (
			{
				ArrowLeft: [-1, 0],
				ArrowRight: [1, 0],
				ArrowUp: [0, -1],
				ArrowDown: [0, 1],
			} as Record<string, Point>
		)[e.key]
		// While a line is drawn the arrow keys are left alone; otherwise they move the selection in any tool.
		if (items.length === 0 || !unit || drawFrom() !== null || lineStart() !== null) {
			return false
		}
		const by = e.shiftKey ? 100 : SNAP_STEP
		const now = Date.now()
		const key = items.map(keyOf).join()
		if (lastNudge.key !== key || now - lastNudge.at > 1000) {
			checkpoint()
		}
		lastNudge = { key, at: now }
		const delta: Point = [unit[0] * by, unit[1] * by]
		const current = selected()
		if (current) {
			translate(current, delta)
		} else {
			translateItems(items, delta)
		}
		return true
	}

	/** The last duplicate, so the next one of the copy repeats the step between them. */
	let lastCopy: { source: Selected; copy: Selected } | null = null

	/**
	 * Where a duplicate goes, from the original: beside it (a desk along its
	 * back edge, a door or window along its wall, stairs across them, a
	 * wall or tray a meter across it, anything else its width to the
	 * right), or the step from the previous duplicate to this one.
	 */
	function copyOffset(current: Selected): Point {
		const points = selectionPoints(current)
		const previous = lastCopy
		if (previous && keyOf(previous.copy) === keyOf(current)) {
			const before = selectionPoints(previous.source)[0]
			const now = points[0]
			if (before && now && distance(before, now) >= MIN_WALL) {
				return [now[0] - before[0], now[1] - before[1]]
			}
		}
		const [a, b] = points as [Point, Point]
		if (current.kind === 'stair' && points.length > 2) {
			// Stairs with landings go beside their outline, to the right.
			const box = boxOf(selectionOutline(current))
			return [box.x1 - box.x0 + SNAP_STEP * 5, 0]
		}
		if (current.kind === 'desk') {
			return [b[0] - a[0], b[1] - a[1]]
		}
		if (current.kind === 'opening') {
			const opening = openings().find((o: EditOpening) => o.id === current.id)
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			const u = wall ? direction(wall.a, wall.b) : ([1, 0] as Point)
			const step = (opening?.width ?? 0) + SNAP_STEP * 5
			return [u[0] * step, u[1] * step]
		}
		if (
			current.kind === 'wall' ||
			current.kind === 'partition' ||
			current.kind === 'tray' ||
			current.kind === 'stair'
		) {
			const u = direction(a, b)
			const across =
				current.kind === 'stair'
					? (stairs().find((x: EditStair) => x.id === current.id)?.width ?? 100)
					: 100
			return [u[1] * across, -u[0] * across]
		}
		const box = boxOf(current.kind === 'pillar' ? points.slice(1) : points)
		return [box.x1 - box.x0 + (current.kind === 'pillar' ? 100 : 0), 0]
	}

	/** Duplicates the selection beside it (markers stand for one object each and are not copied) and selects the copy. */
	function duplicateSelected(): void {
		const current = selected()
		if (
			!current ||
			current.kind === 'marker' ||
			current.kind === 'room' ||
			current.kind === 'spanDoor' ||
			selectionPoints(current).length === 0
		) {
			return
		}
		const offset = copyOffset(current)
		const { id } = current
		const copyId = freshId()
		// Walls, dividers and trays are put in place directly (a nudge would drag the original's joints along).
		const [dx, dy] = keepOnSheet(selectionPoints(current), offset)
		const move = (p: Point): Point => [p[0] + dx, p[1] + dy]
		checkpoint()
		if (current.kind === 'wall') {
			const wall = walls().find((w: EditWall) => w.id === id) as EditWall
			setWalls((all: EditWall[]) => [
				...all,
				{ ...wall, id: copyId, a: move(wall.a), b: move(wall.b) },
			])
			setOpenings((all: EditOpening[]) => [
				...all,
				...all
					.filter((opening: EditOpening) => opening.wall_id === id)
					.map((opening: EditOpening) => ({
						...opening,
						id: freshId(),
						wall_id: copyId,
					})),
			])
		} else if (current.kind === 'opening') {
			const opening = openings().find((o: EditOpening) => o.id === id) as EditOpening
			setOpenings((all: EditOpening[]) => [...all, { ...opening, id: copyId }])
		} else if (current.kind === 'stair') {
			const stair = stairs().find((x: EditStair) => x.id === id) as EditStair
			setStairs((all: EditStair[]) => [...all, { ...stair, id: copyId }])
		} else if (current.kind === 'pillar') {
			const pillar = pillars().find((x: EditPillar) => x.id === id) as EditPillar
			setPillars((all: EditPillar[]) => [...all, { ...pillar, id: copyId }])
		} else if (current.kind === 'partition') {
			const partition = partitions().find((x: EditPartition) => x.id === id) as EditPartition
			setPartitions((all: EditPartition[]) => [
				...all,
				{ ...partition, id: copyId, a: move(partition.a), b: move(partition.b) },
			])
		} else if (current.kind === 'tray') {
			const tray = trays().find((x: EditTray) => x.id === id) as EditTray
			setTrays((all: EditTray[]) => [
				...all,
				{ ...tray, id: copyId, a: move(tray.a), b: move(tray.b) },
			])
		} else if (current.kind === 'desk') {
			// A location is linked to one desk: the copy starts unlinked.
			const { location_id: _, ...desk } = desks().find(
				(x: EditDesk) => x.id === id,
			) as EditDesk
			setDesks((all: EditDesk[]) => [...all, { ...desk, id: copyId }])
		} else if (current.kind === 'deskGroup') {
			const group = deskGroups().find((x: EditDeskGroup) => x.id === id) as EditDeskGroup
			setDeskGroups((all: EditDeskGroup[]) => [
				...all,
				{ ...group, id: copyId, location_ids: [null, null, null] },
			])
		}
		const copy: Selected = { kind: current.kind, id: copyId }
		// Pillars, stairs, desks and desk groups move into place like a nudge, kept on the sheet.
		if (current.kind !== 'wall' && current.kind !== 'tray' && current.kind !== 'partition') {
			translate(copy, offset)
		}
		setSelected(copy)
		lastCopy = { source: current, copy }
	}

	/** The last duplicate of several items: where the originals' box started, and the copies. */
	let lastItemsCopy: { from: Point; copies: string } | null = null

	/**
	 * Duplicates the selected items (markers stand for one object each and
	 * are not copied, nor doors and windows without their wall) beside their
	 * box, or the step from the previous duplicate to this one, and selects
	 * the copies.
	 */
	function duplicateItems(): void {
		const items = selection().filter(
			(item: Selected) =>
				item.kind !== 'marker' &&
				(item.kind !== 'opening' ||
					idsOf(selection(), 'wall').has(
						openings().find((o: EditOpening) => o.id === item.id)?.wall_id ??
							Number.NaN,
					)) &&
				(item.kind !== 'spanDoor' || spanWithWalls(item.id, idsOf(selection(), 'wall'))),
		)
		if (items.length === 0) {
			return
		}
		const outline = itemsOutline(items)
		const box = boxOf(outline)
		const previous = lastItemsCopy
		const step: Point | null =
			previous && previous.copies === items.map(keyOf).join()
				? [box.x0 - previous.from[0], box.y0 - previous.from[1]]
				: null
		const [dx, dy] = keepOnSheet(
			outline,
			step && Math.hypot(step[0], step[1]) >= MIN_WALL ? step : [box.x1 - box.x0, 0],
		)
		const move = (p: Point): Point => [p[0] + dx, p[1] + dy]
		const pick = <T extends { id: number }>(all: T[], kind: SelectedKind): T[] => {
			const ids = idsOf(items, kind)
			return all.filter((x: T) => ids.has(x.id))
		}
		checkpoint()
		const copies: Selected[] = []
		const fresh = (kind: SelectedKind): number => {
			const id = freshId()
			copies.push({ kind, id })
			return id
		}
		const wallCopies = new Map<number, number>()
		const newWalls = pick(walls(), 'wall').map((wall: EditWall) => {
			const id = fresh('wall')
			wallCopies.set(wall.id, id)
			return { ...wall, id, a: move(wall.a), b: move(wall.b) }
		})
		const newOpenings = openings().flatMap((opening: EditOpening) => {
			const wall_id = wallCopies.get(opening.wall_id)
			return wall_id === undefined ? [] : [{ ...opening, id: freshId(), wall_id }]
		})
		const newSpanDoors = spanDoors().flatMap((door: EditSpanDoor) => {
			const [a, b] = [wallCopies.get(door.a.wall_id), wallCopies.get(door.b.wall_id)]
			return a === undefined || b === undefined
				? []
				: [
						{
							...door,
							id: freshId(),
							a: { ...door.a, wall_id: a },
							b: { ...door.b, wall_id: b },
						},
					]
		})
		const line = <T extends { id: number; a: Point; b: Point }>(
			kind: SelectedKind,
			all: T[],
		): T[] =>
			pick(all, kind).map((x: T) => ({ ...x, id: fresh(kind), a: move(x.a), b: move(x.b) }))
		const newPartitions = line('partition', partitions())
		const newStairs = pick(stairs(), 'stair').map((stair: EditStair) => ({
			...movedStair(stair, move),
			id: fresh('stair'),
		}))
		const newTrays = line('tray', trays())
		// A location is linked to one desk: the copies start unlinked.
		const newDesks = line('desk', desks()).map(({ location_id: _, ...desk }) => desk)
		const newPillars = pick(pillars(), 'pillar').map((pillar: EditPillar) => ({
			...pillar,
			id: fresh('pillar'),
			center: move(pillar.center),
		}))
		const newGroups = pick(deskGroups(), 'deskGroup').map((group: EditDeskGroup) => ({
			...group,
			id: fresh('deskGroup'),
			center: move(group.center),
			location_ids: [null, null, null] as EditDeskGroup['location_ids'],
		}))
		const newRooms = pick(rooms(), 'room').map((room: EditRoom) => ({
			id: fresh('room'),
			points: room.points.map(move),
		}))
		setWalls((all: EditWall[]) => [...all, ...newWalls])
		setOpenings((all: EditOpening[]) => [...all, ...newOpenings])
		setSpanDoors((all: EditSpanDoor[]) => [...all, ...newSpanDoors])
		setPartitions((all: EditPartition[]) => [...all, ...newPartitions])
		setStairs((all: EditStair[]) => [...all, ...newStairs])
		setTrays((all: EditTray[]) => [...all, ...newTrays])
		setDesks((all: EditDesk[]) => [...all, ...newDesks])
		setPillars((all: EditPillar[]) => [...all, ...newPillars])
		setDeskGroups((all: EditDeskGroup[]) => [...all, ...newGroups])
		setRooms((all: EditRoom[]) => [...all, ...newRooms])
		setSelection(copies)
		lastItemsCopy = { from: [box.x0, box.y0], copies: copies.map(keyOf).join() }
	}

	/** Turns the selected items 90° clockwise around the middle of their box, kept on the sheet. */
	function rotateItems(): void {
		const items = selection()
		const outline = itemsOutline(items)
		if (outline.length === 0) {
			return
		}
		const box = boxOf(outline)
		const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]
		checkpoint()
		setItems(
			transformed(
				snapshot(),
				items,
				(p: Point) => [cx - (p[1] - cy), cy + (p[0] - cx)],
				90,
				false,
			),
		)
		const [dx, dy] = keepOnSheet(itemsOutline(items), [0, 0])
		if (dx !== 0 || dy !== 0) {
			setItems(transformed(snapshot(), items, (p: Point) => [p[0] + dx, p[1] + dy], 0, false))
		}
	}

	/** Turns the selection 90° clockwise around its center, kept on the sheet. */
	function rotateSelected(): void {
		const current = selected()
		if (!current || !canRotate(current)) {
			return
		}
		const turn =
			(c: Point) =>
			(p: Point): Point => [c[0] - (p[1] - c[1]), c[1] + (p[0] - c[0])]
		const onSheet = (outline: Point[]): ((p: Point) => Point) => {
			const [dx, dy] = keepOnSheet(outline, [0, 0])
			return (p: Point): Point => [p[0] + dx, p[1] + dy]
		}
		const { id } = current
		checkpoint()
		if (current.kind === 'pillar') {
			const pillar = pillars().find((x: EditPillar) => x.id === id) as EditPillar
			const next = { ...pillar, rotation: normalDegrees(pillar.rotation + 90) }
			patchPillar(id, { ...next, center: onSheet(pillarOutline(next))(next.center) })
		} else if (current.kind === 'desk') {
			const desk = desks().find((x: EditDesk) => x.id === id) as EditDesk
			const r = turn(polygonCenter(deskOutline(desk)))
			const next = { ...desk, a: r(desk.a), b: r(desk.b) }
			const shift = onSheet(deskOutline(next))
			patchDesk(id, { a: shift(next.a), b: shift(next.b) })
		} else if (current.kind === 'stair') {
			const stair = stairs().find((x: EditStair) => x.id === id) as EditStair
			const box = boxOf(stairShape(stair).outline)
			const next = movedStair(stair, turn([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]))
			patchStair(id, movedStair(next, onSheet(stairShape(next).outline)))
		} else {
			const group = deskGroups().find((x: EditDeskGroup) => x.id === id) as EditDeskGroup
			const next = { ...group, rotation: normalDegrees(group.rotation + 90) }
			patchDeskGroup(id, { ...next, center: onSheet(deskGroupCorners(next))(next.center) })
		}
	}

	/** Flips the selection: a desk to the other side of its back edge, stairs' direction, a door's swing side. */
	function flipSelected(): void {
		const current = selected()
		if (!current || !canFlip(current)) {
			return
		}
		const { id } = current
		checkpoint()
		if (current.kind === 'desk') {
			const desk = desks().find((x: EditDesk) => x.id === id) as EditDesk
			patchDesk(id, { a: desk.b, b: desk.a })
		} else if (current.kind === 'stair') {
			const stair = stairs().find((x: EditStair) => x.id === id) as EditStair
			patchStair(id, reversedStair(stair))
		} else if (current.kind === 'spanDoor') {
			const door = spanDoors().find((x: EditSpanDoor) => x.id === id) as EditSpanDoor
			patchSpanDoor(id, { side: door.side === 'left' ? 'right' : 'left' })
		} else {
			const opening = openings().find((o: EditOpening) => o.id === id) as EditOpening
			patchOpening(id, { side: opening.side === 'left' ? 'right' : 'left' })
		}
	}

	return {
		setItems,
		itemsIn,
		deleteSelected,
		nudge,
		duplicateSelected,
		duplicateItems,
		rotateItems,
		rotateSelected,
		flipSelected,
	}
}
