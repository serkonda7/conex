import {
	DEFAULT_OPENING_HEIGHT,
	deskGroupFrontHalf,
	MAX_DESK_GROUP_ARM,
	MAX_DESK_GROUP_DEPTH,
	MAX_OPENING_WIDTH,
	MIN_DESK_DEPTH,
	MIN_DESK_GROUP_ARM,
	MIN_OPENING_WIDTH,
	type OpeningKind,
	wallAnchorPoint,
} from 'shared/src/schemas'
import { type Accessor, createMemo, createSignal } from 'solid-js'
import type {
	FloorplanDesk,
	FloorplanDeskGroup,
	FloorplanDrawingJson,
	FloorplanDrawingPlacementJson,
	FloorplanDrawingPut,
	FloorplanOffset,
	FloorplanOpening,
	FloorplanPartition,
	FloorplanPillar,
	FloorplanRoom,
	FloorplanSpanDoor,
	FloorplanStair,
	FloorplanTray,
	FloorplanWall,
} from '../../api/floorplan_drawings'
import { readStored, writeStored } from '../../lib/storage'
import {
	along,
	DEFAULT_DESK_GROUP,
	DESK_GROUP_DESKS,
	type DeskGroupShape,
	deskGroupCorners,
	deskGroupFront,
	direction,
	distance,
	movedStair,
	openingSpan,
	type PillarShapeOf,
	type Point,
	samePoint,
	stairLength,
	wallLength,
} from '../drawn_plan_geometry'
import { layerVisible, type PlanLayer } from '../drawn_plan_panels'
import type { FloorStack } from '../drawn_plan_stack'
import type { Sheet, StageReference } from '../drawn_plan_stage'
import type { StageZoom } from '../zoom_viewport'

/** Direction of `u` in degrees, clockwise from the x axis on screen. */
export function angleOf(u: Point): number {
	return (Math.atan2(u[1], u[0]) * 180) / Math.PI
}

/** Front corners of a desk group, two per desk in desk order. */
export function groupFrontCorners(group: DeskGroupShape): Point[] {
	return deskGroupCorners(group).slice(1 + DESK_GROUP_DESKS.length)
}

/** Resize cursor nearest to dragging toward `degrees` on screen. */
export function resizeCursor(degrees: number): string {
	const step = ((Math.round(degrees / 45) % 4) + 4) % 4
	return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][step] as string
}

/** Snap range on screen, px. */
export const SNAP_PX = 10

/** Snap step of points, lengths and moves, cm, whatever the grid size. */
export const SNAP_STEP = 10

/** Distance (cm) within which an outlet counts as on a wall face: snapped, then rounded on save. */
export const ON_FACE = 0.5

/** Shortest wall kept, cm. */
export const MIN_WALL = 1

/** Pointer travel on screen (px) that turns a press of the desk tool into a drag. */
/** Stairs as the stairs tool drags them out. */
export type DraggedStair = { a: Point; b: Point; turns: Point[]; width: number }

export const DRAG_PX = 4

/** Longest desk put down with one click, cm. */
export const MAX_DESK_LENGTH = 1000

/** Characters of a typed length. */
export const MAX_TYPED = 7

/** Undo steps kept. */
export const MAX_UNDO = 100

/** Grid steps to choose from, cm. */
export const GRID_STEPS = [25, 50, 100, 500, 1000] as const
export type GridStep = (typeof GRID_STEPS)[number]
export const DEFAULT_GRID_STEP: GridStep = 25
export const GRID_STORAGE_KEY = 'conex:drawn-plan-grid'

export function loadGridStep(): GridStep {
	const stored = Number(readStored(GRID_STORAGE_KEY))
	return GRID_STEPS.find((step) => step === stored) ?? DEFAULT_GRID_STEP
}

export const [gridStep, setGridStepSignal] = createSignal<GridStep>(loadGridStep())

export function setGridStep(step: GridStep): void {
	setGridStepSignal(step)
	writeStored(GRID_STORAGE_KEY, String(step))
}

export interface EditWall extends FloorplanWall {
	id: number
}

export interface EditOpening extends Omit<FloorplanOpening, 'wall'> {
	id: number
	wall_id: number
}

/** A point on a wall of the draft, by the wall's id. */
export interface EditAnchor {
	wall_id: number
	offset: number
}

export interface EditSpanDoor extends Omit<FloorplanSpanDoor, 'a' | 'b'> {
	id: number
	a: EditAnchor
	b: EditAnchor
}

/** Whether a sliding door between walls from `a` to `b` is neither too narrow nor too wide. */
export function spanFits([a, b]: [Point, Point]): boolean {
	const width = distance(a, b)
	return width >= MIN_OPENING_WIDTH && width <= MAX_OPENING_WIDTH
}

/** `anchor` moved along `wall` by the part of `delta` along it, kept on the wall. */
export function slidAnchor(wall: FloorplanWall, anchor: EditAnchor, delta: Point): EditAnchor {
	const u = direction(wall.a, wall.b)
	const offset = anchor.offset + delta[0] * u[0] + delta[1] * u[1]
	return { ...anchor, offset: Math.min(wallLength(wall), Math.max(0, offset)) }
}

/** Where the ends of `door` lie on `walls`; `null` while either wall is missing. */
export function spanEnds(
	walls: EditWall[],
	door: Pick<EditSpanDoor, 'a' | 'b'>,
): [Point, Point] | null {
	const wallA = walls.find((wall: EditWall) => wall.id === door.a.wall_id)
	const wallB = walls.find((wall: EditWall) => wall.id === door.b.wall_id)
	return wallA && wallB ? [wallAnchorPoint(wallA, door.a), wallAnchorPoint(wallB, door.b)] : null
}

/**
 * `door` with both ends slid along their walls by `delta` (each by the part
 * along its wall); unchanged when that would make it too narrow or too wide.
 */
export function slidSpanDoor<T extends Pick<EditSpanDoor, 'a' | 'b'>>(
	walls: EditWall[],
	door: T,
	delta: Point,
): T {
	const wallA = walls.find((wall: EditWall) => wall.id === door.a.wall_id)
	const wallB = walls.find((wall: EditWall) => wall.id === door.b.wall_id)
	if (!wallA || !wallB) {
		return door
	}
	const next = {
		...door,
		a: slidAnchor(wallA, door.a, delta),
		b: slidAnchor(wallB, door.b, delta),
	}
	const ends = spanEnds(walls, next)
	return ends && spanFits(ends) ? next : door
}

export interface EditPillar extends FloorplanPillar {
	id: number
}

export interface EditPartition extends FloorplanPartition {
	id: number
}

export interface EditStair extends FloorplanStair {
	id: number
}

export interface EditTray extends FloorplanTray {
	id: number
}

export interface EditDesk extends FloorplanDesk {
	id: number
}

export interface EditDeskGroup extends FloorplanDeskGroup {
	id: number
}

export interface EditRoom extends FloorplanRoom {
	id: number
}

/** Shape, size and rotation of the next pillar the tool puts down. */
export type NewPillar = Omit<PillarShapeOf, 'center'>

/** `pillar` with `patch`; a round pillar stays as deep as it is wide. */
export function reshaped<T extends NewPillar>(pillar: T, patch: Partial<NewPillar>): T {
	const next = { ...pillar, ...patch }
	return next.shape === 'round' ? { ...next, depth: next.width } : next
}

/** Size and rotation of the next desk group the tool puts down. */
export type NewDeskGroup = Omit<DeskGroupShape, 'center'>

/** Deepest front curve that fits a desk group, cm. */
export function maxCurve(group: Pick<DeskGroupShape, 'arm' | 'depth'>): number {
	return Math.max(
		0,
		Math.floor(
			Math.min(deskGroupFrontHalf(group.arm, group.depth), group.depth - group.arm / 2) * 100,
		) / 100,
	)
}

/** Shallowest and deepest a desk group with dividers `arm` long can be, cm. */
export function depthRange(arm: number): { min: number; max: number } {
	return {
		min: Math.max(MIN_DESK_DEPTH, Math.floor(arm / 2) + 1),
		max: Math.min(MAX_DESK_GROUP_DEPTH, Math.ceil(arm * 2) - 1),
	}
}

/** Shortest and longest dividers a desk group `depth` deep can have, cm. */
export function armRange(depth: number): { min: number; max: number } {
	return {
		min: Math.max(MIN_DESK_GROUP_ARM, Math.floor(depth / 2) + 1),
		max: Math.min(MAX_DESK_GROUP_ARM, Math.ceil(depth * 2) - 1),
	}
}

/** Deepest a desk group can be at all: one that still fits the longest dividers, cm. */
export const MAX_GROUP_DEPTH = Math.min(MAX_DESK_GROUP_DEPTH, MAX_DESK_GROUP_ARM * 2 - 1)

export function clampTo(value: number, range: { min: number; max: number }): number {
	return Math.min(range.max, Math.max(range.min, value))
}

/** Share of the deepest fitting curve a newly curved desk group front gets: that of the default group. */
export const CURVE_SHARE: number = DEFAULT_DESK_GROUP.curve / maxCurve(DEFAULT_DESK_GROUP)

/**
 * `group` with `patch`: a changed divider length or depth moves the other
 * one into range, and a curved front keeps its share of the deepest curve
 * that fits.
 */
export function resized<T extends NewDeskGroup>(group: T, patch: Partial<NewDeskGroup>): T {
	const next = { ...group, ...patch }
	if (patch.depth !== undefined && patch.arm === undefined) {
		next.arm = clampTo(next.arm, armRange(next.depth))
	} else {
		next.depth = clampTo(next.depth, depthRange(next.arm))
	}
	const before = maxCurve(group)
	const curve = patch.curve ?? (before > 0 ? (group.curve * maxCurve(next)) / before : 0)
	return { ...next, curve: Math.min(round2(curve), maxCurve(next)) }
}

/** `group` scaled by `factor` around its center, within the size limits. */
export function scaledGroup<T extends NewDeskGroup>(group: T, factor: number): T {
	const lowest = Math.max(MIN_DESK_GROUP_ARM / group.arm, MIN_DESK_DEPTH / group.depth)
	const highest = Math.min(MAX_DESK_GROUP_ARM / group.arm, MAX_GROUP_DEPTH / group.depth)
	const f = Math.min(highest, Math.max(lowest, factor))
	return resized(group, { arm: Math.round(group.arm * f), depth: Math.round(group.depth * f) })
}

/** The desk of `group` whose side of the center `at` lies on. */
export function nearestGroupDesk(group: DeskGroupShape, at: Point): number {
	const dot = (index: number): number => {
		const u = direction(group.center, deskGroupFront(group, index))
		return (at[0] - group.center[0]) * u[0] + (at[1] - group.center[1]) * u[1]
	}
	return DESK_GROUP_DESKS.reduce<number>(
		(best: number, index: number) => (dot(index) > dot(best) ? index : best),
		0,
	)
}

/** An angle in degrees within 0–360. */
export function normalDegrees(degrees: number): number {
	const value = ((degrees % 360) + 360) % 360
	return round2(value) === 360 ? 0 : value
}

/** Anything with an id and two ends that chains at shared ends: walls, dividers and trays. */
export interface Run {
	id: number
	a: Point
	b: Point
}

/** Ends of `runs` lying at `point`, as (run, end) pairs. */
export function runEndsAt(runs: Run[], point: Point): { id: number; end: 'a' | 'b' }[] {
	return runs.flatMap((run: Run) => [
		...(samePoint(run.a, point) ? [{ id: run.id, end: 'a' as const }] : []),
		...(samePoint(run.b, point) ? [{ id: run.id, end: 'b' as const }] : []),
	])
}

/** `runs` with the given ends moved to `to`. */
export function movedRunEnds<T extends Run>(
	runs: T[],
	ends: { id: number; end: 'a' | 'b' }[],
	to: Point,
): T[] {
	return runs.map((run: T) => {
		const moved = ends.filter((entry) => entry.id === run.id)
		if (moved.length === 0) {
			return run
		}
		const next = { ...run }
		for (const entry of moved) {
			next[entry.end] = to
		}
		return next
	})
}

export type Tool =
	| 'select'
	| 'move'
	| 'pick'
	| 'demolish'
	| 'wall'
	| 'partition'
	| 'pillar'
	| OpeningKind
	| 'stairs'
	| 'tray'
	| 'desk'
	| 'deskGroup'
	| 'room'
	| 'image'
	| 'calibrate'
	| 'align'

/** The layer holding what a tool draws, shown when the tool is picked. */
export const TOOL_LAYERS: Partial<Record<Tool, PlanLayer>> = {
	room: 'rooms',
	desk: 'desks',
	deskGroup: 'desks',
}

/** The layer of each kind of item that a layer hides. */
const KIND_LAYERS: Partial<Record<SelectedKind, PlanLayer>> = {
	room: 'rooms',
	desk: 'desks',
	deskGroup: 'desks',
	marker: 'network',
}

/** Whether items of `kind` show (their layer isn't hidden). */
export function kindShown(kind: SelectedKind): boolean {
	const layer = KIND_LAYERS[kind]
	return layer === undefined || layerVisible(layer)
}

export function isOpeningKind(value: unknown): value is OpeningKind {
	return value === 'door' || value === 'sliding_door' || value === 'window'
}

/** A tool that draws on the sheet, picked from the dock's catalog. */
export type DrawTool = Exclude<
	Tool,
	'select' | 'move' | 'pick' | 'demolish' | 'image' | 'calibrate' | 'align'
>

/** Tools of the rail over the stage: select, move the view, or act on what is already drawn. */
export type RailTool = 'select' | 'move' | 'pick' | 'demolish'

/** Modes of the catalog dock right of the stage. */
export type DockMode = 'build' | 'network' | 'plan'

export const SELECTED_KINDS = new Set<string>([
	'wall',
	'opening',
	'spanDoor',
	'pillar',
	'partition',
	'stair',
	'tray',
	'desk',
	'deskGroup',
	'room',
	'marker',
])

/** The item a stage key (`kind:id`) names. */
export function itemOfKey(key: string): Selected | null {
	const [kind, id] = key.split(':')
	return SELECTED_KINDS.has(kind) ? { kind: kind as SelectedKind, id: Number(id) } : null
}

/** Width of the selection card, its gap to the selection and the viewport's edge, px. */
export const CARD_WIDTH = 288
export const CARD_GAP = 12

/** Room the size chip under a selected desk takes, on screen, px. */
export const SIZE_CHIP_PX = 28

/** Least height the card gets beside the selection before it moves to the viewport's corner, px. */
export const CARD_MIN_HEIGHT = 160

/** The number key of a tool, shown on its tile. */
export type SelectedKind =
	| 'wall'
	| 'opening'
	| 'spanDoor'
	| 'pillar'
	| 'partition'
	| 'stair'
	| 'tray'
	| 'desk'
	| 'deskGroup'
	| 'room'
	| 'marker'

export interface Selected {
	kind: SelectedKind
	id: number
}

/** The draft's editable state, as one undo step restores it. */
export interface Snapshot {
	sheet: Sheet
	reference: StageReference | null
	offset: FloorplanOffset
	walls: EditWall[]
	openings: EditOpening[]
	spanDoors: EditSpanDoor[]
	pillars: EditPillar[]
	partitions: EditPartition[]
	stairs: EditStair[]
	trays: EditTray[]
	desks: EditDesk[]
	deskGroups: EditDeskGroup[]
	rooms: EditRoom[]
	placements: FloorplanDrawingPlacementJson[]
}

/** True while focus is in a text field, which keeps its own keys (undo, Delete). */
export function typingIn(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		(target instanceof HTMLElement && target.isContentEditable)
	)
}

/**
 * Drops the focus a mouse click leaves on a toggle button: otherwise the next
 * shortcut key turns it `:focus-visible` and the outline doubles its active border.
 * Keyboard activation (`detail` 0) keeps focus.
 */
export function blurAfterClick(e: MouseEvent): void {
	if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
		e.currentTarget.blur()
	}
}

export function round2(value: number): number {
	return Math.round(value * 100) / 100
}

export function roundPoint(p: Point): Point {
	return [round2(p[0]), round2(p[1])]
}

export function keyOf(selected: Selected): string {
	return `${selected.kind}:${selected.id}`
}

/** The draft's items of each selectable kind. */
export function itemLists(state: Snapshot): Record<SelectedKind, { id: number }[]> {
	return {
		wall: state.walls,
		opening: state.openings,
		spanDoor: state.spanDoors,
		pillar: state.pillars,
		partition: state.partitions,
		stair: state.stairs,
		tray: state.trays,
		desk: state.desks,
		deskGroup: state.deskGroups,
		room: state.rooms,
		marker: state.placements,
	}
}

/** What a selection box picks up without Ctrl: the furnishing, not the building. */
export const FURNISHING_KINDS: ReadonlySet<SelectedKind> = new Set(['desk', 'deskGroup', 'marker'])

/** Every item of the draft, as selections. */
export function allItems(state: Snapshot): Selected[] {
	return Object.entries(itemLists(state)).flatMap(([kind, items]) =>
		items.map((item: { id: number }) => ({ kind: kind as SelectedKind, id: item.id })),
	)
}

/** The ids of `items` of one kind. */
export function idsOf(items: Selected[], kind: SelectedKind): Set<number> {
	return new Set(items.filter((item: Selected) => item.kind === kind).map((item) => item.id))
}

/**
 * `state` with `items` moved point by point through `f`, pillars and desk
 * groups also turned by `turn` degrees. The ends of other walls, dividers
 * and trays joined to a moved one follow it; doors and windows go with
 * their wall, and slide along it when selected without it (`slide`), and
 * so do the ends of sliding doors between walls.
 */
export function transformed(
	state: Snapshot,
	items: Selected[],
	f: (p: Point) => Point,
	turn: number,
	slide: boolean,
): Snapshot {
	const runs = <T extends Run>(all: T[], picked: Set<number>): T[] => {
		const ends = all.filter((run: T) => picked.has(run.id)).flatMap((run: T) => [run.a, run.b])
		const moves = (p: Point): boolean => ends.some((end: Point) => samePoint(end, p))
		return all.map((run: T) => {
			const [a, b] = [moves(run.a), moves(run.b)]
			return a || b ? { ...run, a: a ? f(run.a) : run.a, b: b ? f(run.b) : run.b } : run
		})
	}
	const ids = (kind: SelectedKind): Set<number> => idsOf(items, kind)
	const walls = runs(state.walls, ids('wall'))
	const openingIds = ids('opening')
	const openings = state.openings.map((opening: EditOpening) => {
		const before = state.walls.find((w: EditWall) => w.id === opening.wall_id)
		const after = walls.find((w: EditWall) => w.id === opening.wall_id)
		if (!slide || !openingIds.has(opening.id) || !before || !after || before !== after) {
			return opening
		}
		// Alone, a door or window slides along its wall by the move along it.
		const u = direction(before.a, before.b)
		const at = along(before.a, u, opening.offset)
		const to = f(at)
		const length = wallLength(before)
		const half = Math.min(opening.width, length) / 2
		const offset = opening.offset + (to[0] - at[0]) * u[0] + (to[1] - at[1]) * u[1]
		return { ...opening, offset: Math.min(length - half, Math.max(half, offset)) }
	})
	const spanIds = ids('spanDoor')
	const spanDoors = state.spanDoors.map((door: EditSpanDoor) => {
		const kept = (id: number): boolean =>
			state.walls.find((w: EditWall) => w.id === id) ===
			walls.find((w: EditWall) => w.id === id)
		const ends = spanIds.has(door.id) && slide ? spanEnds(state.walls, door) : null
		// Moved with its walls, it already follows them.
		if (!ends || !kept(door.a.wall_id) || !kept(door.b.wall_id)) {
			return door
		}
		// Alone, a sliding door between walls slides its ends along them by the move.
		const to = f(ends[0])
		return slidSpanDoor(walls, door, [to[0] - ends[0][0], to[1] - ends[0][1]])
	})
	const turned = (degrees: number): number => normalDegrees(degrees + turn)
	const pillarIds = ids('pillar')
	const stairIds = ids('stair')
	const deskIds = ids('desk')
	const groupIds = ids('deskGroup')
	const roomIds = ids('room')
	const markerIds = ids('marker')
	return {
		...state,
		walls,
		openings,
		spanDoors,
		pillars: state.pillars.map((pillar: EditPillar) =>
			pillarIds.has(pillar.id)
				? { ...pillar, center: f(pillar.center), rotation: turned(pillar.rotation) }
				: pillar,
		),
		partitions: runs(state.partitions, ids('partition')),
		stairs: state.stairs.map((stair: EditStair) =>
			stairIds.has(stair.id) ? movedStair(stair, f) : stair,
		),
		trays: runs(state.trays, ids('tray')),
		desks: state.desks.map((desk: EditDesk) =>
			deskIds.has(desk.id) ? { ...desk, a: f(desk.a), b: f(desk.b) } : desk,
		),
		deskGroups: state.deskGroups.map((group: EditDeskGroup) =>
			groupIds.has(group.id)
				? { ...group, center: f(group.center), rotation: turned(group.rotation) }
				: group,
		),
		rooms: state.rooms.map((room: EditRoom) =>
			roomIds.has(room.id) ? { ...room, points: room.points.map(f) } : room,
		),
		placements: state.placements.map((placement: FloorplanDrawingPlacementJson) => {
			if (!markerIds.has(placement.id)) {
				return placement
			}
			const [x, y] = f([placement.x, placement.y])
			return { ...placement, x, y }
		}),
	}
}

/**
 * Sill and height of `opening` turned into a `kind`: its kind's defaults
 * become the new kind's, heights set by hand stay.
 */
export function switchedHeights(
	opening: Pick<FloorplanOpening, 'kind' | 'sill' | 'height'>,
	kind: OpeningKind,
): Pick<FloorplanOpening, 'sill' | 'height'> {
	const before = DEFAULT_OPENING_HEIGHT[opening.kind]
	const after = DEFAULT_OPENING_HEIGHT[kind]
	return {
		sill: opening.sill === before.sill ? after.sill : opening.sill,
		height: opening.height === before.height ? after.height : opening.height,
	}
}

/** Corners and edges of an object other things snap to, keyed like the selection. */
export interface ObjectOutline {
	key: string
	points: Point[]
	edges: [Point, Point][]
}

/**
 * `wrap` of each item, made once per item object (they are replaced on change,
 * never mutated): the layers' `<For>` leaves the DOM of unchanged items alone.
 */
export function createWrapped<T extends object, R>(
	items: Accessor<T[]>,
	wrap: (item: T) => R,
): Accessor<R[]> {
	const cache = new WeakMap<T, R>()
	return createMemo((): R[] =>
		items().map((item: T): R => {
			let wrapped = cache.get(item)
			if (wrapped === undefined) {
				wrapped = wrap(item)
				cache.set(item, wrapped)
			}
			return wrapped
		}),
	)
}

/** The wire form of a draft; also what "changed" is measured on. */
export function toPut(state: Snapshot): FloorplanDrawingPut {
	const walls = state.walls.filter((wall: EditWall) => wallLength(wall) >= MIN_WALL)
	const index = new Map(walls.map((wall: EditWall, i: number) => [wall.id, i]))
	return {
		width: round2(state.sheet.width),
		height: round2(state.sheet.height),
		reference: state.reference
			? {
					attachment_id: state.reference.attachment.id,
					x: round2(state.reference.x),
					y: round2(state.reference.y),
					width: round2(state.reference.width),
				}
			: null,
		offset: { x: round2(state.offset.x), y: round2(state.offset.y) },
		walls: walls.map((wall: EditWall) => ({
			a: roundPoint(wall.a),
			b: roundPoint(wall.b),
			thickness: round2(wall.thickness),
			height: round2(wall.height),
		})),
		openings: state.openings.flatMap((opening: EditOpening) => {
			const wallIndex = index.get(opening.wall_id)
			const wall = wallIndex === undefined ? undefined : walls[wallIndex]
			if (wallIndex === undefined || !wall || wallLength(wall) < MIN_OPENING_WIDTH) {
				return []
			}
			const [from, to] = openingSpan(wall, opening)
			return [
				{
					wall: wallIndex,
					kind: opening.kind,
					offset: round2((from + to) / 2),
					width: Math.max(MIN_OPENING_WIDTH, Math.floor((to - from) * 100) / 100),
					hinge: opening.hinge,
					side: opening.side,
					sill: round2(opening.sill),
					height: round2(opening.height),
				},
			]
		}),
		span_doors: state.spanDoors.flatMap((door: EditSpanDoor) => {
			const [wallA, wallB] = [index.get(door.a.wall_id), index.get(door.b.wall_id)]
			if (wallA === undefined || wallB === undefined || wallA === wallB) {
				return []
			}
			const anchor = (wall: number, at: EditAnchor): FloorplanSpanDoor['a'] => ({
				wall,
				offset: round2(Math.min(at.offset, wallLength(walls[wall] as EditWall))),
			})
			const ends = spanEnds(walls, door)
			if (!ends || !spanFits(ends)) {
				return []
			}
			return [
				{
					a: anchor(wallA, door.a),
					b: anchor(wallB, door.b),
					hinge: door.hinge,
					side: door.side,
					height: round2(door.height),
				},
			]
		}),
		pillars: state.pillars.map((pillar: EditPillar) => ({
			center: roundPoint(pillar.center),
			shape: pillar.shape,
			width: round2(pillar.width),
			depth: round2(pillar.shape === 'round' ? pillar.width : pillar.depth),
			rotation: round2(normalDegrees(pillar.rotation)),
			height: round2(pillar.height),
		})),
		partitions: state.partitions
			.filter((partition: EditPartition) => distance(partition.a, partition.b) >= MIN_WALL)
			.map((partition: EditPartition) => ({
				a: roundPoint(partition.a),
				b: roundPoint(partition.b),
				thickness: round2(partition.thickness),
				height: round2(partition.height),
			})),
		stairs: state.stairs
			.filter((stair: EditStair) => stairLength(stair) >= MIN_WALL)
			.map((stair: EditStair) => ({
				a: roundPoint(stair.a),
				b: roundPoint(stair.b),
				turns: stair.turns.map(roundPoint),
				width: round2(stair.width),
				steps: stair.steps,
				rise: round2(stair.rise),
			})),
		trays: state.trays
			.filter((tray: EditTray) => distance(tray.a, tray.b) >= MIN_WALL)
			.map((tray: EditTray) => ({
				a: roundPoint(tray.a),
				b: roundPoint(tray.b),
				width: round2(tray.width),
				elevation: round2(tray.elevation),
				...(tray.location_id === undefined ? {} : { location_id: tray.location_id }),
			})),
		desks: state.desks
			.filter((desk: EditDesk) => distance(desk.a, desk.b) >= MIN_WALL)
			.map((desk: EditDesk) => ({
				a: roundPoint(desk.a),
				b: roundPoint(desk.b),
				depth: round2(desk.depth),
				height: round2(desk.height),
				...(desk.location_id === undefined ? {} : { location_id: desk.location_id }),
			})),
		desk_groups: state.deskGroups.map((group: EditDeskGroup) => {
			const arm = round2(group.arm)
			const depth = round2(group.depth)
			return {
				center: roundPoint(group.center),
				rotation: round2(normalDegrees(group.rotation)),
				arm,
				depth,
				curve: Math.min(round2(group.curve), maxCurve({ arm, depth })),
				height: round2(group.height),
				location_ids: group.location_ids,
			}
		}),
		rooms: state.rooms.map((room: EditRoom) => ({
			points: room.points.map(roundPoint),
			...(room.location_id === undefined ? {} : { location_id: room.location_id }),
		})),
		placements: state.placements.map((placement: FloorplanDrawingPlacementJson) => ({
			...(placement.rack_id !== null
				? { rack_id: placement.rack_id }
				: placement.jack_id !== null
					? { jack_id: placement.jack_id }
					: placement.interface_id !== null
						? { interface_id: placement.interface_id }
						: { device_id: placement.device_id ?? undefined }),
			x: round2(placement.x),
			y: round2(placement.y),
			elevation: round2(placement.elevation),
		})),
	}
}

export const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** Props of `DrawnPlanEditor`. */
export interface DrawnPlanEditorProps {
	drawing: FloorplanDrawingJson
	zoom: StageZoom
	/** The building's other floors and the underlay, shared with the view. */
	stack: FloorStack
	/** A plan just created: Save keeps it even when nothing was drawn. */
	is_new?: boolean
	/** After a save; `close` when the editor should close too (Save & close). */
	on_saved: (drawing: FloorplanDrawingJson, close: boolean) => void
	on_cancel: () => void
	/** A save was refused: someone else changed the plan meanwhile. */
	on_conflict: () => void
	/** Opens the editor anew on the server's plan. */
	on_reload: (drawing: FloorplanDrawingJson) => void
	/** Leaves the editor, keeping a stored draft for next time. */
	on_later: () => void
	/** Page header slot the Cancel / Save buttons render into, in place of Edit. */
	actions_mount: HTMLElement | undefined
	/** Whether the shortcut overview is open; the page header has its button. */
	shortcuts: boolean
	on_shortcuts: (open: boolean) => void
}
