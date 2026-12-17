/**
 * Floors of a building, stacked: the plans of a location's child locations,
 * or of a site's top-level floors, share the building's frame through their
 * offsets (a sheet point `p` lies at `p + offset` in the building). A plan lists the
 * other floors of its building, may show the floor directly below faded
 * beneath its drawing (the underlay: on or off per browser, shared by the
 * view and the editor), likewise the floor directly above (outlined; one of the two at a time), and the editor may snap to it and offers the
 * stairs arriving from the floor directly below as ghosts to take over.
 */
import { IconMagnet } from '@tabler/icons-solidjs'
import { type Accessor, createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import {
	type FloorplanDrawingJson,
	type FloorplanOffset,
	type FloorplanStackFloorJson,
	type FloorplanStair,
	fetch_drawing,
	fetch_drawing_stack,
} from '../api/floorplan_drawings'
import { t } from '../i18n'
import { createRecord, createRowsFor, type ErrorSink, type QueryReturn } from '../lib/resource'
import { readStored, writeStored } from '../lib/storage'
import {
	movedStair,
	type Point,
	pillarCorners,
	pillarEdges,
	stairPath,
	stairShape,
	wallFaceTargets,
} from './drawn_plan_geometry'
import { ringEdges, type SnapTargets } from './drawn_plan_snap'
import {
	drawingSpanDoors,
	drawingWalls,
	PillarLayer,
	RoomLayer,
	type Sheet,
	SpanDoorLayer,
	StairGlyph,
	StairLayer,
	stageItems,
	WallLayer,
} from './drawn_plan_stage'

/** How far ends of stairs may lie apart and still be the same stairs, cm. */
const SAME_STAIR_CM = 1

const SNAP_STORAGE_KEY = 'conex:drawn-plan-snap-underlay'

const [underlaySnap, setUnderlaySnap] = createSignal(readStored(SNAP_STORAGE_KEY) !== 'false')

/** Whether the editor also snaps to the floor beneath (on by default, kept per browser). */
export function underlaySnapEnabled(): boolean {
	return underlaySnap()
}

function toggleUnderlaySnap(): void {
	const next = !underlaySnap()
	setUnderlaySnap(next)
	writeStored(SNAP_STORAGE_KEY, String(next))
}

/** What to add to a point of the floor at `other` to get the same building point on the floor at `own`. */
export function floorShift(own: FloorplanOffset, other: FloorplanOffset): Point {
	return [other.x - own.x, other.y - own.y]
}

/** The nearest floor below `level` of `floors` (lowest first); none without a storey. */
export function floorBelow(
	floors: FloorplanStackFloorJson[],
	level: number | null,
): FloorplanStackFloorJson | undefined {
	return level === null
		? undefined
		: floors
				.filter(
					(floor: FloorplanStackFloorJson) => floor.level !== null && floor.level < level,
				)
				.at(-1)
}

/** The nearest floor above `level` of `floors` (lowest first); none without a storey. */
export function floorAbove(
	floors: FloorplanStackFloorJson[],
	level: number | null,
): FloorplanStackFloorJson | undefined {
	return level === null
		? undefined
		: floors.find(
				(floor: FloorplanStackFloorJson) => floor.level !== null && floor.level > level,
			)
}

const UNDERLAY_STORAGE_KEY = 'conex:drawn-plan-underlay'

const [underlayShown, setUnderlayShown] = createSignal(readStored(UNDERLAY_STORAGE_KEY) === 'true')

/** Whether a floor shows beneath the plan (off by default, kept per browser). */
export function underlayVisible(): boolean {
	return underlayShown()
}

/** Shows or hides the floor beneath; showing it hides the floor above. */
export function setUnderlayVisible(shown: boolean): void {
	setUnderlayShown(shown)
	writeStored(UNDERLAY_STORAGE_KEY, String(shown))
	if (shown && aboveShown()) {
		setAboveVisible(false)
	}
}

const ABOVE_STORAGE_KEY = 'conex:drawn-plan-floor-above'

const [aboveShown, setAboveShown] = createSignal(
	!underlayShown() && readStored(ABOVE_STORAGE_KEY) === 'true',
)

/** Whether the floor above shows with the plan (off by default, kept per browser; never with the floor beneath). */
export function aboveVisible(): boolean {
	return aboveShown()
}

/** Shows or hides the floor above; showing it hides the floor beneath. */
export function setAboveVisible(shown: boolean): void {
	setAboveShown(shown)
	writeStored(ABOVE_STORAGE_KEY, String(shown))
	if (shown && underlayShown()) {
		setUnderlayVisible(false)
	}
}

/** The other floors of a plan's building and the ones shown with it. */
export interface FloorStack {
	floors: Accessor<FloorplanStackFloorJson[]>
	/** The floor shown beneath, while that is on: the floor directly below. */
	underlay: Accessor<FloorplanStackFloorJson | undefined>
	/** The underlay's plan, once loaded. */
	underlayDrawing: Accessor<FloorplanDrawingJson | null>
	/** The floor shown outlined, while that is on: the floor directly above. */
	above: Accessor<FloorplanStackFloorJson | undefined>
	/** The floor above's plan, once loaded. */
	aboveDrawing: Accessor<FloorplanDrawingJson | null>
}

/** The stack of `drawing`'s building; loads nothing for a plan without one. */
export function createFloorStack(
	drawing: Accessor<FloorplanDrawingJson>,
	onError: ErrorSink,
): FloorStack {
	const [rows] = createRowsFor(
		() => (drawing().building === null ? null : drawing().id),
		fetch_drawing_stack,
		onError,
	)
	const floors = (): FloorplanStackFloorJson[] => rows() ?? []
	const underlay = createMemo(() =>
		underlayShown() ? floorBelow(floors(), drawing().level) : undefined,
	)
	const [underlayDrawing] = createFloorDrawing(() => underlay()?.id, onError)
	const above = createMemo(() =>
		aboveShown() ? floorAbove(floors(), drawing().level) : undefined,
	)
	const [aboveDrawing] = createFloorDrawing(() => above()?.id, onError)
	return {
		floors,
		underlay,
		underlayDrawing: () => (underlay() ? (underlayDrawing() ?? null) : null),
		above,
		aboveDrawing: () => (above() ? (aboveDrawing() ?? null) : null),
	}
}

/** Another floor's plan by id; nothing loads while `id` is missing. */
export function createFloorDrawing(
	id: Accessor<number | undefined>,
	onError: ErrorSink,
): QueryReturn<FloorplanDrawingJson | null> {
	return createRecord(id, fetch_drawing, onError)
}

/** The editor's toggle for snapping to the floor beneath; shown while one is. */
export function UnderlaySnapToggle(props: { stack: FloorStack }): JSX.Element {
	return (
		<Show when={props.stack.underlay()}>
			<button
				type="button"
				class="floorplan-layer-toggle floorplan-names-toggle"
				aria-pressed={underlaySnap()}
				title={t('drawnPlan.snapUnderlayHint')}
				onClick={toggleUnderlaySnap}
			>
				<IconMagnet size={12} aria-hidden="true" />
				<span>{t('drawnPlan.snapUnderlay')}</span>
			</button>
		</Show>
	)
}

/** What the floor beneath offers to snap to, moved into this floor's sheet (`offset`). */
export interface UnderlayTargets {
	/** For walls: the walls' ends and center lines (reaching half their thickness). */
	walls: SnapTargets
	/** For everything else: the walls' faces and corners, the pillars, and the stairs' and rooms' outlines. */
	objects: SnapTargets
}

export function underlayTargets(
	drawing: FloorplanDrawingJson,
	offset: FloorplanOffset,
): UnderlayTargets {
	const [dx, dy] = floorShift(offset, drawing.offset)
	const move = (p: Point): Point => [p[0] + dx, p[1] + dy]
	const walls = drawing.walls.map((wall) => ({ ...wall, a: move(wall.a), b: move(wall.b) }))
	const faces = wallFaceTargets(walls)
	const outlines = [
		...drawing.stairs.map(
			(stair: FloorplanStair) => stairShape(movedStair(stair, move)).outline,
		),
		...drawing.rooms.map((room) => room.points.map(move)),
	]
	const pillars = drawing.pillars.map((pillar) => ({ ...pillar, center: move(pillar.center) }))
	return {
		walls: {
			points: walls.flatMap((wall) => [wall.a, wall.b]),
			lines: walls.map((wall) => ({ a: wall.a, b: wall.b, reach: wall.thickness / 2 })),
			boxes: [],
		},
		objects: {
			points: [...faces.points, ...outlines.flat(), ...pillars.flatMap(pillarCorners)],
			lines: [
				...faces.faces.map(([a, b]) => ({ a, b, reach: 0 })),
				...outlines.flatMap((outline) =>
					ringEdges(outline).map(([a, b]) => ({ a, b, reach: 0 })),
				),
				...pillars.flatMap(pillarEdges).map(([a, b]) => ({ a, b, reach: 0 })),
			],
			boxes: [],
		},
	}
}

/** `targets` with `extra` added, if any. */
export function withTargets(targets: SnapTargets, extra: SnapTargets | undefined): SnapTargets {
	return extra
		? {
				points: [...targets.points, ...extra.points],
				lines: [...targets.lines, ...extra.lines],
				boxes: [...targets.boxes, ...extra.boxes],
			}
		: targets
}

/**
 * Rooms, stairs, walls and pillars of another floor, inert, moved into this
 * floor's sheet (`offset`); outlined for the floor above.
 */
export function UnderlayLayer(props: {
	drawing: FloorplanDrawingJson
	offset: FloorplanOffset
	above?: boolean
}): JSX.Element {
	const shift = (): Point => floorShift(props.offset, props.drawing.offset)
	return (
		<g
			class="drawn-plan-underlay"
			classList={{ 'drawn-plan-underlay-above': props.above }}
			transform={`translate(${shift()[0]} ${shift()[1]})`}
		>
			<RoomLayer rooms={stageItems('underlay-room', props.drawing.rooms)} />
			<StairLayer
				stairs={props.drawing.stairs.map((stair: FloorplanStair, i: number) => ({
					key: `underlay-stair:${i}`,
					stair,
				}))}
			/>
			<SpanDoorLayer doors={drawingSpanDoors(props.drawing)} />
			<WallLayer walls={drawingWalls(props.drawing)} />
			<PillarLayer pillars={stageItems('underlay-pillar', props.drawing.pillars)} />
		</g>
	)
}

function samePoint(a: Point, b: Point): boolean {
	return Math.hypot(a[0] - b[0], a[1] - b[1]) <= SAME_STAIR_CM
}

/**
 * Stairs of the floor below (`below`) that arrive on this floor: moved into
 * this sheet (`offset`), lying on it, and not drawn here yet (no stairs with
 * the same ends).
 */
export function arrivingStairs(
	below: FloorplanDrawingJson,
	offset: FloorplanOffset,
	sheet: Sheet,
	drawn: Pick<FloorplanStair, 'a' | 'b'>[],
): FloorplanStair[] {
	const [dx, dy] = floorShift(offset, below.offset)
	const onSheet = (p: Point): boolean =>
		p[0] >= 0 && p[1] >= 0 && p[0] <= sheet.width && p[1] <= sheet.height
	return below.stairs.flatMap((stair: FloorplanStair) => {
		const moved = movedStair(stair, (p: Point): Point => [p[0] + dx, p[1] + dy])
		const known = drawn.some(
			(other: Pick<FloorplanStair, 'a' | 'b'>) =>
				samePoint(other.a, moved.a) && samePoint(other.b, moved.b),
		)
		return stairPath(moved).every(onSheet) && !known ? [moved] : []
	})
}

/** Stairs arriving from the floor below, dashed; pressing one takes it over. */
export function GhostStairLayer(props: {
	stairs: FloorplanStair[]
	on_adopt: (stair: FloorplanStair) => void
}): JSX.Element {
	return (
		<For each={props.stairs}>
			{(stair: FloorplanStair) => (
				<g
					class="drawn-plan-stairs drawn-plan-stair-ghost"
					onPointerDown={(e: PointerEvent) => {
						e.preventDefault()
						e.stopPropagation()
						props.on_adopt(stair)
					}}
				>
					<title>{t('drawnPlan.adoptStairs')}</title>
					<StairGlyph shape={stairShape(stair)} />
				</g>
			)}
		</For>
	)
}
