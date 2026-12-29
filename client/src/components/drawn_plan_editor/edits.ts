import {
	DEFAULT_DESK_HEIGHT,
	DEFAULT_OPENING_HEIGHT,
	defaultMarkerElevation,
	defaultStairRise,
	MAX_STAIR_STEPS,
	MIN_OPENING_WIDTH,
	MIN_STAIR_STEPS,
	type OpeningKind,
} from 'shared/src/schemas'
import type {
	FloorplanCandidateJson,
	FloorplanDrawingPlacementJson,
	FloorplanStair,
} from '../../api/floorplan_drawings'
import {
	along,
	clampPoint,
	DEFAULT_OPENING_WIDTH,
	defaultSteps,
	direction,
	type Point,
	pathStair,
	restepped,
	roundTo,
	stairBlocks,
	stairPath,
	stairRun,
	wallLength,
	withFlightLength,
} from '../drawn_plan_geometry'
import { showLayer } from '../drawn_plan_panels'
import { inRoom, type RoomWall, roomInWalls } from '../drawn_plan_rooms'
import { candidateKey } from '../floorplan_palette'
import type { PlanData } from './data'
import {
	type EditAnchor,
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
	movedRunEnds,
	type NewDeskGroup,
	type NewPillar,
	reshaped,
	resized,
	runEndsAt,
	SNAP_STEP,
	spanEnds,
	spanFits,
} from './model'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export interface PlanEdits {
	jointAt: (point: Point) => { id: number; end: 'a' | 'b' }[]
	moveEnds: (ends: { id: number; end: 'a' | 'b' }[], to: Point) => void
	reshapeStair: (id: number, patch: Partial<EditStair>) => void
	stairOnSheet: (shape: { a: Point; b: Point; turns: Point[] }) => boolean
	removeStairTurn: (stair: EditStair, index: number) => void
	removeRoomCorner: (room: EditRoom, index: number) => void
	patchWall: (id: number, patch: Partial<EditWall>) => void
	patchOpening: (id: number, patch: Partial<EditOpening>) => void
	patchSpanDoor: (id: number, patch: Partial<EditSpanDoor>) => void
	patchPillar: (id: number, patch: Partial<EditPillar>) => void
	reshapePillar: (pillar: EditPillar, patch: Partial<NewPillar>) => void
	patchPartition: (id: number, patch: Partial<EditPartition>) => void
	patchStair: (id: number, patch: Partial<EditStair>) => void
	patchTray: (id: number, patch: Partial<EditTray>) => void
	patchDesk: (id: number, patch: Partial<EditDesk>) => void
	patchDeskGroup: (id: number, patch: Partial<EditDeskGroup>) => void
	resizeDeskGroup: (group: EditDeskGroup, patch: Partial<NewDeskGroup>) => void
	linkGroupDesk: (group: EditDeskGroup, index: number, id: number | undefined) => void
	patchRoom: (id: number, patch: Partial<EditRoom>) => void
	patchPlacement: (id: number, patch: Partial<FloorplanDrawingPlacementJson>) => void
	clampOffset: (wall: EditWall, width: number, offset: number) => number
	addWall: (a: Point, b: Point) => void
	addOpening: (kind: OpeningKind, at: Point) => void
	addSpanDoor: (a: EditAnchor, b: EditAnchor) => boolean
	addPillar: (center: Point) => void
	addPartition: (a: Point, b: Point) => void
	newStair: (path: Point[], width?: number) => FloorplanStair
	finishStair: () => void
	addStair: (stair: FloorplanStair) => void
	adoptStair: (stair: FloorplanStair) => void
	addTray: (a: Point, b: Point) => void
	addDesk: (a: Point, b: Point) => void
	addDeskGroup: (center: Point) => void
	finishRoom: () => void
	addRoom: (points: Point[]) => void
	fillsRoom: (e: { altKey: boolean }, draft: Point[]) => boolean
	fillRoom: (at: Point) => Point[] | null
	lengthened: (a: Point, b: Point, length: number) => Point
	setStairLength: (stair: EditStair, length: number) => void
	setFlightLengths: (stair: EditStair, indexes: number[], length: number) => void
	setWallLength: (wall: EditWall, length: number) => void
	flipHinge: (opening: EditOpening) => void
	flipSlide: (door: EditSpanDoor) => void
	removeMarker: (id: number) => void
	addPlacement: (candidate: FloorplanCandidateJson, at: Point, e?: { altKey: boolean }) => void
}

export function createEdits(deps: {
	draft: PlanDraft
	session: ToolSession
	data: PlanData
	snaps: Snapping
}): PlanEdits {
	const {
		walls,
		setWalls,
		stairs,
		sheet,
		checkpoint,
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
		freshId,
		setSelected,
		rooms,
		spanDoors,
		selected,
	} = deps.draft
	const {
		thickness,
		wallHeight,
		newPillar,
		partitionThickness,
		partitionHeight,
		stairWidth,
		stairDraft,
		setStairDraft,
		setTyped,
		trayWidth,
		trayElevation,
		deskDepth,
		newGroup,
		roomDraft,
		setRoomDraft,
		snapMark,
		setSnapMark,
	} = deps.session
	const { placed } = deps.data
	const { pillarCenter, allObjectTargets, groupCenter, wallAt, snapping, snapMount } = deps.snaps

	/** Wall ends lying at `point`, as (wall, end) pairs. */
	function jointAt(point: Point): { id: number; end: 'a' | 'b' }[] {
		return runEndsAt(walls(), point)
	}

	/** Moves the given wall ends to `to`. */
	function moveEnds(ends: { id: number; end: 'a' | 'b' }[], to: Point): void {
		setWalls((all: EditWall[]) => movedRunEnds(all, ends, to))
	}

	/**
	 * Patches stairs whose geometry changed: the automatic step count and
	 * rise follow the new shape, a typed one stays.
	 */
	function reshapeStair(id: number, patch: Partial<EditStair>): void {
		const before = stairs().find((stair: EditStair) => stair.id === id)
		if (before) {
			patchStair(id, restepped(before, { ...before, ...patch }))
		}
	}

	/** Whether every point of the stairs' line lies on the sheet. */
	function stairOnSheet(shape: { a: Point; b: Point; turns: Point[] }): boolean {
		const { width, height } = sheet()
		return [shape.a, ...shape.turns, shape.b].every(
			(p: Point) => p[0] >= 0 && p[1] >= 0 && p[0] <= width && p[1] <= height,
		)
	}

	/** Drops turn `index` of the stairs' line (not the foot or the head), and its landing. */
	function removeStairTurn(stair: EditStair, index: number): void {
		const path = stairPath(stair)
		if (index <= 0 || index >= path.length - 1) {
			return
		}
		checkpoint()
		reshapeStair(stair.id, pathStair(path.filter((_, i: number) => i !== index)))
	}

	/** Drops corner `index` of a room that keeps at least three. */
	function removeRoomCorner(room: EditRoom, index: number): void {
		if (room.points.length <= 3) {
			return
		}
		checkpoint()
		patchRoom(room.id, { points: room.points.filter((_, i: number) => i !== index) })
	}

	// --- edits --------------------------------------------------------------

	function patchWall(id: number, patch: Partial<EditWall>): void {
		setWalls((all: EditWall[]) =>
			all.map((wall: EditWall) => (wall.id === id ? { ...wall, ...patch } : wall)),
		)
	}

	function patchOpening(id: number, patch: Partial<EditOpening>): void {
		setOpenings((all: EditOpening[]) =>
			all.map((opening: EditOpening) =>
				opening.id === id ? { ...opening, ...patch } : opening,
			),
		)
	}

	function patchSpanDoor(id: number, patch: Partial<EditSpanDoor>): void {
		setSpanDoors((all: EditSpanDoor[]) =>
			all.map((door: EditSpanDoor) => (door.id === id ? { ...door, ...patch } : door)),
		)
	}

	function patchPillar(id: number, patch: Partial<EditPillar>): void {
		setPillars((all: EditPillar[]) =>
			all.map((pillar: EditPillar) => (pillar.id === id ? { ...pillar, ...patch } : pillar)),
		)
	}

	/** Reshapes a pillar, kept on the sheet. */
	function reshapePillar(pillar: EditPillar, patch: Partial<NewPillar>): void {
		checkpoint()
		const next = reshaped(pillar, patch)
		patchPillar(pillar.id, {
			...next,
			center: pillarCenter({ altKey: true }, next, next.center, allObjectTargets()),
		})
	}

	function patchPartition(id: number, patch: Partial<EditPartition>): void {
		setPartitions((all: EditPartition[]) =>
			all.map((partition: EditPartition) =>
				partition.id === id ? { ...partition, ...patch } : partition,
			),
		)
	}

	function patchStair(id: number, patch: Partial<EditStair>): void {
		setStairs((all: EditStair[]) =>
			all.map((stair: EditStair) => (stair.id === id ? { ...stair, ...patch } : stair)),
		)
	}

	function patchTray(id: number, patch: Partial<EditTray>): void {
		setTrays((all: EditTray[]) =>
			all.map((tray: EditTray) => (tray.id === id ? { ...tray, ...patch } : tray)),
		)
	}

	function patchDesk(id: number, patch: Partial<EditDesk>): void {
		setDesks((all: EditDesk[]) =>
			all.map((desk: EditDesk) => (desk.id === id ? { ...desk, ...patch } : desk)),
		)
	}

	function patchDeskGroup(id: number, patch: Partial<EditDeskGroup>): void {
		setDeskGroups((all: EditDeskGroup[]) =>
			all.map((group: EditDeskGroup) => (group.id === id ? { ...group, ...patch } : group)),
		)
	}

	/** Resizes a desk group, keeping its front curve within what fits. */
	function resizeDeskGroup(group: EditDeskGroup, patch: Partial<NewDeskGroup>): void {
		checkpoint()
		const next = resized(group, patch)
		patchDeskGroup(group.id, {
			...next,
			center: groupCenter({ altKey: true }, next, next.center, allObjectTargets()),
		})
	}

	/** Links desk `index` of a group to a location, or unlinks it. */
	function linkGroupDesk(group: EditDeskGroup, index: number, id: number | undefined): void {
		checkpoint()
		const location_ids: EditDeskGroup['location_ids'] = [...group.location_ids]
		location_ids[index] = id ?? null
		patchDeskGroup(group.id, { location_ids })
	}

	function patchRoom(id: number, patch: Partial<EditRoom>): void {
		setRooms((all: EditRoom[]) =>
			all.map((room: EditRoom) => (room.id === id ? { ...room, ...patch } : room)),
		)
	}

	function patchPlacement(id: number, patch: Partial<FloorplanDrawingPlacementJson>): void {
		setPlacements((all: FloorplanDrawingPlacementJson[]) =>
			all.map((p: FloorplanDrawingPlacementJson) => (p.id === id ? { ...p, ...patch } : p)),
		)
	}

	function clampOffset(wall: EditWall, width: number, offset: number): number {
		const length = wallLength(wall)
		const half = Math.min(width, length) / 2
		return Math.min(length - half, Math.max(half, offset))
	}

	function addWall(a: Point, b: Point): void {
		checkpoint()
		setWalls((all: EditWall[]) => [
			...all,
			{ id: freshId(), a, b, thickness: thickness(), height: wallHeight() },
		])
	}

	function addOpening(kind: OpeningKind, at: Point): void {
		const hit = wallAt(at)
		if (!hit || wallLength(hit.wall) < MIN_OPENING_WIDTH) {
			return
		}
		checkpoint()
		const width = Math.min(DEFAULT_OPENING_WIDTH[kind], wallLength(hit.wall))
		const offset = snapping({ altKey: false }) ? roundTo(hit.offset, SNAP_STEP) : hit.offset
		const id = freshId()
		setOpenings((all: EditOpening[]) => [
			...all,
			{
				id,
				wall_id: hit.wall.id,
				kind,
				offset: clampOffset(hit.wall, width, offset),
				width,
				hinge: 'start',
				side: 'left',
				...DEFAULT_OPENING_HEIGHT[kind],
			},
		])
		setSelected({ kind: 'opening', id })
	}

	/** Puts a sliding door between walls from `a` to `b` and selects it; false when it does not fit. */
	function addSpanDoor(a: EditAnchor, b: EditAnchor): boolean {
		const ends = a.wall_id === b.wall_id ? null : spanEnds(walls(), { a, b })
		if (!ends || !spanFits(ends)) {
			return false
		}
		checkpoint()
		const id = freshId()
		setSpanDoors((all: EditSpanDoor[]) => [
			...all,
			{
				id,
				a,
				b,
				hinge: 'start',
				side: 'left',
				height: DEFAULT_OPENING_HEIGHT.sliding_door.height,
			},
		])
		setSelected({ kind: 'spanDoor', id })
		return true
	}

	function addPillar(center: Point): void {
		checkpoint()
		const id = freshId()
		setPillars((all: EditPillar[]) => [
			...all,
			{ id, center, ...newPillar(), height: wallHeight() },
		])
		setSelected({ kind: 'pillar', id })
	}

	function addPartition(a: Point, b: Point): void {
		checkpoint()
		setPartitions((all: EditPartition[]) => [
			...all,
			{ id: freshId(), a, b, thickness: partitionThickness(), height: partitionHeight() },
		])
	}

	/** New stairs along `path` (foot, turns, head) at the width set in the dock, treads and risers. */
	function newStair(path: Point[], width: number = stairWidth()): FloorplanStair {
		const line = { ...pathStair(path), width }
		const steps = defaultSteps(
			stairRun({ ...line, steps: 1 }),
			MIN_STAIR_STEPS,
			MAX_STAIR_STEPS,
		)
		const { risers } = stairBlocks({ ...line, steps })
		return { ...line, steps, rise: defaultStairRise(risers) }
	}

	/** Puts down the stairs being drawn, when they reach a head. */
	function finishStair(): void {
		const path = stairDraft()
		setStairDraft(null)
		setTyped('')
		if (!path || path.length < 2) {
			return
		}
		addStair(newStair(path))
	}

	/** Puts `stair` down and selects it. */
	function addStair(stair: FloorplanStair): void {
		checkpoint()
		const id = freshId()
		setStairs((all: EditStair[]) => [...all, { ...stair, id }])
		setSelected({ kind: 'stair', id })
	}

	/** Takes over stairs arriving from the floor below as this floor's own. */
	function adoptStair(stair: FloorplanStair): void {
		checkpoint()
		const id = freshId()
		setStairs((all: EditStair[]) => [...all, { ...stair, id }])
		setSelected({ kind: 'stair', id })
	}

	function addTray(a: Point, b: Point): void {
		checkpoint()
		setTrays((all: EditTray[]) => [
			...all,
			{ id: freshId(), a, b, width: trayWidth(), elevation: trayElevation() },
		])
	}

	function addDesk(a: Point, b: Point): void {
		checkpoint()
		const id = freshId()
		setDesks((all: EditDesk[]) => [
			...all,
			{ id, a, b, depth: deskDepth(), height: DEFAULT_DESK_HEIGHT },
		])
		setSelected({ kind: 'desk', id })
	}

	function addDeskGroup(center: Point): void {
		checkpoint()
		const id = freshId()
		setDeskGroups((all: EditDeskGroup[]) => [
			...all,
			{
				id,
				center,
				...newGroup(),
				height: DEFAULT_DESK_HEIGHT,
				location_ids: [null, null, null],
			},
		])
		setSelected({ kind: 'deskGroup', id })
	}

	/** Closes the room being drawn when it has three corners; drops it otherwise. */
	function finishRoom(): void {
		const points = roomDraft()
		setRoomDraft(null)
		if (!points || points.length < 3) {
			return
		}
		checkpoint()
		addRoom(points)
	}

	/** Adds a room with corners `points` and selects it (after a checkpoint). */
	function addRoom(points: Point[]): void {
		const id = freshId()
		setRooms((all: EditRoom[]) => [...all, { id, points }])
		setSelected({ kind: 'room', id })
	}

	/**
	 * True when a click of the room tool fills the room around it: the first
	 * click, while snapping, not snapped to a face or corner (which starts
	 * drawing the corners instead).
	 */
	function fillsRoom(e: { altKey: boolean }, draft: Point[]): boolean {
		return draft.length === 0 && snapping(e) && snapMark() === null
	}

	/** The room the walls close around `at`, when no room lies there yet. */
	function fillRoom(at: Point): Point[] | null {
		return inRoom(at, rooms()) ? null : roomInWalls(roomWalls(), at)
	}

	/** The walls with each sliding door between walls as a wall closing its gap. */
	function roomWalls(): RoomWall[] {
		const all = walls()
		const doors = spanDoors().flatMap((door: EditSpanDoor, i: number): RoomWall[] => {
			const ends = spanEnds(all, door)
			const wallA = all.find((wall: EditWall) => wall.id === door.a.wall_id)
			const wallB = all.find((wall: EditWall) => wall.id === door.b.wall_id)
			return ends && wallA && wallB
				? [
						{
							// Ids no wall has: walls get positive or negative fresh ids, never fractions.
							id: -0.5 - i,
							a: ends[0],
							b: ends[1],
							thickness: Math.min(wallA.thickness, wallB.thickness),
						},
					]
				: []
		})
		return [...all, ...doors]
	}

	/** Sets the length of a segment from `a`, moving its end `b` along it. */
	function lengthened(a: Point, b: Point, length: number): Point {
		const { width, height } = sheet()
		return clampPoint(along(a, direction(a, b), length), width, height)
	}

	/** Sets the length of straight stairs, moving their head `b` along them. */
	function setStairLength(stair: EditStair, length: number): void {
		const u = direction(stair.a, stair.b)
		const { width, height } = sheet()
		checkpoint()
		reshapeStair(stair.id, { b: clampPoint(along(stair.a, u, length), width, height) })
	}

	/** Sets the length of the flights `indexes` of the stairs' line together, the points after each moving along. */
	function setFlightLengths(stair: EditStair, indexes: number[], length: number): void {
		let shape: { a: Point; b: Point; turns: Point[] } = {
			a: stair.a,
			b: stair.b,
			turns: stair.turns,
		}
		for (const index of indexes) {
			shape = withFlightLength(shape, index, length)
		}
		if (stairOnSheet(shape)) {
			checkpoint()
			reshapeStair(stair.id, shape)
		}
	}

	/** Sets a wall's length, moving its end `b` (and the walls joined there) along it. */
	function setWallLength(wall: EditWall, length: number): void {
		const u = direction(wall.a, wall.b)
		const { width, height } = sheet()
		const to = clampPoint(along(wall.a, u, length), width, height)
		checkpoint()
		moveEnds(jointAt(wall.b), to)
	}

	/** Moves a door's hinge to the opening's other end; a sliding door slides open the other way. */
	function flipHinge(opening: EditOpening): void {
		checkpoint()
		patchOpening(opening.id, { hinge: opening.hinge === 'start' ? 'end' : 'start' })
	}

	/** Turns the way a sliding door between walls slides open. */
	function flipSlide(door: EditSpanDoor): void {
		checkpoint()
		patchSpanDoor(door.id, { hinge: door.hinge === 'start' ? 'end' : 'start' })
	}

	function removeMarker(id: number): void {
		checkpoint()
		setPlacements((all: FloorplanDrawingPlacementJson[]) =>
			all.filter((p: FloorplanDrawingPlacementJson) => p.id !== id),
		)
		if (selected()?.kind === 'marker' && selected()?.id === id) {
			setSelected(null)
		}
	}

	/** Places `candidate` at `at`; a device or outlet snaps onto a nearby tray, an outlet onto a wall face (`e`: Alt skips it). */
	function addPlacement(
		candidate: FloorplanCandidateJson,
		at: Point,
		e: { altKey: boolean } = { altKey: false },
	): void {
		const key = candidateKey(candidate)
		if (placed().has(key)) {
			return
		}
		checkpoint()
		showLayer('network')
		const id = freshId()
		const mounted = snapMount(e, at, candidate)
		const [x, y] = mounted?.at ?? at
		setSnapMark(null)
		setPlacements((all: FloorplanDrawingPlacementJson[]) => [
			...all,
			{
				id,
				rack_id: candidate.rack_id,
				device_id: candidate.device_id,
				interface_id: candidate.interface_id,
				jack_id: candidate.jack_id,
				port: candidate.port,
				x,
				y,
				name: candidate.name,
				status: candidate.status,
				role_icon: candidate.role_icon,
				elevation: mounted?.elevation ?? defaultMarkerElevation(candidate),
				rack_units: null,
			},
		])
		setSelected({ kind: 'marker', id })
	}

	return {
		jointAt,
		moveEnds,
		reshapeStair,
		stairOnSheet,
		removeStairTurn,
		removeRoomCorner,
		patchWall,
		patchOpening,
		patchSpanDoor,
		patchPillar,
		reshapePillar,
		patchPartition,
		patchStair,
		patchTray,
		patchDesk,
		patchDeskGroup,
		resizeDeskGroup,
		linkGroupDesk,
		patchRoom,
		patchPlacement,
		clampOffset,
		addWall,
		addOpening,
		addSpanDoor,
		addPillar,
		addPartition,
		newStair,
		finishStair,
		addStair,
		adoptStair,
		addTray,
		addDesk,
		addDeskGroup,
		finishRoom,
		addRoom,
		fillsRoom,
		fillRoom,
		lengthened,
		setStairLength,
		setFlightLengths,
		setWallLength,
		flipHinge,
		flipSlide,
		removeMarker,
		addPlacement,
	}
}
