/**
 * Edit mode of a drawn floor plan. Works on a draft copy and sends it with
 * one `PUT` on save; cancel discards it.
 *
 * - Select (default): click a wall, door, window, pillar, room divider,
 *   stairs, cable tray, desk, desk group, room (by its outline or label) or
 *   marker to select it, drag it to move it. A selected wall, room divider,
 *   flight of stairs, tray or desk shows
 *   handles on its ends, a room on its corners, a desk group on its divider
 *   ends (drag to rotate); walls (and dividers, trays) joined at a moved end follow
 *   it, and so do the corners of rooms lying on a changed wall's faces
 *   (`drawn_plan_rooms`). A desk, desk group or stairs shows its distances
 *   to the nearest objects on each side, a door or window to the ends of
 *   its stretch of wall. The selection card floats beside the selection
 *   (below it, or above where there is more room): its fields edit it
 *   (length, thickness, width, heights, swing, steps, depth, rotation,
 *   linked locations, label), its actions rotate 90°, flip, turn a door's
 *   hinge, duplicate and delete it.
 * - Layout: the tool rail over the stage (select, pick up, demolish, snap),
 *   a hint bar for the active tool, and the catalog dock right of the stage:
 *   Build (walls & rooms, doors & windows, stairs & pillars, desks, cable
 *   trays), Network (the unplaced racks, devices and outlets) and Plan (sheet, reference image, building), next to the
 *   active tool's fields.
 * - Pick up: a click on an element makes its tool active with its
 *   settings (thickness, height, width, size, shape). Demolish: a click
 *   deletes it.
 * - Several items: Shift + click adds an item to the selection or takes it
 *   out, a drag over the empty sheet selects what lies wholly inside (doors
 *   and windows with their wall; Shift adds to the selection). A drag on
 *   one of them moves them all, snapped like one object; the selection
 *   card turns them 90° around their box's middle, duplicates them beside
 *   it and deletes them, and the arrow keys, Ctrl + D and Delete work on
 *   them too. Walls, dividers and trays joined to them stretch along.
 * - Drawing tools stay picked after each element, until Escape or another
 *   tool; the element just put down is selected.
 * - Wall / room divider / cable tray: each click adds a corner, chaining
 *   runs; clicking the
 *   chain's first corner closes it, a double click, Enter or Escape ends it.
 *   While drawing a wall, tray, stairs or room, typing a number sets the
 *   next line's length in cm toward the pointer; Enter puts it down.
 * - Door / sliding door / window: a click on a wall puts one there.
 * - Sliding door: a drag from one wall to another
 *   spans one between them (snapped to wall ends, square across
 *   the second wall, else 10 cm steps). Its ends stay on their walls: they
 *   follow them, slide along them when dragged and go with either wall.
 * - Pillar: a click puts one there, at the shape, size and rotation set
 *   in the dock.
 * - Stairs: shape (straight, L, U), turn and width are set beside the
 *   stage. Straight: a drag from the foot to the head, snapped flush against
 *   walls and objects; or a click at the foot, one at each turn (a landing),
 *   then a double click or Enter at the head (Escape drops them), which
 *   draws any shape. L or U: a drag over the stairwell's rectangle fills it
 *   (a U runs along the long side). The inspector changes the shape and
 *   each flight's length. A selected flight has handles: the
 *   foot and head slide along their flight, a landing slides along the
 *   flight it sits on (the next one follows), the two sides change the
 *   width (Alt: move a point freely); double-click a landing to remove it.
 *   The automatic step count and rise follow every change of shape, a typed
 *   one stays. A label by the head shows the steps and the riser / tread
 *   they make, in a warning colour when 2 risers + 1 tread is off 59-65 cm.
 * - Desk: a click puts one down at the length and depth set beside the
 *   stage, its back against the nearest wall face within its depth; a drag
 *   draws its back edge instead (the desk lies to the left of it, "Flip
 *   side" turns it over).
 * - Desk group: a click puts three desks around a divider there, at the
 *   rotation and size set in the dock.
 * - Room: a click inside closed walls (not snapped to a face or corner)
 *   fills the room up to their faces; otherwise each click adds a corner;
 *   clicking the first corner, a double click or Enter closes it, Escape
 *   drops it.
 * - Snap (toggle; Alt skips it, `drawn_plan_snap`): wall corners snap to
 *   wall ends, then onto walls; pillars, stairs, desks, desk groups and
 *   rooms to the walls' faces and to each other's corners and edges (and
 *   the dividers' faces), trays and dividers to the faces and others of
 *   their kind, markers to desks and rooms, devices and outlets onto cable
 *   trays (taking the tray's height), outlets onto wall faces. A moved object snaps corner
 *   on corner or flush against an edge (sliding into the next contact), else
 *   lines up its edges or center with other objects along dashed guides;
 *   otherwise everything takes 10 cm steps. Lines from a previous point keep
 *   multiples of 15°; Shift frees the angle.
 * - Keys: V does what Escape does (the browser keeps Escape in fullscreen):
 *   drops what is being drawn, then the tool, then the selection. I picks up an element's
 *   style and X demolishes, R turns the selection 90°, Ctrl + D duplicates the
 *   selection beside it (again on the copy repeats the step), the arrow
 *   keys nudge it (10 cm, Shift 1 m).
 * - Reference image: one of the owner's images (or a new upload) under the
 *   drawing, moved by dragging and scaled by two points a known distance
 *   apart.
 * - Markers: the palette's racks, devices and outlets are dragged onto the
 *   sheet or clicked to place them in the center, like on image plans.
 * - Undo / redo (Ctrl + Z, Ctrl + Shift + Z or Ctrl + Y, and the buttons).
 */

import type { ComboboxOption } from '@serkonda7/solid-components'
import {
	IconArrowBackUp,
	IconArrowForwardUp,
	IconArrowsHorizontal,
	IconArrowsMaximize,
	IconArrowsMove,
	IconCheck,
	IconColorPicker,
	IconCopy,
	IconDesk,
	IconDoor,
	IconFlipHorizontal,
	IconFlipVertical,
	IconHammer,
	IconHandMove,
	IconHandStop,
	IconLayoutGrid,
	IconMagnet,
	IconMap,
	IconMapPin,
	IconPointer,
	IconPolygon,
	IconRotateClockwise,
	IconRoute,
	IconRulerMeasure,
	IconSeparatorVertical,
	IconSquareFilled,
	IconStairsUp,
	IconTopologyRing,
	IconTopologyStar3,
	IconTrash,
	IconUpload,
	IconWall,
	IconWindow,
	IconX,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	DEFAULT_DESK_HEIGHT,
	DEFAULT_OPENING_HEIGHT,
	DEFAULT_PARTITION_HEIGHT,
	DEFAULT_TRAY_ELEVATION,
	DEFAULT_WALL_HEIGHT,
	defaultMarkerElevation,
	defaultStairRise,
	deskGroupFrontHalf,
	MAX_DESK_DEPTH,
	MAX_DESK_GROUP_ARM,
	MAX_DESK_GROUP_DEPTH,
	MAX_DRAWING_CM,
	MAX_DRAWING_HEIGHT,
	MAX_OPENING_WIDTH,
	MAX_PARTITION_THICKNESS,
	MAX_PILLAR_SIDE,
	MAX_ROOM_POINTS,
	MAX_STAIR_STEPS,
	MAX_STAIR_TURNS,
	MAX_STAIR_WIDTH,
	MAX_TRAY_WIDTH,
	MAX_WALL_THICKNESS,
	MIN_DESK_DEPTH,
	MIN_DESK_GROUP_ARM,
	MIN_OPENING_HEIGHT,
	MIN_OPENING_WIDTH,
	MIN_PARTITION_HEIGHT,
	MIN_PARTITION_THICKNESS,
	MIN_PILLAR_SIDE,
	MIN_STAIR_RISE,
	MIN_STAIR_STEPS,
	MIN_STAIR_WIDTH,
	MIN_TRAY_WIDTH,
	MIN_WALL_HEIGHT,
	MIN_WALL_THICKNESS,
	type OpeningKind,
	type PillarShape,
	wallAnchorPoint,
} from 'shared/src/schemas'
import {
	type Accessor,
	batch,
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	Index,
	type JSX,
	Match,
	on,
	onCleanup,
	onMount,
	Show,
	Switch,
} from 'solid-js'
import { Dynamic, Portal } from 'solid-js/web'
import {
	type AttachmentJson,
	type AttachmentOwner,
	fetch_attachments,
	upload_attachment,
} from '../api/attachments'
import {
	type FloorplanCandidateJson,
	type FloorplanDesk,
	type FloorplanDeskGroup,
	type FloorplanDrawingJson,
	type FloorplanDrawingPlacementJson,
	type FloorplanDrawingPut,
	type FloorplanLinkLocationJson,
	type FloorplanOffset,
	type FloorplanOpening,
	type FloorplanPartition,
	type FloorplanPillar,
	type FloorplanRoom,
	type FloorplanSpanDoor,
	type FloorplanStair,
	type FloorplanTray,
	type FloorplanWall,
	fetch_drawing_candidates,
	fetch_drawing_locations,
	put_drawing,
} from '../api/floorplan_drawings'
import {
	create_location,
	fetch_location,
	fetch_location_employees,
	type LocationType,
} from '../api/tenancy'
import { locale, type MessageKey, t, tp } from '../i18n'
import { pillarShapeOptions } from '../i18n/labels'
import { createRowsFor, useAction } from '../lib/resource'
import { useLeaveGuard } from '../lib/router'
import { readStored, writeStored } from '../lib/storage'
import { locationOptions } from '../pages/locations/options'
import { Combobox } from './combobox'
import {
	along,
	type Chair,
	clampPoint,
	constrainAngle,
	contentExtent,
	DEFAULT_DESK_DEPTH,
	DEFAULT_DESK_GROUP,
	DEFAULT_DESK_LENGTH,
	DEFAULT_OPENING_WIDTH,
	DEFAULT_PARTITION_THICKNESS,
	DEFAULT_PILLAR_SIDE,
	DEFAULT_STAIR_WIDTH,
	DEFAULT_TRAY_WIDTH,
	DEFAULT_WALL_THICKNESS,
	DESK_GROUP_DESKS,
	type DeskGroupShape,
	defaultSteps,
	deskChair,
	deskGroupChairs,
	deskGroupCorners,
	deskGroupDesk,
	deskGroupEdges,
	deskGroupFront,
	deskOutline,
	direction,
	distance,
	flightLengths,
	movedLanding,
	movedStair,
	movedStairEnd,
	openingShape,
	openingSpan,
	type PillarShapeOf,
	type Point,
	partitionOutline,
	pathStair,
	pillarCorners,
	pillarEdges,
	pillarOutline,
	polygonCenter,
	projectOnSegment,
	restepped,
	reversedStair,
	roundTo,
	SAME_JOINT,
	samePoint,
	spanDoorShape,
	stairBlocks,
	stairLength,
	stairMetrics,
	stairPath,
	stairRun,
	stairShape,
	stairSideEdges,
	stairWithWidth,
	wallFaceTargets,
	wallLength,
	wallMountAt,
	widenedStair,
	withFlightLength,
} from './drawn_plan_geometry'
import {
	type LayerCounts,
	LayerList,
	layerVisible,
	type PlanLayer,
	showLayer,
} from './drawn_plan_panels'
import { followWalls, inRoom, type RoomWall, roomAt, roomInWalls } from './drawn_plan_rooms'
import { EDITOR_SHORTCUTS, type ShortcutGroup, ShortcutsDialog } from './drawn_plan_shortcuts'
import {
	type Box,
	boxOf,
	type Guide,
	rayHit,
	ringEdges,
	type SnapTargets,
	snapEnabled,
	snapPoint,
	snapShift,
	toggleSnap,
} from './drawn_plan_snap'
import {
	arrivingStairs,
	createFloorDrawing,
	type FloorStack,
	floorBelow,
	GhostStairLayer,
	UnderlayLayer,
	UnderlaySnapToggle,
	type UnderlayTargets,
	underlaySnapEnabled,
	underlayTargets,
	withTargets,
} from './drawn_plan_stack'
import {
	DeskGroupLayer,
	DeskLayer,
	type DeskSeat,
	DrawnPlanStage,
	deskSeats,
	formatLength,
	locationNames,
	OpeningGlyph,
	PartitionLayer,
	PillarLayer,
	percentOf,
	pxPerCm,
	RoomLayer,
	referenceOpacity,
	referenceVisible,
	type Sheet,
	SpanDoorLayer,
	type StageReference,
	type StageWall,
	StairGlyph,
	StairLayer,
	setReferenceOpacity,
	svgPoints,
	TrayLayer,
	toggleReferenceVisible,
	WallLayer,
} from './drawn_plan_stage'
import { InlineError } from './feedback'
import { candidateKey, Palette } from './floorplan_palette'
import { IconLabel } from './icon_label'
import { MarkerGlyph, MarkerName, markerClasses, markerTitle } from './plan_markers'
import { ScaleDistanceDialog } from './scale_distance_dialog'
import type { StageZoom } from './zoom_viewport'

/** Direction of `u` in degrees, clockwise from the x axis on screen. */
function angleOf(u: Point): number {
	return (Math.atan2(u[1], u[0]) * 180) / Math.PI
}

/** Front corners of a desk group, two per desk in desk order. */
function groupFrontCorners(group: DeskGroupShape): Point[] {
	return deskGroupCorners(group).slice(1 + DESK_GROUP_DESKS.length)
}

/** Resize cursor nearest to dragging toward `degrees` on screen. */
function resizeCursor(degrees: number): string {
	const step = ((Math.round(degrees / 45) % 4) + 4) % 4
	return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][step] as string
}

/** Snap range on screen, px. */
const SNAP_PX = 10

/** Snap step of points, lengths and moves, cm, whatever the grid size. */
const SNAP_STEP = 10

/** Distance (cm) within which an outlet counts as on a wall face: snapped, then rounded on save. */
const ON_FACE = 0.5

/** Shortest wall kept, cm. */
const MIN_WALL = 1

/** Pointer travel on screen (px) that turns a press of the desk tool into a drag. */
/** Stairs as the stairs tool drags them out. */
type DraggedStair = { a: Point; b: Point; turns: Point[]; width: number }

const DRAG_PX = 4

/** Longest desk put down with one click, cm. */
const MAX_DESK_LENGTH = 1000

/** Characters of a typed length. */
const MAX_TYPED = 7

/** Undo steps kept. */
const MAX_UNDO = 100

/** Grid steps to choose from, cm. */
const GRID_STEPS = [25, 50, 100, 500, 1000] as const
type GridStep = (typeof GRID_STEPS)[number]
const DEFAULT_GRID_STEP: GridStep = 25
const GRID_STORAGE_KEY = 'conex:drawn-plan-grid'

function loadGridStep(): GridStep {
	const stored = Number(readStored(GRID_STORAGE_KEY))
	return GRID_STEPS.find((step) => step === stored) ?? DEFAULT_GRID_STEP
}

const [gridStep, setGridStepSignal] = createSignal<GridStep>(loadGridStep())

function setGridStep(step: GridStep): void {
	setGridStepSignal(step)
	writeStored(GRID_STORAGE_KEY, String(step))
}

interface EditWall extends FloorplanWall {
	id: number
}

interface EditOpening extends Omit<FloorplanOpening, 'wall'> {
	id: number
	wall_id: number
}

/** A point on a wall of the draft, by the wall's id. */
interface EditAnchor {
	wall_id: number
	offset: number
}

interface EditSpanDoor extends Omit<FloorplanSpanDoor, 'a' | 'b'> {
	id: number
	a: EditAnchor
	b: EditAnchor
}

/** Whether a sliding door between walls from `a` to `b` is neither too narrow nor too wide. */
function spanFits([a, b]: [Point, Point]): boolean {
	const width = distance(a, b)
	return width >= MIN_OPENING_WIDTH && width <= MAX_OPENING_WIDTH
}

/** `anchor` moved along `wall` by the part of `delta` along it, kept on the wall. */
function slidAnchor(wall: FloorplanWall, anchor: EditAnchor, delta: Point): EditAnchor {
	const u = direction(wall.a, wall.b)
	const offset = anchor.offset + delta[0] * u[0] + delta[1] * u[1]
	return { ...anchor, offset: Math.min(wallLength(wall), Math.max(0, offset)) }
}

/** Where the ends of `door` lie on `walls`; `null` while either wall is missing. */
function spanEnds(walls: EditWall[], door: Pick<EditSpanDoor, 'a' | 'b'>): [Point, Point] | null {
	const wallA = walls.find((wall: EditWall) => wall.id === door.a.wall_id)
	const wallB = walls.find((wall: EditWall) => wall.id === door.b.wall_id)
	return wallA && wallB ? [wallAnchorPoint(wallA, door.a), wallAnchorPoint(wallB, door.b)] : null
}

/**
 * `door` with both ends slid along their walls by `delta` (each by the part
 * along its wall); unchanged when that would make it too narrow or too wide.
 */
function slidSpanDoor<T extends Pick<EditSpanDoor, 'a' | 'b'>>(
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

interface EditPillar extends FloorplanPillar {
	id: number
}

interface EditPartition extends FloorplanPartition {
	id: number
}

interface EditStair extends FloorplanStair {
	id: number
}

interface EditTray extends FloorplanTray {
	id: number
}

interface EditDesk extends FloorplanDesk {
	id: number
}

interface EditDeskGroup extends FloorplanDeskGroup {
	id: number
}

interface EditRoom extends FloorplanRoom {
	id: number
}

/** Shape, size and rotation of the next pillar the tool puts down. */
type NewPillar = Omit<PillarShapeOf, 'center'>

/** `pillar` with `patch`; a round pillar stays as deep as it is wide. */
function reshaped<T extends NewPillar>(pillar: T, patch: Partial<NewPillar>): T {
	const next = { ...pillar, ...patch }
	return next.shape === 'round' ? { ...next, depth: next.width } : next
}

/** Size and rotation of the next desk group the tool puts down. */
type NewDeskGroup = Omit<DeskGroupShape, 'center'>

/** Deepest front curve that fits a desk group, cm. */
function maxCurve(group: Pick<DeskGroupShape, 'arm' | 'depth'>): number {
	return Math.max(
		0,
		Math.floor(
			Math.min(deskGroupFrontHalf(group.arm, group.depth), group.depth - group.arm / 2) * 100,
		) / 100,
	)
}

/** Shallowest and deepest a desk group with dividers `arm` long can be, cm. */
function depthRange(arm: number): { min: number; max: number } {
	return {
		min: Math.max(MIN_DESK_DEPTH, Math.floor(arm / 2) + 1),
		max: Math.min(MAX_DESK_GROUP_DEPTH, Math.ceil(arm * 2) - 1),
	}
}

/** Shortest and longest dividers a desk group `depth` deep can have, cm. */
function armRange(depth: number): { min: number; max: number } {
	return {
		min: Math.max(MIN_DESK_GROUP_ARM, Math.floor(depth / 2) + 1),
		max: Math.min(MAX_DESK_GROUP_ARM, Math.ceil(depth * 2) - 1),
	}
}

/** Deepest a desk group can be at all: one that still fits the longest dividers, cm. */
const MAX_GROUP_DEPTH = Math.min(MAX_DESK_GROUP_DEPTH, MAX_DESK_GROUP_ARM * 2 - 1)

function clampTo(value: number, range: { min: number; max: number }): number {
	return Math.min(range.max, Math.max(range.min, value))
}

/** Share of the deepest fitting curve a newly curved desk group front gets: that of the default group. */
const CURVE_SHARE: number = DEFAULT_DESK_GROUP.curve / maxCurve(DEFAULT_DESK_GROUP)

/**
 * `group` with `patch`: a changed divider length or depth moves the other
 * one into range, and a curved front keeps its share of the deepest curve
 * that fits.
 */
function resized<T extends NewDeskGroup>(group: T, patch: Partial<NewDeskGroup>): T {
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
function scaledGroup<T extends NewDeskGroup>(group: T, factor: number): T {
	const lowest = Math.max(MIN_DESK_GROUP_ARM / group.arm, MIN_DESK_DEPTH / group.depth)
	const highest = Math.min(MAX_DESK_GROUP_ARM / group.arm, MAX_GROUP_DEPTH / group.depth)
	const f = Math.min(highest, Math.max(lowest, factor))
	return resized(group, { arm: Math.round(group.arm * f), depth: Math.round(group.depth * f) })
}

/** The desk of `group` whose side of the center `at` lies on. */
function nearestGroupDesk(group: DeskGroupShape, at: Point): number {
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
function normalDegrees(degrees: number): number {
	const value = ((degrees % 360) + 360) % 360
	return round2(value) === 360 ? 0 : value
}

/** Anything with an id and two ends that chains at shared ends: walls, dividers and trays. */
interface Run {
	id: number
	a: Point
	b: Point
}

/** Ends of `runs` lying at `point`, as (run, end) pairs. */
function runEndsAt(runs: Run[], point: Point): { id: number; end: 'a' | 'b' }[] {
	return runs.flatMap((run: Run) => [
		...(samePoint(run.a, point) ? [{ id: run.id, end: 'a' as const }] : []),
		...(samePoint(run.b, point) ? [{ id: run.id, end: 'b' as const }] : []),
	])
}

/** `runs` with the given ends moved to `to`. */
function movedRunEnds<T extends Run>(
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

type Tool =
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
const TOOL_LAYERS: Partial<Record<Tool, PlanLayer>> = {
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
function kindShown(kind: SelectedKind): boolean {
	const layer = KIND_LAYERS[kind]
	return layer === undefined || layerVisible(layer)
}

function isOpeningKind(value: unknown): value is OpeningKind {
	return value === 'door' || value === 'sliding_door' || value === 'window'
}

/** Catalog label, name and icon of each kind of opening. */
const OPENING_UI: Record<
	OpeningKind,
	{ tool: MessageKey; name: MessageKey; icon: typeof IconDoor }
> = {
	door: {
		tool: 'drawnPlan.toolDoor',
		name: 'drawnPlan.door',
		icon: IconDoor,
	},
	sliding_door: {
		tool: 'drawnPlan.toolSlidingDoor',
		name: 'drawnPlan.slidingDoor',
		icon: IconArrowsHorizontal,
	},
	window: {
		tool: 'drawnPlan.toolWindow',
		name: 'drawnPlan.window',
		icon: IconWindow,
	},
}

/** A tool that draws on the sheet, picked from the dock's catalog. */
type DrawTool = Exclude<
	Tool,
	'select' | 'move' | 'pick' | 'demolish' | 'image' | 'calibrate' | 'align'
>

/** Icon, name and hint of each drawing tool. */
const DRAW_TOOLS: Record<DrawTool, { icon: typeof IconDoor; label: MessageKey; hint: MessageKey }> =
	{
		wall: { icon: IconWall, label: 'drawnPlan.toolWall', hint: 'drawnPlan.wallHint' },
		room: { icon: IconPolygon, label: 'drawnPlan.toolRoom', hint: 'drawnPlan.roomHint' },
		partition: {
			icon: IconSeparatorVertical,
			label: 'drawnPlan.toolPartition',
			hint: 'drawnPlan.partitionHint',
		},
		door: {
			icon: OPENING_UI.door.icon,
			label: OPENING_UI.door.tool,
			hint: 'drawnPlan.openingPlaceHint',
		},
		window: {
			icon: OPENING_UI.window.icon,
			label: OPENING_UI.window.tool,
			hint: 'drawnPlan.openingPlaceHint',
		},
		sliding_door: {
			icon: OPENING_UI.sliding_door.icon,
			label: OPENING_UI.sliding_door.tool,
			hint: 'drawnPlan.slidingDoorPlaceHint',
		},
		stairs: { icon: IconStairsUp, label: 'drawnPlan.toolStairs', hint: 'drawnPlan.stairsHint' },
		pillar: {
			icon: IconSquareFilled,
			label: 'drawnPlan.toolPillar',
			hint: 'drawnPlan.pillarHint',
		},
		desk: { icon: IconDesk, label: 'drawnPlan.toolDesk', hint: 'drawnPlan.deskHint' },
		deskGroup: {
			icon: IconTopologyStar3,
			label: 'drawnPlan.toolDeskGroup',
			hint: 'drawnPlan.deskGroupHint',
		},
		tray: { icon: IconRoute, label: 'drawnPlan.toolTray', hint: 'drawnPlan.trayHint' },
	}

/** Tools of the rail over the stage: select, move the view, or act on what is already drawn. */
type RailTool = 'select' | 'move' | 'pick' | 'demolish'

/** Tools of the rail over the stage, with their key. */
const RAIL_TOOLS: { tool: RailTool; key: string; icon: typeof IconDoor }[] = [
	{ tool: 'select', key: 'V', icon: IconPointer },
	{ tool: 'move', key: 'M', icon: IconHandStop },
	{ tool: 'pick', key: 'I', icon: IconColorPicker },
	{ tool: 'demolish', key: 'X', icon: IconHammer },
]

/** Modes of the catalog dock right of the stage. */
type DockMode = 'build' | 'network' | 'plan'

/** A tile of the catalog: a drawing tool. */
interface CatalogTile {
	tool: DrawTool
}

const DOCK_MODES: { value: DockMode; icon: typeof IconDoor; label: MessageKey }[] = [
	{ value: 'build', icon: IconWall, label: 'drawnPlan.modeBuild' },
	{ value: 'network', icon: IconTopologyRing, label: 'drawnPlan.modeNetwork' },
	{ value: 'plan', icon: IconMap, label: 'drawnPlan.modePlanLayers' },
]

const BUILD_TILES: CatalogTile[] = [
	{ tool: 'wall' },
	{ tool: 'room' },
	{ tool: 'partition' },
	{ tool: 'stairs' },
	{ tool: 'pillar' },
	{ tool: 'door' },
	{ tool: 'window' },
	{ tool: 'sliding_door' },
	{ tool: 'desk' },
	{ tool: 'deskGroup' },
	{ tool: 'tray' },
]

/** Mode of the dock that holds `tool`; `null` for the rail's tools. */
function catalogMode(tool: Tool): DockMode | null {
	const holds = (tiles: CatalogTile[]): boolean =>
		tiles.some((tile: CatalogTile) => tile.tool === tool)
	if (holds(BUILD_TILES)) {
		return 'build'
	}
	return tool === 'image' || tool === 'calibrate' || tool === 'align' ? 'plan' : null
}

/** Drawing tool of each kind of selected item, for its name and icon. */
const KIND_TOOLS: Record<Exclude<SelectedKind, 'opening' | 'marker'>, DrawTool> = {
	wall: 'wall',
	pillar: 'pillar',
	partition: 'partition',
	stair: 'stairs',
	tray: 'tray',
	desk: 'desk',
	deskGroup: 'deskGroup',
	room: 'room',
	spanDoor: 'sliding_door',
}

const SELECTED_KINDS = new Set<string>([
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
function itemOfKey(key: string): Selected | null {
	const [kind, id] = key.split(':')
	return SELECTED_KINDS.has(kind) ? { kind: kind as SelectedKind, id: Number(id) } : null
}

/** Treads of a stairs thumbnail: `count` lines `across`, from `from` on, `step` apart. */
function thumbTreads(from: Point, across: Point, step: Point, count: number): string {
	return Array.from({ length: count }, (_, i: number) => {
		const x = from[0] + step[0] * i
		const y = from[1] + step[1] * i
		return `M${x} ${y}l${across[0]} ${across[1]}`
	}).join('')
}

/** Small drawing of what a catalog tile draws. */
function TileThumb(props: { tile: CatalogTile }): JSX.Element {
	return (
		<svg class="drawn-plan-thumb" viewBox="0 0 80 56" aria-hidden="true">
			<Switch>
				<Match when={props.tile.tool === 'wall'}>
					<path class="drawn-plan-thumb-wall" d="M12 46V12h56" />
					<circle class="drawn-plan-thumb-dot" cx="68" cy="12" r="4" />
				</Match>
				<Match when={props.tile.tool === 'room'}>
					<rect class="drawn-plan-thumb-line" x="10" y="8" width="60" height="40" />
					<rect class="drawn-plan-thumb-room" x="16" y="14" width="48" height="28" />
				</Match>
				<Match when={props.tile.tool === 'partition'}>
					<path class="drawn-plan-thumb-line" d="M12 40h56M40 40V14" />
				</Match>
				<Match when={props.tile.tool === 'door'}>
					<path class="drawn-plan-thumb-wall" d="M6 44h20M56 44h18" />
					<path class="drawn-plan-thumb-leaf" d="M26 44V14" />
					<path class="drawn-plan-thumb-swing" d="M26 14a30 30 0 0 1 30 30" />
				</Match>
				<Match when={props.tile.tool === 'window'}>
					<path class="drawn-plan-thumb-wall" d="M6 28h16M58 28h16" />
					<rect class="drawn-plan-thumb-frame" x="22" y="24" width="36" height="8" />
					<path class="drawn-plan-thumb-glass" d="M22 28h36" />
				</Match>
				<Match when={props.tile.tool === 'sliding_door'}>
					<path class="drawn-plan-thumb-wall" d="M6 36h14M60 36h14" />
					<path class="drawn-plan-thumb-leaf" d="M20 32h24M36 40h24" />
					<path class="drawn-plan-thumb-swing" d="M44 20h14m-4-4 4 4-4 4" />
				</Match>
				<Match when={props.tile.tool === 'stairs'}>
					<rect class="drawn-plan-thumb-object" x="10" y="14" width="60" height="28" />
					<path
						class="drawn-plan-thumb-tread"
						d={thumbTreads([18, 14], [0, 28], [7, 0], 8)}
					/>
					<path class="drawn-plan-thumb-swing" d="M14 28h48m-6-5 6 5-6 5" />
				</Match>
				<Match when={props.tile.tool === 'pillar'}>
					<rect class="drawn-plan-thumb-solid" x="31" y="19" width="18" height="18" />
				</Match>
				<Match when={props.tile.tool === 'desk'}>
					<rect
						class="drawn-plan-thumb-object"
						x="16"
						y="12"
						width="48"
						height="22"
						rx="2"
					/>
					<circle class="drawn-plan-thumb-chair" cx="40" cy="44" r="6" />
				</Match>
				<Match when={props.tile.tool === 'deskGroup'}>
					<g transform="translate(40 30)">
						<For each={[0, 120, 240]}>
							{(angle: number) => (
								<rect
									class="drawn-plan-thumb-object"
									x="-7"
									y="-26"
									width="14"
									height="22"
									transform={`rotate(${angle})`}
								/>
							)}
						</For>
					</g>
				</Match>
				<Match when={props.tile.tool === 'tray'}>
					<path class="drawn-plan-thumb-tray" d="M12 46V14h56" />
				</Match>
			</Switch>
		</svg>
	)
}

/** Width of the selection card, its gap to the selection and the viewport's edge, px. */
const CARD_WIDTH = 288
const CARD_GAP = 12

/** Room the size chip under a selected desk takes, on screen, px. */
const SIZE_CHIP_PX = 28

/** Least height the card gets beside the selection before it moves to the viewport's corner, px. */
const CARD_MIN_HEIGHT = 160

/** The number key of a tool, shown on its tile. */
type SelectedKind =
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

interface Selected {
	kind: SelectedKind
	id: number
}

/** The draft's editable state, as one undo step restores it. */
interface Snapshot {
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
function typingIn(target: EventTarget | null): boolean {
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
function blurAfterClick(e: MouseEvent): void {
	if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
		e.currentTarget.blur()
	}
}

function round2(value: number): number {
	return Math.round(value * 100) / 100
}

function roundPoint(p: Point): Point {
	return [round2(p[0]), round2(p[1])]
}

function keyOf(selected: Selected): string {
	return `${selected.kind}:${selected.id}`
}

/** The draft's items of each selectable kind. */
function itemLists(state: Snapshot): Record<SelectedKind, { id: number }[]> {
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
const FURNISHING_KINDS: ReadonlySet<SelectedKind> = new Set(['desk', 'deskGroup', 'marker'])

/** Every item of the draft, as selections. */
function allItems(state: Snapshot): Selected[] {
	return Object.entries(itemLists(state)).flatMap(([kind, items]) =>
		items.map((item: { id: number }) => ({ kind: kind as SelectedKind, id: item.id })),
	)
}

/** The ids of `items` of one kind. */
function idsOf(items: Selected[], kind: SelectedKind): Set<number> {
	return new Set(items.filter((item: Selected) => item.kind === kind).map((item) => item.id))
}

/**
 * `state` with `items` moved point by point through `f`, pillars and desk
 * groups also turned by `turn` degrees. The ends of other walls, dividers
 * and trays joined to a moved one follow it; doors and windows go with
 * their wall, and slide along it when selected without it (`slide`), and
 * so do the ends of sliding doors between walls.
 */
function transformed(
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
function switchedHeights(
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
interface ObjectOutline {
	key: string
	points: Point[]
	edges: [Point, Point][]
}

/**
 * `wrap` of each item, made once per item object (they are replaced on change,
 * never mutated): the layers' `<For>` leaves the DOM of unchanged items alone.
 */
function createWrapped<T extends object, R>(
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
function toPut(state: Snapshot): FloorplanDrawingPut {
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

/** A number field of the selection card or the dock that commits on change. */
function NumberField(props: {
	label: string
	value: number
	min: number
	max: number
	step?: number
	on_commit: (value: number) => void
}): JSX.Element {
	return (
		<label>
			<span>{props.label}</span>
			<input
				type="number"
				class="drawn-plan-control"
				value={String(round2(props.value))}
				min={props.min}
				max={props.max}
				step={props.step ?? 1}
				onChange={(e: Event & { currentTarget: HTMLInputElement }) => {
					const value = Number(e.currentTarget.value)
					if (Number.isFinite(value) && value >= props.min && value <= props.max) {
						props.on_commit(value)
					} else {
						e.currentTarget.value = String(round2(props.value))
					}
				}}
			/>
		</label>
	)
}

/** Straight or curved front of a desk group's desks. */
function GroupFrontField(props: {
	group: NewDeskGroup
	on_commit: (patch: Partial<NewDeskGroup>) => void
}): JSX.Element {
	return (
		<label>
			<span>{t('drawnPlan.groupFront')}</span>
			<select
				class="drawn-plan-control"
				value={props.group.curve > 0 ? 'curved' : 'straight'}
				onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
					props.on_commit({
						curve:
							e.currentTarget.value === 'curved'
								? round2(CURVE_SHARE * maxCurve(props.group))
								: 0,
					})
				}
			>
				<option value="straight">{t('drawnPlan.frontStraight')}</option>
				<option value="curved">{t('drawnPlan.frontCurved')}</option>
			</select>
		</label>
	)
}

/** Divider length, depth and front of a desk group; a changed length or depth moves the other into range. */
function DeskGroupFields(props: {
	group: NewDeskGroup
	on_commit: (patch: Partial<NewDeskGroup>) => void
}): JSX.Element {
	return (
		<>
			<NumberField
				label={t('drawnPlan.dividerLength')}
				value={props.group.arm}
				min={MIN_DESK_GROUP_ARM}
				max={MAX_DESK_GROUP_ARM}
				on_commit={(arm: number) => props.on_commit({ arm })}
			/>
			<NumberField
				label={t('drawnPlan.groupDepth')}
				value={props.group.depth}
				min={MIN_DESK_DEPTH}
				max={MAX_GROUP_DEPTH}
				on_commit={(depth: number) => props.on_commit({ depth })}
			/>
			<GroupFrontField group={props.group} on_commit={props.on_commit} />
		</>
	)
}

/** Shape, size and rotation of a pillar; a round one has one diameter. */
function PillarFields(props: {
	pillar: NewPillar
	on_commit: (patch: Partial<NewPillar>) => void
}): JSX.Element {
	return (
		<>
			<label>
				<span>{t('drawnPlan.pillarShape')}</span>
				<select
					class="drawn-plan-control"
					value={props.pillar.shape}
					onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
						const shape = pillarShapeOptions().find(
							(option) => option.value === e.currentTarget.value,
						)?.value
						if (shape) {
							props.on_commit({ shape })
						}
					}}
				>
					<For each={pillarShapeOptions()}>
						{(option: { value: PillarShape; label: string }) => (
							<option value={option.value}>{option.label}</option>
						)}
					</For>
				</select>
			</label>
			<NumberField
				label={t(props.pillar.shape === 'round' ? 'drawnPlan.diameter' : 'drawnPlan.width')}
				value={props.pillar.width}
				min={MIN_PILLAR_SIDE}
				max={MAX_PILLAR_SIDE}
				on_commit={(width: number) => props.on_commit({ width })}
			/>
			<Show when={props.pillar.shape === 'rect'}>
				<NumberField
					label={t('drawnPlan.depth')}
					value={props.pillar.depth}
					min={MIN_PILLAR_SIDE}
					max={MAX_PILLAR_SIDE}
					on_commit={(depth: number) => props.on_commit({ depth })}
				/>
				<NumberField
					label={t('drawnPlan.rotation')}
					value={props.pillar.rotation}
					min={0}
					max={360}
					on_commit={(rotation: number) =>
						props.on_commit({ rotation: normalDegrees(rotation) })
					}
				/>
			</Show>
		</>
	)
}

/**
 * Options of a linked-location picker: `locations` in tree order, named with
 * their ancestors as detail (`locationOptions`), those `keep` leaves out
 * dropped. A linked `value` missing from `locations` (hidden or deleted)
 * comes first under its known name.
 */
function linkOptions(
	locations: FloorplanLinkLocationJson[],
	value: number | undefined,
	known: Map<number, string>,
	keep: (location: FloorplanLinkLocationJson) => boolean = (): boolean => true,
): ComboboxOption[] {
	const kept = new Set(locations.filter(keep).map((location) => location.id))
	const options = locationOptions(locations)
		.filter((option) => kept.has(Number(option.value)))
		.map((option) => ({ ...option, value: String(option.value) }))
	return value === undefined || options.some((option) => option.value === String(value))
		? options
		: [
				{
					value: String(value),
					label: known.get(value) ?? t('drawnPlan.unknownLocation', { id: value }),
				},
				...options,
			]
}

/** Whether a desk or desk group may link to `location`. */
function isDeskLocation(location: FloorplanLinkLocationJson): boolean {
	return location.type === 'desk'
}

/** The location a desk or cable tray links to, picked from the owner's locations (all types unless `keep` narrows them). */
function LocationField(props: {
	/** Field label; "Location" without one. */
	label?: string
	value: number | undefined
	locations: FloorplanLinkLocationJson[]
	/** Names of linked locations missing from `locations` (hidden or deleted). */
	known: Map<number, string>
	on_commit: (value: number | undefined) => void
	/** Creates a location named after the search text and links it. */
	on_add: (name: string) => void
	/** Text of the pinned create entry. */
	add_label: string
	/** Which locations to offer; all without one. */
	keep?: (location: FloorplanLinkLocationJson) => boolean
}): JSX.Element {
	const id = createUniqueId()
	return (
		<div class="floorplan-inspector-field">
			<label for={id}>{props.label ?? t('drawnPlan.location')}</label>
			<Combobox
				id={id}
				value={props.value === undefined ? '' : String(props.value)}
				onChange={(raw: string) => props.on_commit(raw === '' ? undefined : Number(raw))}
				options={linkOptions(props.locations, props.value, props.known, props.keep)}
				emptyLabel={t('drawnPlan.noLocation')}
				onAdd={props.on_add}
				addLabel={props.add_label}
			/>
		</div>
	)
}

/**
 * The room location a drawn room links to: the owner's rooms and building sections no other room of
 * the plan links to, searchable, each with its ancestors beside it.
 */
function RoomLocationField(props: {
	value: number | undefined
	locations: FloorplanLinkLocationJson[]
	/** Names of linked locations missing from `locations` (hidden or deleted). */
	known: Map<number, string>
	/** Locations other rooms of the plan link to. */
	taken: ReadonlySet<number>
	on_commit: (value: number | undefined) => void
	/** Creates a room named after the search text and links it. */
	on_add: (name: string) => void
}): JSX.Element {
	const options = (): ComboboxOption[] =>
		linkOptions(
			props.locations,
			props.value,
			props.known,
			(location: FloorplanLinkLocationJson) =>
				(location.type === 'room' || location.type === 'building') &&
				(location.id === props.value || !props.taken.has(location.id)),
		)
	return (
		<div class="floorplan-inspector-field">
			<Combobox
				ariaLabel={t('locationType.room')}
				autofocus
				value={props.value === undefined ? '' : String(props.value)}
				onChange={(raw: string) => props.on_commit(raw === '' ? undefined : Number(raw))}
				options={options()}
				emptyLabel={t('drawnPlan.noRoom')}
				onAdd={props.on_add}
				addLabel={t('drawnPlan.createRoom')}
			/>
		</div>
	)
}

/** The employees sitting at the linked desk location, read-only (they are assigned on the employee). */
function DeskEmployees(props: { location: number | undefined }): JSX.Element {
	const [employees] = createRowsFor(() => props.location, fetch_location_employees)
	return (
		<Show when={(employees() ?? []).length > 0}>
			<p class="field-hint">
				{t('location.employees')}:{' '}
				<For each={employees()}>
					{(employee: { id: number; name: string }, index: () => number) => (
						<>
							{index() > 0 ? ', ' : ''}
							<a href={`/employees/${employee.id}`}>{employee.name}</a>
						</>
					)}
				</For>
			</p>
		</Show>
	)
}

export function DrawnPlanEditor(props: {
	drawing: FloorplanDrawingJson
	zoom: StageZoom
	/** The building's other floors and the underlay, shared with the view. */
	stack: FloorStack
	/** A plan just created: Save keeps it even when nothing was drawn. */
	is_new?: boolean
	/** After a save; `close` when the editor should close too (Save & close). */
	on_saved: (drawing: FloorplanDrawingJson, close: boolean) => void
	on_cancel: () => void
	/** Page header slot the Cancel / Save buttons render into, in place of Edit. */
	actions_mount: HTMLElement | undefined
	/** Whether the shortcut overview is open; the page header has its button. */
	shortcuts: boolean
	on_shortcuts: (open: boolean) => void
}): JSX.Element {
	const zoom = props.zoom
	const [error, setError] = createSignal<string | null>(null)
	// Items added in the editor get negative ids, which never clash.
	let nextId = -1
	const freshId = (): number => nextId--

	const initialWalls: EditWall[] = props.drawing.walls.map((wall: FloorplanWall, i: number) => ({
		...wall,
		id: i + 1,
	}))
	const [sheet, setSheet] = createSignal<Sheet>({
		width: props.drawing.width,
		height: props.drawing.height,
	})
	const [reference, setReference] = createSignal<StageReference | null>(props.drawing.reference)
	/** Storey of the owning location, set on the location. */
	const level = (): number | null => props.drawing.level
	const [sheetOffset, setSheetOffset] = createSignal<FloorplanOffset>(props.drawing.offset)
	const [walls, setWallsOnly] = createSignal<EditWall[]>(initialWalls)
	const [openings, setOpenings] = createSignal<EditOpening[]>(
		props.drawing.openings.map(({ wall, ...opening }: FloorplanOpening, i: number) => ({
			...opening,
			id: i + 1,
			wall_id: wall + 1,
		})),
	)
	const [spanDoors, setSpanDoors] = createSignal<EditSpanDoor[]>(
		props.drawing.span_doors.map((door: FloorplanSpanDoor, i: number) => ({
			...door,
			id: i + 1,
			a: { wall_id: door.a.wall + 1, offset: door.a.offset },
			b: { wall_id: door.b.wall + 1, offset: door.b.offset },
		})),
	)
	const [pillars, setPillars] = createSignal<EditPillar[]>(
		props.drawing.pillars.map((pillar: FloorplanPillar, i: number) => ({
			...pillar,
			id: i + 1,
		})),
	)
	const [partitions, setPartitions] = createSignal<EditPartition[]>(
		props.drawing.partitions.map((partition: FloorplanPartition, i: number) => ({
			...partition,
			id: i + 1,
		})),
	)
	const [stairs, setStairs] = createSignal<EditStair[]>(
		props.drawing.stairs.map((stair: FloorplanStair, i: number) => ({ ...stair, id: i + 1 })),
	)
	const [trays, setTrays] = createSignal<EditTray[]>(
		props.drawing.trays.map((tray: FloorplanTray, i: number) => ({ ...tray, id: i + 1 })),
	)
	const [desks, setDesks] = createSignal<EditDesk[]>(
		props.drawing.desks.map((desk: FloorplanDesk, i: number) => ({ ...desk, id: i + 1 })),
	)
	const [deskGroups, setDeskGroups] = createSignal<EditDeskGroup[]>(
		props.drawing.desk_groups.map((group: FloorplanDeskGroup, i: number) => ({
			...group,
			id: i + 1,
		})),
	)
	const [rooms, setRooms] = createSignal<EditRoom[]>(
		props.drawing.rooms.map((room: FloorplanRoom, i: number) => ({ ...room, id: i + 1 })),
	)
	/**
	 * Walls and rooms as a drag found them: the corners follow the walls from
	 * there, so a wall dragged across a corner does not pick it up.
	 */
	let dragStart: { walls: EditWall[]; rooms: EditRoom[] } | null = null

	/** Changes the walls; the corners of rooms lying on a changed wall's faces follow it. */
	function setWalls(update: (all: EditWall[]) => EditWall[]): void {
		const before = walls()
		const after = update(before)
		if (dragging() && !dragStart) {
			dragStart = { walls: before, rooms: rooms() }
		}
		const from = dragging() ? dragStart : null
		batch(() => {
			setWallsOnly(after)
			setRooms((all: EditRoom[]) =>
				from ? followWalls(from.rooms, from.walls, after) : followWalls(all, before, after),
			)
		})
	}
	const [placements, setPlacements] = createSignal<FloorplanDrawingPlacementJson[]>(
		props.drawing.placements,
	)
	/** The selected items: one is edited in the selection card, more move, turn, duplicate and delete together. */
	const [selection, setSelection] = createSignal<Selected[]>([])
	/** The one selected item, `null` while none or several are selected. */
	const selected = createMemo((): Selected | null => {
		const all = selection()
		return all.length === 1 ? (all[0] as Selected) : null
	})
	const setSelected = (next: Selected | null): void => {
		setSelection(next ? [next] : [])
	}
	const selectedKeys = createMemo(() => new Set(selection().map(keyOf)))
	/** Desk (0–2) of a desk group picked by a second click, for its link; kept with the group's key. */
	const [groupDeskPick, setGroupDeskPick] = createSignal<{ key: string; index: number } | null>(
		null,
	)
	/** The picked desk of the selected desk group; `null` while the whole group is edited. */
	const groupDesk = (): number | null => {
		const pick = groupDeskPick()
		const current = selected()
		return pick && current?.kind === 'deskGroup' && keyOf(current) === pick.key
			? pick.index
			: null
	}
	/** The picked desk, as an object a keyed `Show` remounts on. */
	const pickedDesk = createMemo((): { index: number } | null => {
		const index = groupDesk()
		return index === null ? null : { index }
	})
	/** Keys the stage highlights: the selection, and a group's picked desk (`<group key>:<index>`). */
	const stageSelectedKeys = createMemo((): Set<string> => {
		const index = groupDesk()
		const current = selected()
		return index === null || !current
			? selectedKeys()
			: new Set([...selectedKeys(), `${keyOf(current)}:${index}`])
	})
	/** True while several items are selected. */
	const multiple = (): boolean => selection().length > 1
	/** Selection box being dragged over the sheet. */
	const [marquee, setMarquee] = createSignal<{ a: Point; b: Point } | null>(null)
	const [tool, setToolSignal] = createSignal<Tool>('select')
	const [thickness, setThickness] = createSignal(DEFAULT_WALL_THICKNESS)
	const [wallHeight, setWallHeight] = createSignal(DEFAULT_WALL_HEIGHT)
	const [partitionThickness, setPartitionThickness] = createSignal(DEFAULT_PARTITION_THICKNESS)
	const [partitionHeight, setPartitionHeight] = createSignal(DEFAULT_PARTITION_HEIGHT)
	const [newPillar, setNewPillar] = createSignal<NewPillar>({
		shape: 'rect',
		width: DEFAULT_PILLAR_SIDE,
		depth: DEFAULT_PILLAR_SIDE,
		rotation: 0,
	})
	const [trayWidth, setTrayWidth] = createSignal(DEFAULT_TRAY_WIDTH)
	const [trayElevation, setTrayElevation] = createSignal(DEFAULT_TRAY_ELEVATION)
	const [deskDepth, setDeskDepth] = createSignal(DEFAULT_DESK_DEPTH)
	const [newGroup, setNewGroup] = createSignal<NewDeskGroup>({
		rotation: 0,
		...DEFAULT_DESK_GROUP,
	})
	/** First end of the sliding door between walls being drawn, and the second one under the pointer. */
	const [spanStart, setSpanStart] = createSignal<EditAnchor | null>(null)
	const [spanHover, setSpanHover] = createSignal<EditAnchor | null>(null)
	/** Corner the next wall, divider or tray of a chain starts at, and the chain's first corner. */
	const [chain, setChain] = createSignal<{ first: Point; last: Point } | null>(null)
	/** First end of the desk being drawn. */
	const [lineStart, setLineStart] = createSignal<Point | null>(null)
	/** Foot and turns of the stairs being drawn. */
	const [stairDraft, setStairDraft] = createSignal<Point[] | null>(null)
	/** Width the stairs tool draws. */
	const [stairWidth, setStairWidth] = createSignal(DEFAULT_STAIR_WIDTH)
	/** Stairs being dragged out: the pressed point and the stairs the pointer makes. */
	const [stairPress, setStairPress] = createSignal<{
		start: Point
		plan: DraggedStair | null
	} | null>(null)
	/** Length typed while drawing a wall, tray, stairs or room edge (cm), as typed. */
	const [typed, setTyped] = createSignal('')
	/** The desk a click would put down under the pointer. */
	const [quickGhost, setQuickGhost] = createSignal<{ a: Point; b: Point } | null>(null)
	const [deskLength, setDeskLength] = createSignal(DEFAULT_DESK_LENGTH)
	/** True while an object or handle is dragged; hides the selection's actions. */
	const [dragging, setDragging] = createSignal(false)
	/** Corners of the room being drawn. */
	const [roomDraft, setRoomDraft] = createSignal<Point[] | null>(null)
	/** Pointer inside closed walls, where a click of the room tool fills the room. */
	const [fillAt, setFillAt] = createSignal<Point | null>(null)
	/** Pointer on the sheet (cm), snapped while a tool draws. */
	const [hover, setHover] = createSignal<Point | null>(null)
	const [pointer, setPointer] = createSignal<Point | null>(null)
	const [snapMark, setSnapMark] = createSignal<Point | null>(null)
	/** Alignment guides of the point or object being placed. */
	const [guides, setGuides] = createSignal<Guide[]>([])
	/** Scale points on the reference image: the first, then both while the distance is asked. */
	const [calibration, setCalibration] = createSignal<{ a: Point; b: Point | null } | null>(null)
	const [askDistance, setAskDistance] = createSignal(false)
	const [undoStack, setUndoStack] = createSignal<Snapshot[]>([])
	const [redoStack, setRedoStack] = createSignal<Snapshot[]>([])
	const [search, setSearch] = createSignal('')
	const [mode, setMode] = createSignal<DockMode>('build')
	const [dragged, setDragged] = createSignal<string | null>(null)
	const [sequence, setSequence] = createSignal<number | null>(null)
	const [stage, setStage] = createSignal<HTMLDivElement>()
	const save = useAction(setError)
	const owner: AttachmentOwner =
		props.drawing.site_id !== null
			? { site_id: props.drawing.site_id }
			: { location_id: props.drawing.location_id ?? 0 }
	const [images, { refetch: refetchImages }] = createRowsFor(
		() => owner,
		fetch_attachments,
		setError,
	)
	const [candidates] = createRowsFor(() => props.drawing.id, fetch_drawing_candidates, setError)
	const [linkLocations, { refetch: refetchLinkLocations }] = createRowsFor(
		() => props.drawing.id,
		fetch_drawing_locations,
		setError,
	)
	const createAction = useAction(setError)

	/**
	 * Creates a `type` location named `name` for a picker and hands its id to
	 * `link` once the pickers list it. It goes under the linked room at `at`,
	 * else under the plan's location (top level on a site's plan). The location
	 * exists right away; Cancel only drops the link.
	 */
	async function addLinkLocation(
		name: string,
		type: LocationType,
		at: Point | null,
		link: (id: number) => void,
	): Promise<void> {
		if (name === '') {
			setError(t('drawnPlan.createNeedsName'))
			return
		}
		const room = at === null ? undefined : roomAt(at, rooms())
		const parent = room?.location_id ?? props.drawing.location_id
		let created: number | undefined
		await createAction.run(async () => {
			const site =
				props.drawing.site_id === null
					? (await fetch_location(props.drawing.location_id ?? 0)).map(
							(row) => row.site_id,
						)
					: Result.ok(props.drawing.site_id)
			if (Result.isError(site)) {
				return site
			}
			const res = await create_location({
				name,
				type,
				site_id: site.value,
				parent_id: parent,
			})
			if (Result.isOk(res)) {
				created = res.value.id
			}
			return res
		})
		if (created !== undefined) {
			await refetchLinkLocations()
			link(created)
		}
	}

	/** Names of every location a desk, desk group, room or tray may show: those linked on load, then the candidates. */
	const knownLocations = createMemo(() =>
		locationNames([...props.drawing.linked_locations, ...(linkLocations() ?? [])]),
	)

	/** The nearest floor below at the draft's storey, whose stairs arrive here. */
	const below = createMemo(() => floorBelow(props.stack.floors(), level()))
	const [belowDrawing] = createFloorDrawing(() => below()?.id, setError)
	const ghostStairs = createMemo((): FloorplanStair[] => {
		const plan = below() ? belowDrawing() : null
		return plan ? arrivingStairs(plan, sheetOffset(), sheet(), stairs()) : []
	})

	const snapshot = (): Snapshot => ({
		sheet: sheet(),
		reference: reference(),
		offset: sheetOffset(),
		walls: walls(),
		openings: openings(),
		spanDoors: spanDoors(),
		pillars: pillars(),
		partitions: partitions(),
		stairs: stairs(),
		trays: trays(),
		desks: desks(),
		deskGroups: deskGroups(),
		rooms: rooms(),
		placements: placements(),
	})
	/** The plan as last saved, or as loaded; Save moves it on. */
	const [baseline, setBaseline] = createSignal(JSON.stringify(toPut(snapshot())))
	// A drag counts as changed without serializing the plan on every pointer
	// move; its release compares again.
	const dirty = createMemo(() => dragging() || JSON.stringify(toPut(snapshot())) !== baseline())

	const placed = createMemo(
		() => new Set(placements().map((p: FloorplanDrawingPlacementJson) => candidateKey(p))),
	)

	/** Candidates not yet on the draft, for the Network mode's count. */
	const freeCount = createMemo(
		() =>
			(candidates() ?? []).filter(
				(item: FloorplanCandidateJson) => !placed().has(candidateKey(item)),
			).length,
	)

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

	const selectedWall = createMemo(() => {
		const current = selected()
		return current?.kind === 'wall'
			? walls().find((wall: EditWall) => wall.id === current.id)
			: undefined
	})
	const selectedOpening = createMemo(() => {
		const current = selected()
		return current?.kind === 'opening'
			? openings().find((opening: EditOpening) => opening.id === current.id)
			: undefined
	})
	/** The selected door or sliding door, which has a hinge. */
	const selectedDoor = createMemo(() => {
		const opening = selectedOpening()
		return opening && opening.kind !== 'window' ? opening : undefined
	})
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
	const selectedSpanDoor = createMemo(() => {
		const current = selected()
		return current?.kind === 'spanDoor'
			? spanDoors().find((door: EditSpanDoor) => door.id === current.id)
			: undefined
	})
	const stagePillars = createWrapped(pillars, (pillar: EditPillar) => ({
		key: `pillar:${pillar.id}`,
		item: pillar,
	}))
	const stagePartitions = createWrapped(partitions, (partition: EditPartition) => ({
		key: `partition:${partition.id}`,
		item: partition,
	}))
	const selectedPillar = createMemo(() => {
		const current = selected()
		return current?.kind === 'pillar'
			? pillars().find((pillar: EditPillar) => pillar.id === current.id)
			: undefined
	})
	const selectedPartition = createMemo(() => {
		const current = selected()
		return current?.kind === 'partition'
			? partitions().find((partition: EditPartition) => partition.id === current.id)
			: undefined
	})
	const stageStairs = createWrapped(stairs, (stair: EditStair) => ({
		key: `stair:${stair.id}`,
		stair,
	}))

	const selectedStair = createMemo(() => {
		const current = selected()
		return current?.kind === 'stair'
			? stairs().find((stair: EditStair) => stair.id === current.id)
			: undefined
	})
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
	/** Key of the room whose label the pointer is over. */
	const [hoveredRoom, setHoveredRoom] = createSignal<string | null>(null)
	const stageRooms = createWrapped(rooms, (room: EditRoom) => ({
		key: `room:${room.id}`,
		item: room,
	}))
	const selectedTray = createMemo(() => {
		const current = selected()
		return current?.kind === 'tray'
			? trays().find((tray: EditTray) => tray.id === current.id)
			: undefined
	})
	const selectedDesk = createMemo(() => {
		const current = selected()
		return current?.kind === 'desk'
			? desks().find((desk: EditDesk) => desk.id === current.id)
			: undefined
	})
	const selectedGroup = createMemo(() => {
		const current = selected()
		return current?.kind === 'deskGroup'
			? deskGroups().find((group: EditDeskGroup) => group.id === current.id)
			: undefined
	})
	const selectedRoom = createMemo(() => {
		const current = selected()
		return current?.kind === 'room'
			? rooms().find((room: EditRoom) => room.id === current.id)
			: undefined
	})
	const selectedMarker = createMemo(() => {
		const current = selected()
		return current?.kind === 'marker'
			? placements().find((p: FloorplanDrawingPlacementJson) => p.id === current.id)
			: undefined
	})
	/** The wall face the selected outlet sits on (snapped onto it), shown highlighted. */
	const mountedFace = createMemo((): [Point, Point] | null => {
		const marker = selectedMarker()
		return marker?.port
			? (wallMountAt([marker.x, marker.y], walls(), ON_FACE)?.face ?? null)
			: null
	})

	// --- undo / redo -------------------------------------------------------

	/** Records the draft as it stands, before a change, as an undo step. */
	function checkpoint(): void {
		setUndoStack((stack: Snapshot[]) => [...stack, snapshot()].slice(-MAX_UNDO))
		setRedoStack([])
	}

	function restore(state: Snapshot): void {
		setSheet(state.sheet)
		setReference(state.reference)
		setSheetOffset(state.offset)
		setWallsOnly(state.walls)
		setOpenings(state.openings)
		setSpanDoors(state.spanDoors)
		setPillars(state.pillars)
		setPartitions(state.partitions)
		setStairs(state.stairs)
		setTrays(state.trays)
		setDesks(state.desks)
		setDeskGroups(state.deskGroups)
		setRooms(state.rooms)
		setPlacements(state.placements)
		const lists = itemLists(state)
		setSelection((all: Selected[]) =>
			all.filter((item: Selected) => lists[item.kind].some((x) => x.id === item.id)),
		)
	}

	function undo(): void {
		const stack = undoStack()
		const previous = stack[stack.length - 1]
		if (previous) {
			setRedoStack((all: Snapshot[]) => [...all, snapshot()])
			setUndoStack(stack.slice(0, -1))
			restore(previous)
		}
	}

	function redo(): void {
		const stack = redoStack()
		const next = stack[stack.length - 1]
		if (next) {
			setUndoStack((all: Snapshot[]) => [...all, snapshot()])
			setRedoStack(stack.slice(0, -1))
			restore(next)
		}
	}

	// --- pointer mapping and snapping ---------------------------------------

	/** Position of a pointer event on the sheet in cm, clamped to it. */
	function stagePoint(e: { clientX: number; clientY: number }): Point {
		const box = stage()?.getBoundingClientRect()
		if (!box || box.width === 0 || box.height === 0) {
			return [0, 0]
		}
		const { width, height } = sheet()
		return clampPoint(
			[
				((e.clientX - box.left) / box.width) * width,
				((e.clientY - box.top) / box.height) * height,
			],
			width,
			height,
		)
	}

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

	/** Width × depth of the selected desk or desk group, under it and its chairs. */
	function SizeChip(chip: { width: number; depth: number }): JSX.Element {
		return (
			<Show when={furnitureBox()}>
				{(box: () => Box) => (
					<span
						class="drawn-plan-label drawn-plan-label-below"
						style={toPercent([(box().x0 + box().x1) / 2, box().y1])}
					>
						{t('drawnPlan.sizeChip', {
							width: Math.round(chip.width),
							depth: Math.round(chip.depth),
						})}
					</span>
				)}
			</Show>
		)
	}

	/** Style of a corner handle at `at` of a shape around `center`: its cursor points away from the center. */
	function cornerHandle(at: Point, center: Point): JSX.CSSProperties {
		return {
			...toPercent(at),
			cursor: resizeCursor(angleOf([at[0] - center[0], at[1] - center[1]])),
		}
	}

	/** Snap range in cm at the current zoom. */
	function snapRange(): number {
		const px = pxPerCm(zoom, sheet())
		return px > 0 ? SNAP_PX / px : 0
	}

	function snapping(e: { altKey: boolean }): boolean {
		return snapEnabled() && !e.altKey
	}

	/** One coordinate snapped to the 10 cm step. */
	function snapAxis(value: number): number {
		return roundTo(value, SNAP_STEP)
	}

	/** Wall ends and wall lines (reaching half their thickness), but not of the walls in `exclude`. */
	function wallTargets(exclude: Set<number> = new Set()): SnapTargets {
		const targets = walls().filter((wall: EditWall) => !exclude.has(wall.id))
		return withTargets(
			{
				points: targets.flatMap((wall: EditWall) => [wall.a, wall.b]),
				lines: targets.map((wall: EditWall) => ({
					a: wall.a,
					b: wall.b,
					reach: wall.thickness / 2,
				})),
				boxes: [],
			},
			belowTargets()?.walls,
		)
	}

	/** What the floor beneath offers to snap to, while shown and snapped to. */
	const belowTargets = createMemo((): UnderlayTargets | null => {
		const other = props.stack.underlayDrawing()
		return other && underlaySnapEnabled() ? underlayTargets(other, sheetOffset()) : null
	})

	const faces = createMemo(() => wallFaceTargets(walls()))

	/** Extents of the walls along a screen axis (diagonal walls' boxes would mislead), faces included. */
	const wallBoxes = createMemo((): Box[] => {
		const all = faces().faces
		return walls().flatMap((wall: EditWall, i: number): Box[] => {
			const [first, second] = [all[2 * i], all[2 * i + 1]]
			const straight =
				Math.abs(wall.a[0] - wall.b[0]) < SAME_JOINT ||
				Math.abs(wall.a[1] - wall.b[1]) < SAME_JOINT
			return straight && first && second ? [boxOf([...first, ...second])] : []
		})
	})

	// One memo per kind, so a change recomputes only its kind's geometry.
	const pillarOutlines = createMemo((): ObjectOutline[] =>
		pillars().map((pillar: EditPillar) => ({
			key: `pillar:${pillar.id}`,
			points: pillarCorners(pillar),
			edges: pillarEdges(pillar),
		})),
	)
	const partitionOutlines = createMemo((): ObjectOutline[] =>
		partitions().map((partition: EditPartition) => {
			const outline = partitionOutline(partition)
			return { key: `partition:${partition.id}`, points: outline, edges: ringEdges(outline) }
		}),
	)
	const stairOutlines = createMemo((): ObjectOutline[] =>
		stairs().map((stair: EditStair) => {
			const outline = stairShape(stair).outline
			return { key: `stair:${stair.id}`, points: outline, edges: ringEdges(outline) }
		}),
	)
	const deskOutlines = createMemo((): ObjectOutline[] =>
		desks().map((desk: EditDesk) => {
			const outline = deskOutline(desk)
			return { key: `desk:${desk.id}`, points: outline, edges: ringEdges(outline) }
		}),
	)
	const deskGroupOutlines = createMemo((): ObjectOutline[] =>
		deskGroups().map((group: EditDeskGroup) => ({
			key: `deskGroup:${group.id}`,
			points: deskGroupCorners(group),
			edges: deskGroupEdges(group),
		})),
	)
	const roomOutlines = createMemo((): ObjectOutline[] =>
		rooms().map((room: EditRoom) => ({
			key: `room:${room.id}`,
			points: room.points,
			edges: ringEdges(room.points),
		})),
	)
	/** Every object other things snap to. */
	const outlines = createMemo((): ObjectOutline[] => [
		...pillarOutlines(),
		...partitionOutlines(),
		...stairOutlines(),
		...deskOutlines(),
		...deskGroupOutlines(),
		...roomOutlines(),
	])

	/**
	 * What pillars, stairs, desks, desk groups and rooms snap to: the walls'
	 * faces and their corners, and the corners and edges of the other objects
	 * and the room dividers (not those keyed in `exclude`, which are being
	 * edited).
	 */
	function objectTargets(exclude: Set<string> = new Set()): SnapTargets {
		const { points, faces: lines } = faces()
		const others = outlines().filter((outline) => !exclude.has(outline.key))
		return withTargets(
			{
				points: [...points, ...others.flatMap((outline) => outline.points)],
				lines: [
					...lines.map(([a, b]) => ({ a, b, reach: 0 })),
					...others.flatMap((outline) =>
						outline.edges.map(([a, b]) => ({ a, b, reach: 0 })),
					),
				],
				boxes: [...wallBoxes(), ...others.map((outline) => boxOf(outline.points))],
			},
			belowTargets()?.objects,
		)
	}

	/** What a cable tray snaps to: the walls' faces and the other trays' ends and lines (not those in `exclude`). */
	function trayTargets(exclude: Set<number> = new Set()): SnapTargets {
		const { points, faces: lines } = faces()
		const others = trays().filter((tray: EditTray) => !exclude.has(tray.id))
		return withTargets(
			{
				points: [...points, ...others.flatMap((tray: EditTray) => [tray.a, tray.b])],
				lines: [
					...lines.map(([a, b]) => ({ a, b, reach: 0 })),
					...others.map((tray: EditTray) => ({
						a: tray.a,
						b: tray.b,
						reach: tray.width / 2,
					})),
				],
				boxes: wallBoxes(),
			},
			belowTargets()?.objects,
		)
	}

	/** What a room divider snaps to: the walls' faces and the other dividers' ends and lines (not those in `exclude`). */
	function partitionTargets(exclude: Set<number> = new Set()): SnapTargets {
		const { points, faces: lines } = faces()
		const others = partitions().filter((partition: EditPartition) => !exclude.has(partition.id))
		return withTargets(
			{
				points: [
					...points,
					...others.flatMap((partition: EditPartition) => [partition.a, partition.b]),
				],
				lines: [
					...lines.map(([a, b]) => ({ a, b, reach: 0 })),
					...others.map((partition: EditPartition) => ({
						a: partition.a,
						b: partition.b,
						reach: partition.thickness / 2,
					})),
				],
				boxes: wallBoxes(),
			},
			belowTargets()?.objects,
		)
	}

	/** What a new object snaps to, while drawing it. */
	const allObjectTargets = createMemo(() => objectTargets())
	const allTrayTargets = createMemo(() => trayTargets())
	const allPartitionTargets = createMemo(() => partitionTargets())

	/** What a marker snaps to: the desks' and rooms' centers, and lines up with the other markers. */
	function markerTargets(exclude: number): SnapTargets {
		return {
			points: [
				...seats().map((seat: DeskSeat) => seat.at),
				...rooms().map((room: EditRoom) => polygonCenter(room.points)),
				...placements()
					.filter((p: FloorplanDrawingPlacementJson) => p.id !== exclude)
					.map((p: FloorplanDrawingPlacementJson): Point => [p.x, p.y]),
			],
			lines: [],
			boxes: [],
		}
	}

	/**
	 * A point at `raw` while snapping (Alt places it freely), drawn from a
	 * previous point `from` (Shift frees the angle): see `snapPoint`. Marks
	 * the point snapped to and shows the guides it lines up on.
	 */
	function snapTo(
		e: { altKey: boolean; shiftKey: boolean },
		raw: Point,
		from: Point | null,
		targets: SnapTargets,
	): Point {
		setSnapMark(null)
		setGuides([])
		if (!snapping(e)) {
			return raw
		}
		const { width, height } = sheet()
		const snapped = snapPoint(
			raw,
			e.shiftKey ? null : from,
			targets,
			snapRange(),
			SNAP_STEP,
			(p: Point) => clampPoint(p, width, height),
		)
		setSnapMark(snapped.mark)
		setGuides(snapped.guides)
		return snapped.value
	}

	/** A wall corner at `raw`: `snapTo` the walls other than those in `exclude`. */
	function snapCorner(
		e: { altKey: boolean; shiftKey: boolean },
		raw: Point,
		from: Point | null,
		exclude: Set<number> = new Set(),
	): Point {
		return snapTo(e, raw, from, wallTargets(exclude))
	}

	/**
	 * The move `delta` of a shape with `corners` and `edges`, snapped to
	 * `targets` while snapping: see `snapShift`. Marks the point snapped to
	 * and shows the guides it lines up on.
	 */
	function snapMove(
		e: { altKey: boolean },
		corners: Point[],
		edges: [Point, Point][],
		delta: Point,
		targets: SnapTargets,
	): Point {
		setSnapMark(null)
		setGuides([])
		if (!snapping(e)) {
			return delta
		}
		const snapped = snapShift(corners, edges, delta, targets, snapRange(), SNAP_STEP)
		setSnapMark(snapped.mark)
		setGuides(snapped.guides)
		return snapped.value
	}

	/** `delta` cut down so every point of `points` stays on the sheet. */
	function keepOnSheet(points: Point[], delta: Point): Point {
		const { width, height } = sheet()
		const xs = points.map((p: Point) => p[0])
		const ys = points.map((p: Point) => p[1])
		return [
			Math.min(width - Math.max(...xs), Math.max(-Math.min(...xs), delta[0])),
			Math.min(height - Math.max(...ys), Math.max(-Math.min(...ys), delta[1])),
		]
	}

	/** Nearest wall under `at` (within its thickness or the snap range), with the hit. */
	function wallAt(at: Point): { wall: EditWall; offset: number } | null {
		let best: { wall: EditWall; offset: number } | null = null
		let bestDistance = Number.POSITIVE_INFINITY
		for (const wall of walls()) {
			const hit = projectOnSegment(at, wall.a, wall.b)
			if (
				hit.distance <= Math.max(snapRange(), wall.thickness / 2) &&
				hit.distance < bestDistance
			) {
				best = { wall, offset: hit.offset }
				bestDistance = hit.distance
			}
		}
		return best
	}

	// --- drags --------------------------------------------------------------

	/**
	 * Starts a pointer drag: `move` gets the pointer on the sheet (cm) and the
	 * event until release. The first move records one undo step.
	 */
	function startEdit(
		e: PointerEvent,
		move: (at: Point, ev: PointerEvent) => void,
		end?: () => void,
	): void {
		e.preventDefault()
		e.stopPropagation()
		let recorded = false
		const onMove = (ev: PointerEvent): void => {
			if (!recorded) {
				recorded = true
				checkpoint()
				setDragging(true)
			}
			move(stagePoint(ev), ev)
		}
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
			setDragging(false)
			dragStart = null
			setSnapMark(null)
			setGuides([])
			end?.()
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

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

	/** Outline of all of `items`, which keeps them on the sheet and boxes them. */
	function itemsOutline(items: Selected[]): Point[] {
		return items.flatMap((item: Selected) => selectionOutline(item))
	}

	/**
	 * A press on an item in the select tool: Shift adds it to the selection
	 * or takes it out, a press on one of several selected items drags them
	 * all (a click selects it alone). False when the item's own press goes on (select it, drag it).
	 */
	function pressSelection(e: PointerEvent, item: Selected): boolean {
		const key = keyOf(item)
		if (e.shiftKey) {
			e.preventDefault()
			e.stopPropagation()
			setSelection((all: Selected[]) =>
				selectedKeys().has(key)
					? all.filter((x: Selected) => keyOf(x) !== key)
					: [...all, item],
			)
			return true
		}
		if (multiple() && selectedKeys().has(key)) {
			dragItems(e, item)
			return true
		}
		return false
	}

	/**
	 * What several items moved together snap to: like `objectTargets`, the
	 * walls' faces and the other objects, without the moved ones.
	 */
	function itemsTargets(keys: Set<string>): SnapTargets {
		const { points, faces: lines } = wallFaceTargets(
			walls().filter((wall: EditWall) => !keys.has(`wall:${wall.id}`)),
		)
		const others = outlines().filter((outline) => !keys.has(outline.key))
		return withTargets(
			{
				points: [...points, ...others.flatMap((outline) => outline.points)],
				lines: [
					...lines.map(([a, b]) => ({ a, b, reach: 0 })),
					...others.flatMap((outline) =>
						outline.edges.map(([a, b]) => ({ a, b, reach: 0 })),
					),
				],
				boxes: others.map((outline) => boxOf(outline.points)),
			},
			belowTargets()?.objects,
		)
	}

	/**
	 * Drags the selected items together by `pressed`, snapped like one object
	 * and kept on the sheet; a click without a drag selects `pressed` alone.
	 */
	function dragItems(e: PointerEvent, pressed: Selected): void {
		const items = selection()
		const start = snapshot()
		const outline = itemsOutline(items)
		const edges = items.flatMap((item: Selected) => ringEdges(selectionOutline(item)))
		const targets = itemsTargets(selectedKeys())
		const from = stagePoint(e)
		let moved = false
		startEdit(
			e,
			(at: Point, ev: PointerEvent) => {
				moved = true
				const [dx, dy] = keepOnSheet(
					outline,
					snapMove(ev, outline, edges, [at[0] - from[0], at[1] - from[1]], targets),
				)
				setItems(
					transformed(start, items, (p: Point) => [p[0] + dx, p[1] + dy], 0, true),
					start.walls,
				)
			},
			() => {
				if (!moved) {
					setSelected(pressed)
				}
			},
		)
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

	/**
	 * A press on the empty sheet in the select tool: a drag draws a selection
	 * box that selects the desks and markers lying wholly inside (with Ctrl,
	 * everything; with Shift, adds them), a click
	 * selects the room under it (with Shift, adds or removes it), else drops
	 * the selection (with Shift, keeps it).
	 */
	function startMarquee(e: PointerEvent): void {
		e.preventDefault()
		// Keeps the viewport from panning: the middle button and W A S D still pan.
		e.stopPropagation()
		const base = e.shiftKey ? selection() : []
		const a = stagePoint(e)
		const [x0, y0] = [e.clientX, e.clientY]
		let moved = false
		const onMove = (ev: PointerEvent): void => {
			if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) <= DRAG_PX) {
				return
			}
			moved = true
			const b = stagePoint(ev)
			setMarquee({ a, b })
			const keys = new Set(base.map(keyOf))
			setSelection([
				...base,
				...itemsIn(a, b, ev.ctrlKey || ev.metaKey).filter(
					(item: Selected) => !keys.has(keyOf(item)),
				),
			])
		}
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
			setMarquee(null)
			if (moved) {
				return
			}
			const room = layerVisible('rooms') ? roomAt(a, rooms()) : undefined
			if (!room) {
				setSelection(base)
				return
			}
			const item: Selected = { kind: 'room', id: room.id }
			const key = keyOf(item)
			if (!e.shiftKey) {
				setSelection([item])
			} else if (base.some((x: Selected) => keyOf(x) === key)) {
				setSelection(base.filter((x: Selected) => keyOf(x) !== key))
			} else {
				setSelection([...base, item])
			}
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	/** Wall ends lying at `point`, as (wall, end) pairs. */
	function jointAt(point: Point): { id: number; end: 'a' | 'b' }[] {
		return runEndsAt(walls(), point)
	}

	/** Moves the given wall ends to `to`. */
	function moveEnds(ends: { id: number; end: 'a' | 'b' }[], to: Point): void {
		setWalls((all: EditWall[]) => movedRunEnds(all, ends, to))
	}

	function dragEnd(e: PointerEvent, wall: EditWall, end: 'a' | 'b'): void {
		const ends = jointAt(wall[end])
		const exclude = new Set(ends.map((entry) => entry.id))
		const other = end === 'a' ? wall.b : wall.a
		startEdit(e, (at: Point, ev: PointerEvent) => {
			moveEnds(ends, snapCorner(ev, at, other, exclude))
		})
	}

	function pressWall(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const wall = walls().find((w: EditWall) => w.id === id)
		if (!wall || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'wall', id })) {
			return
		}
		setSelected({ kind: 'wall', id })
		const startA = wall.a
		const startB = wall.b
		const endsA = jointAt(startA)
		const endsB = jointAt(startB)
		// The walls joined to it follow, so they are no targets.
		const targets = wallTargets(new Set([...endsA, ...endsB].map((entry) => entry.id)))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const [dx, dy] = keepOnSheet(
				[startA, startB],
				snapMove(
					ev,
					[startA, startB],
					[[startA, startB]],
					[at[0] - from[0], at[1] - from[1]],
					targets,
				),
			)
			moveEnds(endsA, [startA[0] + dx, startA[1] + dy])
			moveEnds(endsB, [startB[0] + dx, startB[1] + dy])
		})
	}

	function pressOpening(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		if (tool() !== 'select' || pressSelection(e, { kind: 'opening', id })) {
			return
		}
		setSelected({ kind: 'opening', id })
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const opening = openings().find((o: EditOpening) => o.id === id)
			const wall = walls().find((w: EditWall) => w.id === opening?.wall_id)
			if (!opening || !wall) {
				return
			}
			const hit = projectOnSegment(at, wall.a, wall.b)
			const offset = snapping(ev) ? roundTo(hit.offset, SNAP_STEP) : hit.offset
			patchOpening(id, { offset: clampOffset(wall, opening.width, offset) })
		})
	}

	/**
	 * The point on the nearest wall under `raw` (not the wall `exclude`) an
	 * end of a sliding door between walls goes to. While snapping it takes a
	 * wall end, or the foot of the line square from `from` (the door's other
	 * end) to the wall, within the snap range, else 10 cm steps along the
	 * wall. `null` off the walls.
	 */
	function spanAnchorAt(
		e: { altKey: boolean },
		raw: Point,
		exclude: number | null,
		from: Point | null,
	): EditAnchor | null {
		setSnapMark(null)
		let best: { wall: EditWall; offset: number; distance: number } | null = null
		for (const wall of walls()) {
			const hit = projectOnSegment(raw, wall.a, wall.b)
			if (
				wall.id !== exclude &&
				hit.distance <= Math.max(snapRange(), wall.thickness / 2) &&
				(!best || hit.distance < best.distance)
			) {
				best = { wall, offset: hit.offset, distance: hit.distance }
			}
		}
		if (!best) {
			return null
		}
		const { wall } = best
		const length = wallLength(wall)
		let offset = best.offset
		if (snapping(e)) {
			const square = from ? projectOnSegment(from, wall.a, wall.b).offset : null
			const marks = [
				0,
				length,
				...(square !== null && square > 0 && square < length ? [square] : []),
			]
			const near = marks
				.map((at: number) => ({ at, by: Math.abs(at - offset) }))
				.filter((mark) => mark.by <= snapRange())
				.sort((x, y) => x.by - y.by)[0]
			if (near) {
				offset = near.at
				setSnapMark(wallAnchorPoint(wall, { offset }))
			} else {
				offset = Math.min(length, Math.max(0, roundTo(offset, SNAP_STEP)))
			}
		}
		return { wall_id: wall.id, offset }
	}

	/** A press on a sliding door between walls: selects it, a drag slides its ends along their walls. */
	function pressSpanDoor(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const door = spanDoors().find((x: EditSpanDoor) => x.id === id)
		if (!door || tool() !== 'select' || pressSelection(e, { kind: 'spanDoor', id })) {
			return
		}
		setSelected({ kind: 'spanDoor', id })
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			let delta: Point = [at[0] - from[0], at[1] - from[1]]
			if (snapping(ev)) {
				delta = [roundTo(delta[0], SNAP_STEP), roundTo(delta[1], SNAP_STEP)]
			}
			const next = slidSpanDoor(walls(), door, delta)
			patchSpanDoor(id, { a: next.a, b: next.b })
		})
	}

	/** Drags one end of a sliding door between walls onto any wall but the other end's. */
	function dragSpanEnd(e: PointerEvent, door: EditSpanDoor, end: 'a' | 'b'): void {
		const other = end === 'a' ? door.b : door.a
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const current = spanDoors().find((x: EditSpanDoor) => x.id === door.id)
			const ends = current ? spanEnds(walls(), current) : null
			const fixed = ends ? ends[end === 'a' ? 1 : 0] : null
			const anchor = spanAnchorAt(ev, at, other.wall_id, fixed)
			if (!current || !anchor) {
				return
			}
			const next = { ...current, [end]: anchor }
			const moved = spanEnds(walls(), next)
			if (moved && spanFits(moved)) {
				patchSpanDoor(door.id, { [end]: anchor })
			}
		})
	}

	/**
	 * Where a pillar `shape` put at `raw` goes: while snapping, it snaps to
	 * the walls and objects like a moved one (`targets`, without the pillar
	 * itself); it stays on the sheet.
	 */
	function pillarCenter(
		e: { altKey: boolean },
		shape: NewPillar,
		raw: Point,
		targets: SnapTargets,
	): Point {
		const pillar = { ...shape, center: raw }
		const delta = keepOnSheet(
			pillarOutline(pillar),
			snapMove(e, pillarCorners(pillar), pillarEdges(pillar), [0, 0], targets),
		)
		return [raw[0] + delta[0], raw[1] + delta[1]]
	}

	function pressPillar(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const pillar = pillars().find((x: EditPillar) => x.id === id)
		if (!pillar || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'pillar', id })) {
			return
		}
		setSelected({ kind: 'pillar', id })
		const from = stagePoint(e)
		const { center } = pillar
		const targets = objectTargets(new Set([key]))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			patchPillar(id, {
				center: pillarCenter(
					ev,
					pillar,
					[center[0] + at[0] - from[0], center[1] + at[1] - from[1]],
					targets,
				),
			})
		})
	}

	function pressPartition(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const partition = partitions().find((x: EditPartition) => x.id === id)
		if (!partition || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'partition', id })) {
			return
		}
		setSelected({ kind: 'partition', id })
		const { a, b } = partition
		const endsA = runEndsAt(partitions(), a)
		const endsB = runEndsAt(partitions(), b)
		const targets = partitionTargets(new Set([...endsA, ...endsB].map((entry) => entry.id)))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const delta = keepOnSheet(
				[a, b],
				snapMove(ev, [a, b], [[a, b]], [at[0] - from[0], at[1] - from[1]], targets),
			)
			setPartitions((all: EditPartition[]) =>
				movedRunEnds(movedRunEnds(all, endsA, [a[0] + delta[0], a[1] + delta[1]]), endsB, [
					b[0] + delta[0],
					b[1] + delta[1],
				]),
			)
		})
	}

	function dragPartitionEnd(e: PointerEvent, partition: EditPartition, end: 'a' | 'b'): void {
		const ends = runEndsAt(partitions(), partition[end])
		const targets = partitionTargets(new Set(ends.map((entry) => entry.id)))
		const other = end === 'a' ? partition.b : partition.a
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const to = snapTo(ev, at, other, targets)
			if (distance(to, other) >= MIN_WALL) {
				setPartitions((all: EditPartition[]) => movedRunEnds(all, ends, to))
			}
		})
	}

	function pressStair(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const stair = stairs().find((s: EditStair) => s.id === id)
		if (!stair || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'stair', id })) {
			return
		}
		setSelected({ kind: 'stair', id })
		const outline = stairShape(stair).outline
		const targets = objectTargets(new Set([key]))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const [dx, dy] = keepOnSheet(
				stairPath(stair),
				snapMove(
					ev,
					outline,
					ringEdges(outline),
					[at[0] - from[0], at[1] - from[1]],
					targets,
				),
			)
			patchStair(
				id,
				movedStair(stair, (p: Point): Point => [p[0] + dx, p[1] + dy]),
			)
		})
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

	/**
	 * Drags point `index` of the stairs' line: the foot or head slide along
	 * their flight, a landing along the flight it sits on (Alt: any way).
	 */
	function dragStairPoint(e: PointerEvent, stair: EditStair, index: number): void {
		const path = stairPath(stair)
		const before = path[index - 1]
		const after = path[index + 1]
		const targets = objectTargets(new Set([`stair:${stair.id}`]))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const to = snapTo(ev, at, before ?? after ?? null, targets)
			if (snapping(ev)) {
				const shape =
					index === 0
						? movedStairEnd(stair, 'foot', to)
						: index === path.length - 1
							? movedStairEnd(stair, 'head', to)
							: movedLanding(stair, index, to)
				if (stairOnSheet(shape)) {
					reshapeStair(stair.id, shape)
				}
				return
			}
			if (
				(!before || distance(to, before) >= MIN_WALL) &&
				(!after || distance(to, after) >= MIN_WALL)
			) {
				reshapeStair(
					stair.id,
					pathStair(path.map((p: Point, i: number) => (i === index ? to : p))),
				)
			}
		})
	}

	/** Drags the left or right side of the stairs to change their width. */
	function dragStairSide(e: PointerEvent, stair: EditStair, side: 'left' | 'right'): void {
		const targets = objectTargets(new Set([`stair:${stair.id}`]))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const shape = widenedStair(stair, side, snapTo(ev, at, null, targets))
			if (stairOnSheet(shape)) {
				reshapeStair(stair.id, shape)
			}
		})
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

	function pressTray(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const tray = trays().find((x: EditTray) => x.id === id)
		if (!tray || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'tray', id })) {
			return
		}
		setSelected({ kind: 'tray', id })
		const { a, b } = tray
		const endsA = runEndsAt(trays(), a)
		const endsB = runEndsAt(trays(), b)
		const targets = trayTargets(new Set([...endsA, ...endsB].map((entry) => entry.id)))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const delta = keepOnSheet(
				[a, b],
				snapMove(ev, [a, b], [[a, b]], [at[0] - from[0], at[1] - from[1]], targets),
			)
			setTrays((all: EditTray[]) =>
				movedRunEnds(movedRunEnds(all, endsA, [a[0] + delta[0], a[1] + delta[1]]), endsB, [
					b[0] + delta[0],
					b[1] + delta[1],
				]),
			)
		})
	}

	function dragTrayEnd(e: PointerEvent, tray: EditTray, end: 'a' | 'b'): void {
		const ends = runEndsAt(trays(), tray[end])
		const targets = trayTargets(new Set(ends.map((entry) => entry.id)))
		const other = end === 'a' ? tray.b : tray.a
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const to = snapTo(ev, at, other, targets)
			if (distance(to, other) >= MIN_WALL) {
				setTrays((all: EditTray[]) => movedRunEnds(all, ends, to))
			}
		})
	}

	function pressDesk(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const desk = desks().find((x: EditDesk) => x.id === id)
		if (!desk || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'desk', id })) {
			return
		}
		setSelected({ kind: 'desk', id })
		const { a, b } = desk
		const corners = deskOutline(desk)
		const targets = objectTargets(new Set([key]))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const delta = keepOnSheet(
				[a, b],
				snapMove(
					ev,
					corners,
					ringEdges(corners),
					[at[0] - from[0], at[1] - from[1]],
					targets,
				),
			)
			patchDesk(id, {
				a: [a[0] + delta[0], a[1] + delta[1]],
				b: [b[0] + delta[0], b[1] + delta[1]],
			})
		})
	}

	/**
	 * Drags corner `index` of a desk's outline (`deskOutline`): the opposite
	 * corner stays, the desk keeps its direction and front side, and length
	 * and depth follow the pointer (10 cm steps while snapping).
	 */
	function dragDeskCorner(e: PointerEvent, desk: EditDesk, index: number): void {
		const outline = deskOutline(desk)
		const u = direction(desk.a, desk.b)
		const n = direction(desk.a, outline[3] as Point)
		const length = distance(desk.a, desk.b)
		// Corners in the desk's own frame: x along the back edge, y toward the front.
		const frame: Point[] = [
			[0, 0],
			[length, 0],
			[length, desk.depth],
			[0, desk.depth],
		]
		const [fx, fy] = frame[(index + 2) % 4] as Point
		const [cx, cy] = frame[index] as Point
		const size = (raw: number, min: number, max: number, ev: PointerEvent): number =>
			Math.min(max, Math.max(min, snapping(ev) ? roundTo(raw, SNAP_STEP) : Math.round(raw)))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const dx = (at[0] - desk.a[0]) * u[0] + (at[1] - desk.a[1]) * u[1] - fx
			const dy = (at[0] - desk.a[0]) * n[0] + (at[1] - desk.a[1]) * n[1] - fy
			// The dragged corner stays on its side of the fixed one.
			const x =
				fx +
				Math.sign(cx - fx) *
					size(Math.sign(cx - fx) * dx, MIN_DESK_DEPTH, MAX_DESK_LENGTH, ev)
			const y =
				fy +
				Math.sign(cy - fy) *
					size(Math.sign(cy - fy) * dy, MIN_DESK_DEPTH, MAX_DESK_DEPTH, ev)
			const x0 = Math.min(x, fx)
			const y0 = Math.min(y, fy)
			const a = along(along(desk.a, u, x0), n, y0)
			patchDesk(desk.id, {
				a: roundPoint(a),
				b: roundPoint(along(a, u, Math.abs(x - fx))),
				depth: Math.abs(y - fy),
			})
		})
	}

	/**
	 * Where a desk group `shape` put at `raw` goes: while snapping, it snaps
	 * to the other objects like a moved one (`targets`, without the group
	 * itself); it stays on the sheet.
	 */
	function groupCenter(
		e: { altKey: boolean },
		shape: NewDeskGroup,
		raw: Point,
		targets: SnapTargets,
	): Point {
		const group = { ...shape, center: raw }
		const corners = deskGroupCorners(group)
		const delta = keepOnSheet(
			corners,
			snapMove(e, corners, deskGroupEdges(group), [0, 0], targets),
		)
		return [raw[0] + delta[0], raw[1] + delta[1]]
	}

	function pressDeskGroup(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const group = deskGroups().find((x: EditDeskGroup) => x.id === id)
		if (!group || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'deskGroup', id })) {
			return
		}
		const from = stagePoint(e)
		const current = selected()
		if (current?.kind === 'deskGroup' && current.id === id) {
			setGroupDeskPick({ key, index: nearestGroupDesk(group, from) })
		} else {
			setSelected({ kind: 'deskGroup', id })
			setGroupDeskPick(null)
		}
		const { center } = group
		const targets = objectTargets(new Set([key]))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			patchDeskGroup(id, {
				center: groupCenter(
					ev,
					group,
					[center[0] + at[0] - from[0], center[1] + at[1] - from[1]],
					targets,
				),
			})
		})
	}

	/**
	 * Drags front corner `corner` (0–5, two per desk) of a desk group: the
	 * group scales around its center; with Shift only its depth changes.
	 */
	function dragGroupCorner(e: PointerEvent, group: EditDeskGroup, corner: number): void {
		const at0 = groupFrontCorners(group)[corner] as Point
		const w = direction(group.center, at0)
		const reach = distance(group.center, at0)
		const facing = direction(group.center, deskGroupFront(group, Math.floor(corner / 2)))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const rel: Point = [at[0] - group.center[0], at[1] - group.center[1]]
			const next = ev.shiftKey
				? resized(group, {
						depth: clampTo(
							Math.round(rel[0] * facing[0] + rel[1] * facing[1]),
							depthRange(group.arm),
						),
					})
				: scaledGroup(group, (rel[0] * w[0] + rel[1] * w[1]) / reach)
			patchDeskGroup(group.id, {
				...next,
				center: groupCenter({ altKey: true }, next, next.center, allObjectTargets()),
			})
		})
	}

	function pressRoom(e: PointerEvent, key: string): void {
		const id = Number(key.split(':')[1])
		const room = rooms().find((x: EditRoom) => x.id === id)
		if (!room || tool() !== 'select') {
			return
		}
		if (pressSelection(e, { kind: 'room', id })) {
			return
		}
		setSelected({ kind: 'room', id })
		const start = room.points
		const targets = objectTargets(new Set([key]))
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const delta = keepOnSheet(
				start,
				snapMove(ev, start, ringEdges(start), [at[0] - from[0], at[1] - from[1]], targets),
			)
			patchRoom(id, {
				points: start.map((p: Point): Point => [p[0] + delta[0], p[1] + delta[1]]),
			})
		})
	}

	function dragRoomCorner(e: PointerEvent, room: EditRoom, index: number): void {
		const targets = objectTargets(new Set([`room:${room.id}`]))
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const to = snapTo(ev, at, null, targets)
			patchRoom(room.id, {
				points: room.points.map((p: Point, i: number) => (i === index ? to : p)),
			})
		})
	}

	/** Drops corner `index` of a room that keeps at least three. */
	function removeRoomCorner(room: EditRoom, index: number): void {
		if (room.points.length <= 3) {
			return
		}
		checkpoint()
		patchRoom(room.id, { points: room.points.filter((_, i: number) => i !== index) })
	}

	function dragMarker(e: PointerEvent, placement: FloorplanDrawingPlacementJson): void {
		if (tool() !== 'select' || pressSelection(e, { kind: 'marker', id: placement.id })) {
			return
		}
		setSelected({ kind: 'marker', id: placement.id })
		const from = stagePoint(e)
		const start: Point = [placement.x, placement.y]
		const elevation = placement.elevation
		const targets = markerTargets(placement.id)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			const raw: Point = [start[0] + at[0] - from[0], start[1] + at[1] - from[1]]
			const mounted = snapMount(ev, raw, placement)
			if (mounted) {
				patchPlacement(placement.id, {
					x: mounted.at[0],
					y: mounted.at[1],
					elevation: mounted.elevation ?? elevation,
				})
				return
			}
			const [dx, dy] = keepOnSheet(
				[start],
				snapMove(ev, [start], [], [at[0] - from[0], at[1] - from[1]], targets),
			)
			patchPlacement(placement.id, { x: start[0] + dx, y: start[1] + dy, elevation })
		})
	}

	/**
	 * A device or outlet marker at `raw` while snapping: on the center line of
	 * the nearest cable tray within the snap range, at the tray's height, or
	 * (an outlet) on the nearest wall face, which `mountedFace` then
	 * highlights; whichever lies closer. `null` when none is close, and for racks.
	 */
	function snapMount(
		e: { altKey: boolean },
		raw: Point,
		marker: Pick<FloorplanDrawingPlacementJson, 'port' | 'device_id'>,
	): { at: Point; elevation: number | null } | null {
		const outlet = marker.port !== null
		if (!snapping(e) || (!outlet && marker.device_id === null)) {
			return null
		}
		const reach = snapRange()
		let best: { at: Point; elevation: number | null; off: number } | null = null
		for (const tray of trays()) {
			const { point, distance: d } = projectOnSegment(raw, tray.a, tray.b)
			const off = Math.max(0, d - tray.width / 2)
			if (off <= reach && (!best || off < best.off)) {
				best = { at: point, elevation: tray.elevation, off }
			}
		}
		const wall = outlet ? wallMountAt(raw, walls(), reach) : null
		if (wall) {
			const off = distance(raw, wall.at)
			if (!best || off < best.off) {
				best = { at: wall.at, elevation: null, off }
			}
		}
		if (!best) {
			return null
		}
		const { width, height } = sheet()
		setGuides([])
		setSnapMark(best.elevation === null ? null : best.at)
		return { at: clampPoint(best.at, width, height), elevation: best.elevation }
	}

	function dragReference(e: PointerEvent): void {
		const start = reference()
		if (!start) {
			return
		}
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			let x = start.x + at[0] - from[0]
			let y = start.y + at[1] - from[1]
			if (snapping(ev)) {
				x = snapAxis(x)
				y = snapAxis(y)
			}
			setReference({ ...start, x, y })
		})
	}

	/** Drags the underlay into place: this floor's offset moves the other way. */
	function dragUnderlay(e: PointerEvent): void {
		const start = sheetOffset()
		const from = stagePoint(e)
		startEdit(e, (at: Point, ev: PointerEvent) => {
			let x = start.x - (at[0] - from[0])
			let y = start.y - (at[1] - from[1])
			if (snapping(ev)) {
				x = snapAxis(x)
				y = snapAxis(y)
			}
			setSheetOffset({ x, y })
		})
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

	/** Straight stairs dragged from `start` to the pointer, snapped flush against what they meet. */
	function dragStair(e: PointerEvent, start: Point): DraggedStair | null {
		const targets = allObjectTargets()
		const end = snapTo(e, stagePoint(e), start, targets)
		if (distance(start, end) < MIN_WALL) {
			return null
		}
		const stair = newStair([start, end])
		const outline = stairShape(stair).outline
		const [dx, dy] = keepOnSheet(
			outline,
			snapMove(e, outline, ringEdges(outline), [0, 0], targets),
		)
		return {
			a: [start[0] + dx, start[1] + dy],
			b: [end[0] + dx, end[1] + dy],
			turns: [],
			width: stair.width,
		}
	}

	/**
	 * Stairs tool: a drag puts straight stairs down (`dragStair`); a click
	 * starts the click-by-click mode, which also draws turns and landings.
	 */
	function pressStairsTool(e: PointerEvent, raw: Point): void {
		const start = snapTo(e, raw, null, allObjectTargets())
		const [x0, y0] = [e.clientX, e.clientY]
		let moved = false
		setStairPress({ start, plan: null })
		const onMove = (ev: PointerEvent): void => {
			if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) <= DRAG_PX) {
				return
			}
			moved = true
			if (stairPress()) {
				setStairPress({ start, plan: dragStair(ev, start) })
			}
		}
		const onUp = (ev: PointerEvent): void => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
			const pressed = stairPress()
			setStairPress(null)
			if (ev.type === 'pointerup' && pressed) {
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > DRAG_PX) {
					const plan = dragStair(ev, start)
					if (plan) {
						addStair(newStair([plan.a, plan.b], plan.width))
					}
				} else {
					placePoint(start)
				}
			}
			setSnapMark(null)
			setGuides([])
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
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

	/** Free outlets of a panel in port order. */
	function freeOutlets(panelId: number): FloorplanCandidateJson[] {
		return (candidates() ?? []).filter(
			(item: FloorplanCandidateJson) =>
				item.port?.device_id === panelId && !placed().has(candidateKey(item)),
		)
	}

	function placeNext(e: PointerEvent): void {
		e.preventDefault()
		e.stopPropagation()
		const panelId = sequence()
		const [next, ...rest] = panelId === null ? [] : freeOutlets(panelId)
		if (next) {
			addPlacement(next, stagePoint(e), e)
		}
		if (rest.length === 0) {
			setSequence(null)
		}
	}

	/** Door or window being dragged from the catalog, if any. */
	const draggedOpening = (): OpeningKind | null => {
		const kind = dragged()?.match(/^opening:(.+)$/)?.[1]
		return isOpeningKind(kind) ? kind : null
	}

	function onDrop(e: DragEvent): void {
		e.preventDefault()
		const key = dragged() ?? e.dataTransfer?.getData('text/plain')
		setDragged(null)
		setHover(null)
		const kind = key?.match(/^opening:(.+)$/)?.[1]
		if (isOpeningKind(kind)) {
			addOpening(kind, stagePoint(e))
			return
		}
		const candidate = candidates()?.find(
			(item: FloorplanCandidateJson) => candidateKey(item) === key,
		)
		if (candidate) {
			addPlacement(candidate, stagePoint(e), e)
		}
	}

	// --- sheet and reference image --------------------------------------------

	/** The smallest sheet side that still holds the drawing, cm. */
	function minSheet(): Point {
		const [x, y] = contentExtent(
			[
				...[...walls(), ...partitions(), ...trays(), ...desks()].flatMap((line) => [
					line.a,
					line.b,
				]),
				...stairs().flatMap((stair: EditStair) => stairPath(stair)),
				...pillars().flatMap((pillar: EditPillar) => pillarOutline(pillar)),
				...desks().flatMap((desk: EditDesk) => deskOutline(desk)),
				...deskGroups().flatMap((group: EditDeskGroup) => deskGroupCorners(group)),
				...rooms().flatMap((room: EditRoom) => room.points),
			],
			placements(),
		)
		return [Math.max(100, Math.ceil(x)), Math.max(100, Math.ceil(y))]
	}

	function setSheetSide(side: 'width' | 'height', meters: number): void {
		const min = minSheet()[side === 'width' ? 0 : 1]
		const value = Math.min(MAX_DRAWING_CM, Math.max(min, Math.round(meters * 100)))
		if (value !== sheet()[side]) {
			checkpoint()
			setSheet({ ...sheet(), [side]: value })
		}
	}

	function imageHeight(ref: StageReference): number {
		return (ref.width * ref.attachment.height_px) / ref.attachment.width_px
	}

	/** Uses `image` as the reference, spread over the sheet's width the first time. */
	function chooseReference(image: AttachmentJson | null): void {
		checkpoint()
		if (!image) {
			setReference(null)
			setTool('select')
			return
		}
		if (!referenceVisible()) {
			toggleReferenceVisible()
		}
		const current = reference()
		const next: StageReference = current
			? { ...current, attachment_id: image.id, attachment: image }
			: { attachment_id: image.id, attachment: image, x: 0, y: 0, width: sheet().width }
		setReference(next)
		const needed = Math.ceil(next.y + imageHeight(next))
		if (!current && needed > sheet().height) {
			setSheet({ ...sheet(), height: Math.min(MAX_DRAWING_CM, needed) })
		}
	}

	async function uploadReference(file: File): Promise<void> {
		const res = await upload_attachment(owner, file)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		await refetchImages()
		chooseReference(res.value)
	}

	/** Grows the sheet to hold the reference image (from the sheet's top left). */
	function fitSheetToImage(): void {
		const ref = reference()
		if (!ref) {
			return
		}
		const [minX, minY] = minSheet()
		const width = Math.max(minX, Math.ceil(ref.x + ref.width))
		const height = Math.max(minY, Math.ceil(ref.y + imageHeight(ref)))
		checkpoint()
		setSheet({
			width: Math.min(MAX_DRAWING_CM, width),
			height: Math.min(MAX_DRAWING_CM, height),
		})
	}

	/**
	 * Scales the reference image so the two picked points lie `centimeters`
	 * apart, around the first point. Only the image changes: the sheet, walls,
	 * doors, windows and markers stay. Where the image sticks out of the sheet
	 * it is clipped; "Fit sheet to image" grows the sheet when wanted.
	 */
	function saveCalibration(centimeters: number): void {
		const points = calibration()
		const ref = reference()
		setAskDistance(false)
		setCalibration(null)
		setTool('select')
		if (!points?.b || !ref) {
			return
		}
		const measured = distance(points.a, points.b)
		if (measured <= 0) {
			return
		}
		const factor = centimeters / measured
		const [ax, ay] = points.a
		checkpoint()
		setReference({
			...ref,
			x: ax - (ax - ref.x) * factor,
			y: ay - (ay - ref.y) * factor,
			width: ref.width * factor,
		})
	}

	// --- tools ----------------------------------------------------------------

	function setTool(next: Tool): void {
		setToolSignal(next)
		setChain(null)
		setLineStart(null)
		setSpanStart(null)
		setSpanHover(null)
		setStairDraft(null)
		setRoomDraft(null)
		setFillAt(null)
		setTyped('')
		setQuickGhost(null)
		setHover(null)
		setSnapMark(null)
		setGuides([])
		setCalibration(null)
		setSequence(null)
		// Moving the view keeps the selection.
		if (next !== 'select' && next !== 'move') {
			setSelected(null)
		}
	}

	/** Where the line being drawn starts: the chain's last corner, the stairs' last point or the room's last corner. */
	const drawFrom = (): Point | null => {
		const current = tool()
		if (current === 'wall' || current === 'tray' || current === 'partition') {
			return chain()?.last ?? null
		}
		if (current === 'stairs') {
			return stairDraft()?.at(-1) ?? null
		}
		if (current === 'room') {
			return roomDraft()?.at(-1) ?? null
		}
		return null
	}

	/** The typed length in cm, `null` while none (or none valid) is typed. */
	const typedLength = (): number | null => {
		const value = Number(typed().replace(',', '.'))
		return typed() !== '' && Number.isFinite(value) && value >= MIN_WALL ? value : null
	}

	/** End of the line being drawn: the typed length from its start toward the pointer, else the pointer. */
	const drawEnd = (): Point | null => {
		const from = drawFrom()
		const length = typedLength()
		const at = hover()
		if (!from || length === null) {
			return at
		}
		const u: Point = at && distance(from, at) > 0 ? direction(from, at) : [1, 0]
		const { width, height } = sheet()
		return clampPoint(along(from, u, length), width, height)
	}

	/** Puts down the next corner `at` (already snapped) of the wall, divider, tray, stairs or room being drawn. */
	function placePoint(at: Point): void {
		setTyped('')
		switch (tool()) {
			case 'wall':
			case 'partition':
			case 'tray': {
				const current = chain()
				if (!current) {
					setChain({ first: at, last: at })
					return
				}
				if (distance(current.last, at) < MIN_WALL) {
					return
				}
				if (tool() === 'wall') {
					addWall(current.last, at)
				} else if (tool() === 'partition') {
					addPartition(current.last, at)
				} else {
					addTray(current.last, at)
				}
				setChain(samePoint(at, current.first) ? null : { first: current.first, last: at })
				return
			}
			case 'stairs': {
				const points = stairDraft() ?? []
				const last = points[points.length - 1]
				// A click on the last point (the second click of a double click) ends the stairs there.
				if (last && samePoint(last, at)) {
					finishStair()
					return
				}
				if (last && distance(last, at) < MIN_WALL) {
					return
				}
				setStairDraft([...points, at])
				// The foot, the most turns and the head: nothing more to add.
				if (points.length + 1 >= MAX_STAIR_TURNS + 2) {
					finishStair()
				}
				return
			}
			case 'room': {
				const points = roomDraft() ?? []
				// The second click of a double click lands on the corner just added.
				if (points.length > 0 && samePoint(points[points.length - 1] as Point, at)) {
					return
				}
				if (points.length >= 3 && samePoint(points[0] as Point, at)) {
					finishRoom()
					return
				}
				if (points.length < MAX_ROOM_POINTS) {
					setRoomDraft([...points, at])
				}
				return
			}
		}
	}

	/**
	 * A desk `deskLength` long put down with one click at `at`: while
	 * snapping, with its back against the nearest wall face within its depth
	 * (on the face's open side), else level with its back edge below `at`;
	 * then snapped like a moved desk.
	 */
	function quickDesk(e: { altKey: boolean }, at: Point): { a: Point; b: Point } {
		const length = deskLength()
		const depth = deskDepth()
		let a: Point = [at[0] - length / 2, at[1] + depth / 2]
		let b: Point = [at[0] + length / 2, at[1] + depth / 2]
		if (snapping(e)) {
			let best: {
				face: [Point, Point]
				wall: EditWall
				point: Point
				distance: number
			} | null = null
			faces().faces.forEach((face: [Point, Point], index: number) => {
				const hit = projectOnSegment(at, face[0], face[1])
				// `wallFaceTargets` lists two faces per wall, in wall order.
				const wall = walls()[Math.floor(index / 2)]
				if (wall && hit.distance <= depth && (!best || hit.distance < best.distance)) {
					best = { face, wall, point: hit.point, distance: hit.distance }
				}
			})
			const found = best as { face: [Point, Point]; wall: EditWall; point: Point } | null
			if (found) {
				const u = direction(found.face[0], found.face[1])
				const center = projectOnSegment(found.point, found.wall.a, found.wall.b).point
				// The desk lies left of its back edge: run that edge so left points away from the wall.
				const away =
					(found.point[0] - center[0]) * u[1] - (found.point[1] - center[1]) * u[0] >= 0
				const v: Point = away ? u : [-u[0], -u[1]]
				a = along(found.point, v, -length / 2)
				b = along(found.point, v, length / 2)
			}
		}
		const corners = deskOutline({ a, b, depth })
		const [dx, dy] = keepOnSheet(
			corners,
			snapMove(e, corners, ringEdges(corners), [0, 0], allObjectTargets()),
		)
		return { a: [a[0] + dx, a[1] + dy], b: [b[0] + dx, b[1] + dy] }
	}

	/**
	 * Desk tool: a click puts a desk down (`quickDesk`); a drag draws its
	 * back edge from the press to the release.
	 */
	function pressDeskTool(e: PointerEvent, raw: Point): void {
		const start = snapTo(e, raw, null, allObjectTargets())
		const [x0, y0] = [e.clientX, e.clientY]
		setQuickGhost(null)
		setLineStart(start)
		const onUp = (ev: PointerEvent): void => {
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
			setLineStart(null)
			if (ev.type === 'pointerup') {
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > DRAG_PX) {
					const end = snapTo(ev, stagePoint(ev), start, allObjectTargets())
					if (distance(start, end) >= MIN_WALL) {
						addDesk(start, end)
					}
				} else {
					const desk = quickDesk(ev, raw)
					addDesk(desk.a, desk.b)
				}
			}
			setSnapMark(null)
			setGuides([])
		}
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	/**
	 * Sliding door tool: a click puts one into the wall under it; a drag from
	 * one wall to another spans one between them.
	 */
	function pressSlidingDoorTool(e: PointerEvent, raw: Point): void {
		const start = spanAnchorAt(e, raw, null, null)
		if (!start) {
			return
		}
		const [x0, y0] = [e.clientX, e.clientY]
		setSpanStart(start)
		setSpanHover(null)
		const onUp = (ev: PointerEvent): void => {
			window.removeEventListener('pointerup', onUp)
			window.removeEventListener('pointercancel', onUp)
			const end = spanHover()
			setSpanStart(null)
			setSpanHover(null)
			setSnapMark(null)
			if (ev.type !== 'pointerup') {
				return
			}
			if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= DRAG_PX) {
				addOpening('sliding_door', raw)
			} else if (end) {
				addSpanDoor(start, end)
			}
		}
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
	}

	/** Pointer down on the draw layer of the active tool. */
	function toolPress(e: PointerEvent): void {
		if (e.pointerType === 'mouse' && e.button !== 0) {
			return
		}
		e.preventDefault()
		e.stopPropagation()
		const raw = stagePoint(e)
		switch (tool()) {
			case 'wall':
				placePoint(snapCorner(e, raw, chain()?.last ?? null))
				return
			case 'door':
			case 'window':
				addOpening(tool() as OpeningKind, raw)
				return
			case 'sliding_door':
				pressSlidingDoorTool(e, raw)
				return
			case 'partition':
				placePoint(snapTo(e, raw, chain()?.last ?? null, allPartitionTargets()))
				return
			case 'pillar':
				addPillar(pillarCenter(e, newPillar(), raw, allObjectTargets()))
				return
			case 'stairs':
				if (stairDraft()) {
					placePoint(snapTo(e, raw, drawFrom(), allObjectTargets()))
				} else {
					pressStairsTool(e, raw)
				}
				return
			case 'desk':
				pressDeskTool(e, raw)
				return
			case 'deskGroup':
				addDeskGroup(groupCenter(e, newGroup(), raw, allObjectTargets()))
				return
			case 'tray':
				placePoint(snapTo(e, raw, chain()?.last ?? null, allTrayTargets()))
				return
			case 'room': {
				const points = roomDraft() ?? []
				const at = snapTo(e, raw, points[points.length - 1] ?? null, allObjectTargets())
				const fill = fillsRoom(e, points) ? fillRoom(raw) : null
				if (fill) {
					setFillAt(null)
					checkpoint()
					addRoom(fill)
				} else {
					placePoint(at)
				}
				return
			}
			case 'image':
				dragReference(e)
				return
			case 'align':
				dragUnderlay(e)
				return
			case 'calibrate': {
				const current = calibration()
				if (!current) {
					setCalibration({ a: raw, b: null })
				} else {
					const b = scaleEnd(e, current.a, raw)
					if (distance(current.a, b) > 0) {
						setCalibration({ a: current.a, b })
						setAskDistance(true)
					}
				}
				return
			}
		}
	}

	/**
	 * Second scale point: at a multiple of 15° from the first while snapping
	 * (Shift or Alt places it freely), so a scale along a wall in the image
	 * stays exactly horizontal or vertical.
	 */
	function scaleEnd(e: { altKey: boolean; shiftKey: boolean }, a: Point, raw: Point): Point {
		const { width, height } = sheet()
		return snapping(e) && !e.shiftKey
			? clampPoint(constrainAngle(a, raw, 0), width, height)
			: raw
	}

	function toolHover(e: PointerEvent): void {
		const raw = stagePoint(e)
		const first = calibration()?.a
		if (tool() === 'wall') {
			setHover(snapCorner(e, raw, chain()?.last ?? null))
		} else if (tool() === 'partition') {
			setHover(snapTo(e, raw, chain()?.last ?? null, allPartitionTargets()))
		} else if (tool() === 'sliding_door' && spanStart()) {
			const start = spanStart() as EditAnchor
			const startAt = spanEnds(walls(), { a: start, b: start })?.[0] ?? null
			setSpanHover(spanAnchorAt(e, raw, start.wall_id, startAt))
			setHover(raw)
		} else if (tool() === 'pillar') {
			setHover(pillarCenter(e, newPillar(), raw, allObjectTargets()))
		} else if (tool() === 'stairs') {
			setHover(snapTo(e, raw, drawFrom(), allObjectTargets()))
		} else if (tool() === 'desk') {
			const start = lineStart()
			setHover(start ? snapTo(e, raw, start, allObjectTargets()) : raw)
			setQuickGhost(start ? null : quickDesk(e, raw))
		} else if (tool() === 'deskGroup') {
			setHover(groupCenter(e, newGroup(), raw, allObjectTargets()))
		} else if (tool() === 'tray') {
			setHover(snapTo(e, raw, chain()?.last ?? null, allTrayTargets()))
		} else if (tool() === 'room') {
			const points = roomDraft() ?? []
			setHover(snapTo(e, raw, points[points.length - 1] ?? null, allObjectTargets()))
			setFillAt(fillsRoom(e, points) ? raw : null)
		} else if (tool() === 'calibrate' && first) {
			setHover(scaleEnd(e, first, raw))
		} else {
			setHover(raw)
		}
	}

	/** Preview of the door or window the tool would put under the pointer. */
	const ghostOpening = createMemo(() => {
		const kind = draggedOpening() ?? tool()
		const at = hover()
		if (!isOpeningKind(kind) || !at || spanStart()) {
			return null
		}
		const hit = wallAt(at)
		if (!hit || wallLength(hit.wall) < MIN_OPENING_WIDTH) {
			return null
		}
		const width = Math.min(DEFAULT_OPENING_WIDTH[kind], wallLength(hit.wall))
		return openingShape(hit.wall, {
			kind,
			offset: clampOffset(hit.wall, width, hit.offset),
			width,
			hinge: 'start',
			side: 'left',
		})
	})

	/** The sliding door between walls being drawn, from its first end to the wall under the pointer. */
	const draftSpan = createMemo((): { a: Point; b: Point; fits: boolean } | null => {
		const start = spanStart()
		const end = spanHover()
		if (tool() !== 'sliding_door' || !start || !end) {
			return null
		}
		const ends = spanEnds(walls(), { a: start, b: end })
		return ends ? { a: ends[0], b: ends[1], fits: spanFits(ends) } : null
	})

	/** Ends of the sliding door between walls being drawn: the first one, and the one under the pointer. */
	const spanMarks = createMemo((): Point[] => {
		if (tool() !== 'sliding_door') {
			return []
		}
		return [spanStart(), spanHover()].flatMap((anchor: EditAnchor | null) => {
			const at = anchor ? spanEnds(walls(), { a: anchor, b: anchor })?.[0] : null
			return at ? [at] : []
		})
	})

	// --- keys, leave guard ----------------------------------------------------

	const onKeyDown = (e: KeyboardEvent): void => {
		const mod = e.ctrlKey || e.metaKey
		if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
			e.preventDefault()
			// A field commits its value on blur: commit it before saving.
			if (typingIn(e.target) && e.target instanceof HTMLElement) {
				e.target.blur()
			}
			void onSave(false)
			return
		}
		if (typingIn(e.target) || props.shortcuts) {
			return
		}
		if (e.key === '?' && !mod && !e.altKey) {
			e.preventDefault()
			props.on_shortcuts(true)
			return
		}
		if (mod && e.key.toLowerCase() === 'z') {
			e.preventDefault()
			if (e.shiftKey) {
				redo()
			} else {
				undo()
			}
			return
		}
		if (mod && e.key.toLowerCase() === 'y') {
			e.preventDefault()
			redo()
			return
		}
		// V drops like Escape, which a fullscreen browser keeps for itself.
		const drop = e.key === 'Escape' || (!mod && !e.altKey && e.key.toLowerCase() === 'v')
		if (drawFrom() && !mod && !e.altKey) {
			// While drawing, digits type the next line's length.
			const decimal = (e.key === '.' || e.key === ',') && !/[.,]/.test(typed())
			if ((/^[0-9]$/.test(e.key) || decimal) && typed().length < MAX_TYPED) {
				e.preventDefault()
				setTyped(typed() + e.key)
				return
			}
			if (e.key === 'Backspace' && typed() !== '') {
				e.preventDefault()
				setTyped(typed().slice(0, -1))
				return
			}
			if (drop && typed() !== '') {
				e.preventDefault()
				setTyped('')
				return
			}
			const end = drawEnd()
			if (e.key === 'Enter' && typedLength() !== null && end) {
				e.preventDefault()
				placePoint(end)
				return
			}
		}
		if (e.key === 'Enter' && roomDraft()) {
			e.preventDefault()
			finishRoom()
			return
		}
		if (e.key === 'Enter' && stairDraft()) {
			e.preventDefault()
			finishStair()
			return
		}
		if (drop || e.key === 'Enter') {
			if (
				chain() ||
				lineStart() ||
				spanStart() ||
				stairDraft() ||
				stairPress() ||
				roomDraft() ||
				calibration() ||
				sequence() !== null
			) {
				e.preventDefault()
				setTyped('')
				setChain(null)
				setLineStart(null)
				setSpanStart(null)
				setStairDraft(null)
				setStairPress(null)
				setRoomDraft(null)
				setCalibration(null)
				setSequence(null)
				return
			}
			if (drop) {
				if (tool() !== 'select') {
					setTool('select')
				} else {
					setSelected(null)
				}
			}
			return
		}
		if ((e.key === 'Delete' || e.key === 'Backspace') && selection().length > 0) {
			e.preventDefault()
			deleteSelected()
			return
		}
		if (mod && e.key.toLowerCase() === 'd') {
			e.preventDefault()
			if (multiple()) {
				duplicateItems()
			} else {
				duplicateSelected()
			}
			return
		}
		if (nudge(e)) {
			e.preventDefault()
			return
		}
		if (!mod && !e.altKey && e.key.toLowerCase() === 'r') {
			const current = selected()
			if (multiple() || (current && canRotate(current))) {
				e.preventDefault()
				if (multiple()) {
					rotateItems()
				} else {
					rotateSelected()
				}
			}
			return
		}
		const rail = RAIL_TOOLS.find((entry) => entry.key.toLowerCase() === e.key.toLowerCase())
		// V already dropped the tool above, like Escape.
		if (rail && rail.tool !== 'select' && !mod && !e.altKey) {
			e.preventDefault()
			setTool(tool() === rail.tool ? 'select' : rail.tool)
		}
	}
	onMount(() => window.addEventListener('keydown', onKeyDown))
	onCleanup(() => window.removeEventListener('keydown', onKeyDown))

	const warnUnload = (e: BeforeUnloadEvent): void => {
		if (dirty()) {
			e.preventDefault()
		}
	}
	onMount(() => window.addEventListener('beforeunload', warnUnload))

	/**
	 * A press on the plan drops focus left in the selection card (e.g. the
	 * rotate button after tabbing): the stage's handlers prevent the default
	 * focus change.
	 */
	const dropCardFocus = (e: PointerEvent): void => {
		const focused = document.activeElement
		if (
			focused instanceof HTMLElement &&
			focused.closest('.drawn-plan-card') &&
			!(e.target instanceof Element && e.target.closest('.drawn-plan-card'))
		) {
			focused.blur()
		}
	}
	createEffect(() => {
		const element = stage()
		if (element) {
			element.addEventListener('pointerdown', dropCardFocus, true)
			onCleanup(() => element.removeEventListener('pointerdown', dropCardFocus, true))
		}
	})
	onCleanup(() => window.removeEventListener('beforeunload', warnUnload))
	useLeaveGuard(dirty, () => t('floorplan.confirmCancel'))

	/** Briefly true after a save that kept the editor open: the button says so. */
	const [justSaved, setJustSaved] = createSignal(false)
	let savedTimer: ReturnType<typeof setTimeout> | undefined
	onCleanup(() => clearTimeout(savedTimer))
	createEffect(() => {
		if (dirty()) {
			setJustSaved(false)
		}
	})
	const canSave = (): boolean => !save.pending() && (dirty() || props.is_new === true)

	async function onSave(close: boolean): Promise<void> {
		if (!canSave() || dragging()) {
			return
		}
		const body = toPut(snapshot())
		let saved: FloorplanDrawingJson | undefined
		const ok = await save.run(async () => {
			const res = await put_drawing(props.drawing.id, body)
			if (Result.isOk(res)) {
				saved = res.value
			}
			return res
		})
		if (ok && saved) {
			// Edits made while the request ran stay unsaved.
			setBaseline(JSON.stringify(body))
			if (!close) {
				clearTimeout(savedTimer)
				setJustSaved(true)
				savedTimer = setTimeout(() => setJustSaved(false), 2000)
			}
			props.on_saved(saved, close)
		}
	}

	function onCancel(): void {
		if (!dirty() || window.confirm(t('floorplan.confirmCancel'))) {
			props.on_cancel()
		}
	}

	// --- rendering ------------------------------------------------------------

	const toPercent = (p: Point): { left: string; top: string } => ({
		left: percentOf(p[0], sheet().width),
		top: percentOf(p[1], sheet().height),
	})

	const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

	/** The wall, divider or tray being drawn: from the chain's last corner to the pointer. */
	const draftRun = (kind: 'wall' | 'partition' | 'tray'): { a: Point; b: Point } | null => {
		const current = chain()
		const at = drawEnd()
		return current && at && tool() === kind ? { a: current.last, b: at } : null
	}
	const draftWall = (): { a: Point; b: Point } | null => draftRun('wall')
	const draftTray = (): { a: Point; b: Point } | null => draftRun('tray')
	const draftPartition = (): { a: Point; b: Point } | null => draftRun('partition')

	/** The pillar the tool would put under the pointer. */
	const draftPillar = (): PillarShapeOf | null => {
		const at = hover()
		return at && tool() === 'pillar' ? { ...newPillar(), center: at } : null
	}

	/** The desk being drawn: from its first end to the pointer. */
	const draftDesk = (): { a: Point; b: Point } | null => {
		const start = lineStart()
		const at = drawEnd()
		return start && at && tool() === 'desk' && distance(start, at) >= MIN_WALL
			? { a: start, b: at }
			: null
	}

	/** The stairs being drawn, on to the pointer. */
	const draftStair = (): FloorplanStair | null => {
		const press = stairPress()
		if (press && tool() === 'stairs') {
			const { plan } = press
			return plan ? newStair([plan.a, ...plan.turns, plan.b], plan.width) : null
		}
		const points = stairDraft()
		const last = points?.[points.length - 1]
		const at = drawEnd()
		if (!points || !last || tool() !== 'stairs') {
			return null
		}
		const path = at && distance(last, at) >= MIN_WALL ? [...points, at] : points
		return path.length >= 2 ? newStair(path) : null
	}

	/** The flight of stairs being drawn: from their last point to the pointer. */
	const draftStairEdge = (): { a: Point; b: Point } | null => {
		const plan = tool() === 'stairs' ? stairPress()?.plan : null
		if (plan) {
			return plan.turns.length === 0 ? { a: plan.a, b: plan.b } : null
		}
		const from = tool() === 'stairs' ? drawFrom() : null
		const at = drawEnd()
		return from && at && distance(from, at) >= MIN_WALL ? { a: from, b: at } : null
	}

	/** `14 steps · 17.1 / 29 cm`: the steps, and the riser and tread they make. */
	const stairStepsLabel = (stair: EditStair): string => {
		const { riser, tread } = stairMetrics(stair)
		const number = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 })
		return t('drawnPlan.stairStepsLabel', {
			steps: tp('drawnPlan.stairStepCount', stair.steps),
			riser: number.format(riser),
			tread: number.format(tread),
		})
	}

	/** Whether the side `edge` of stairs runs more across than up and down the sheet. */
	const levelSide = ([p, q]: [Point, Point]): boolean =>
		Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1])

	/** The lines of `stair` between its foot, its turns and its head. */
	const stairEdges = (stair: EditStair): { a: Point; b: Point }[] => {
		const path = stairPath(stair)
		return path.slice(1).map((b: Point, i: number) => ({ a: path[i] as Point, b }))
	}

	/** The desk group the tool would put under the pointer. */
	const draftGroup = (): DeskGroupShape | null => {
		const at = hover()
		return at && tool() === 'deskGroup' ? { ...newGroup(), center: at } : null
	}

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

	/** The room being drawn, closed through the pointer. */
	const draftRoom = (): Point[] | null => {
		const points = roomDraft()
		const at = drawEnd()
		return points && tool() === 'room' ? (at ? [...points, at] : points) : null
	}

	/** The room the room tool's click would fill. */
	const fillGhost = createMemo((): Point[] | null => {
		const at = fillAt()
		return at && tool() === 'room' && !roomDraft() ? fillRoom(at) : null
	})

	/** The room edge being drawn: from its last corner to the pointer. */
	const draftRoomEdge = (): { a: Point; b: Point } | null => {
		const from = tool() === 'room' ? drawFrom() : null
		const at = drawEnd()
		return from && at && distance(from, at) >= MIN_WALL ? { a: from, b: at } : null
	}

	/** Label of a room or desk in the editor: the linked location's name. */
	const labelOf = (item: { location_id?: number }): string | undefined =>
		item.location_id === undefined ? undefined : knownLocations().get(item.location_id)

	const calibrationLine = (): { a: Point; b: Point } | null => {
		const current = calibration()
		const b = current?.b ?? hover()
		return current && b ? { a: current.a, b } : null
	}

	const toolButton = (value: Tool, icon: typeof IconWall, label: string): JSX.Element => (
		<button
			type="button"
			class="drawn-plan-tool"
			aria-pressed={tool() === value}
			classList={{ active: tool() === value }}
			title={label}
			onClick={(): void => setTool(tool() === value && value !== 'select' ? 'select' : value)}
		>
			<IconLabel icon={icon}>{label}</IconLabel>
		</button>
	)

	/** Shows the dock's mode holding `next`, so the picked tool is in view. */
	function revealTool(next: Tool): void {
		const place = catalogMode(next)
		if (place) {
			setMode(place)
		}
	}

	/** True while the tool draws on the sheet, which a layer over it takes the presses for. */
	const drawsOnSheet = (): boolean =>
		tool() !== 'select' && tool() !== 'move' && tool() !== 'pick' && tool() !== 'demolish'

	/**
	 * Takes the settings of `item` for its drawing tool and makes that tool
	 * the active one, so the next one drawn is alike; markers have none.
	 */
	function pickUp(item: Selected): void {
		const find = <T extends { id: number }>(all: T[]): T | undefined =>
			all.find((x: T) => x.id === item.id)
		let next: Tool | null = null
		if (item.kind === 'wall') {
			const wall = find(walls())
			if (wall) {
				setThickness(wall.thickness)
				setWallHeight(wall.height)
				next = 'wall'
			}
		} else if (item.kind === 'opening') {
			next = find(openings())?.kind ?? null
		} else if (item.kind === 'spanDoor') {
			next = 'sliding_door'
		} else if (item.kind === 'pillar') {
			const pillar = find(pillars())
			if (pillar) {
				setNewPillar({
					shape: pillar.shape,
					width: pillar.width,
					depth: pillar.depth,
					rotation: pillar.rotation,
				})
				next = 'pillar'
			}
		} else if (item.kind === 'partition') {
			const partition = find(partitions())
			if (partition) {
				setPartitionThickness(partition.thickness)
				setPartitionHeight(partition.height)
				next = 'partition'
			}
		} else if (item.kind === 'stair') {
			const stair = find(stairs())
			if (stair) {
				setStairWidth(stair.width)
				next = 'stairs'
			}
		} else if (item.kind === 'tray') {
			const tray = find(trays())
			if (tray) {
				setTrayWidth(tray.width)
				setTrayElevation(tray.elevation)
				next = 'tray'
			}
		} else if (item.kind === 'desk') {
			const desk = find(desks())
			if (desk) {
				setDeskLength(Math.round(distance(desk.a, desk.b)))
				setDeskDepth(desk.depth)
				next = 'desk'
			}
		} else if (item.kind === 'deskGroup') {
			const group = find(deskGroups())
			if (group) {
				setNewGroup({
					rotation: group.rotation,
					arm: group.arm,
					depth: group.depth,
					curve: group.curve,
				})
				next = 'deskGroup'
			}
		} else if (item.kind === 'room') {
			next = 'room'
		}
		if (next) {
			revealTool(next)
			setTool(next)
		}
	}

	/**
	 * A press on the item of stage key `key` with the pick-up or demolish
	 * tool: picks it up or deletes it. False with any other tool, whose own
	 * press goes on.
	 */
	function railPress(e: PointerEvent, key: string): boolean {
		const item = itemOfKey(key)
		const current = tool()
		if (!item || (current !== 'pick' && current !== 'demolish')) {
			return false
		}
		e.preventDefault()
		e.stopPropagation()
		if (current === 'pick') {
			pickUp(item)
		} else {
			setSelection([item])
			deleteSelected()
		}
		return true
	}

	/** `press`, preceded by the pick-up and demolish tools' `railPress`. */
	const withRailTool =
		(press: (e: PointerEvent, key: string) => void) =>
		(e: PointerEvent, key: string): void => {
			if (!railPress(e, key)) {
				press(e, key)
			}
		}

	/** Icon and name of the active tool. */
	const toolUi = (): { icon: typeof IconDoor; label: MessageKey } => {
		const current = tool()
		switch (current) {
			case 'select':
				return { icon: IconPointer, label: 'drawnPlan.toolSelect' }
			case 'move':
				return { icon: IconHandStop, label: 'drawnPlan.toolMove' }
			case 'pick':
				return { icon: IconColorPicker, label: 'drawnPlan.toolPick' }
			case 'demolish':
				return { icon: IconHammer, label: 'drawnPlan.toolDemolish' }
			case 'image':
				return { icon: IconHandMove, label: 'drawnPlan.moveImage' }
			case 'calibrate':
				return { icon: IconRulerMeasure, label: 'drawnPlan.calibrate' }
			case 'align':
				return { icon: IconArrowsMove, label: 'drawnPlan.alignFloor' }
			default:
				return DRAW_TOOLS[current]
		}
	}

	/** Icon and name of the selection, in the head of the selection card. */
	const selectionHead = (): { icon: typeof IconDoor; label: string } => {
		const current = selected()
		if (multiple() || !current) {
			return {
				icon: IconLayoutGrid,
				label: tp('drawnPlan.itemsSelected', selection().length),
			}
		}
		if (current.kind === 'opening') {
			const kind = openings().find((o: EditOpening) => o.id === current.id)?.kind ?? 'door'
			return { icon: OPENING_UI[kind].icon, label: t(OPENING_UI[kind].name) }
		}
		if (current.kind === 'marker') {
			const marker = placements().find(
				(p: FloorplanDrawingPlacementJson) => p.id === current.id,
			)
			return { icon: IconMapPin, label: marker?.name ?? '' }
		}
		const entry = DRAW_TOOLS[KIND_TOOLS[current.kind]]
		const room =
			current.kind === 'room' ? rooms().find((r: EditRoom) => r.id === current.id) : undefined
		return { icon: entry.icon, label: (room && labelOf(room)) || t(entry.label) }
	}

	/**
	 * Where the selection card floats in the viewport: below the selection's
	 * box, or above it when there is more room there, kept inside the
	 * viewport; in its top right corner when the box fills it. `reserve` px
	 * under the box stay free for a label there.
	 */
	const cardStyle = (box: Box, reserve: number): JSX.CSSProperties => {
		const { width, height } = zoom.size()
		const scale = zoom.scale()
		const offset = zoom.offset()
		const view = zoom.view()
		const x = (cm: number): number => offset.x + (cm / sheet().width) * width * scale
		const y = (cm: number): number => offset.y + (cm / sheet().height) * height * scale
		const roomBelow = view.height - y(box.y1) - reserve - CARD_GAP
		const roomAbove = y(box.y0) - CARD_GAP
		if (Math.max(roomBelow, roomAbove) < CARD_MIN_HEIGHT) {
			return {
				right: `${CARD_GAP}px`,
				top: `${CARD_GAP}px`,
				'max-height': `${view.height - 2 * CARD_GAP}px`,
			}
		}
		const half = Math.min(CARD_WIDTH, view.width - 2 * CARD_GAP) / 2
		const center = Math.min(
			Math.max((x(box.x0) + x(box.x1)) / 2, half + CARD_GAP),
			view.width - half - CARD_GAP,
		)
		return roomBelow >= roomAbove
			? {
					left: `${center}px`,
					top: `${Math.max(y(box.y1), 0) + reserve + CARD_GAP}px`,
					transform: 'translateX(-50%)',
					'max-height': `${roomBelow - CARD_GAP}px`,
				}
			: {
					left: `${center}px`,
					top: `${Math.min(y(box.y0), view.height) - CARD_GAP}px`,
					transform: 'translate(-50%, -100%)',
					'max-height': `${roomAbove - CARD_GAP}px`,
				}
	}

	/** Whether `tile` is the active tool. */
	const tileActive = (tile: CatalogTile): boolean => tool() === tile.tool

	/** Picks `tile`'s tool, or drops it when it is the active one. */
	function pickTile(tile: CatalogTile): void {
		if (tileActive(tile)) {
			setTool('select')
			return
		}
		setTool(tile.tool)
	}

	function tileButton(tile: CatalogTile): JSX.Element {
		const entry = DRAW_TOOLS[tile.tool]
		const opening = isOpeningKind(tile.tool) ? tile.tool : null
		return (
			<button
				type="button"
				class="drawn-plan-tile"
				classList={{ active: tileActive(tile) }}
				aria-pressed={tileActive(tile)}
				title={t(entry.hint)}
				draggable={opening ? 'true' : undefined}
				onDragStart={(e: DragEvent) => {
					if (!opening) {
						return
					}
					e.dataTransfer?.setData('text/plain', `opening:${opening}`)
					setTool('select')
					setDragged(`opening:${opening}`)
				}}
				onDragEnd={() => {
					if (opening) {
						setDragged(null)
						setHover(null)
					}
				}}
				onClick={(e: MouseEvent) => {
					blurAfterClick(e)
					pickTile(tile)
				}}
			>
				<TileThumb tile={tile} />
				<span class="drawn-plan-tile-name">{t(entry.label)}</span>
			</button>
		)
	}

	/** Pieces floating over the stage: the tool rail, the hint bar and the selection card. */
	function overlay(): JSX.Element {
		return (
			<>
				<div class="drawn-plan-rail" role="toolbar" aria-label={t('drawnPlan.tools')}>
					<For each={RAIL_TOOLS}>
						{(entry: (typeof RAIL_TOOLS)[number]): JSX.Element => {
							const Icon = entry.icon
							const label = (): string => t(toolLabelOf(entry.tool))
							return (
								<button
									type="button"
									class="drawn-plan-rail-button"
									classList={{
										active: tool() === entry.tool,
										'drawn-plan-rail-danger': entry.tool === 'demolish',
									}}
									aria-pressed={tool() === entry.tool}
									aria-label={label()}
									aria-keyshortcuts={entry.key}
									title={t('drawnPlan.withKey', {
										name: label(),
										key: entry.key,
									})}
									onClick={(e: MouseEvent) => {
										blurAfterClick(e)
										setTool(tool() === entry.tool ? 'select' : entry.tool)
									}}
								>
									<Icon size={18} aria-hidden="true" />
									<kbd class="drawn-plan-key">{entry.key}</kbd>
								</button>
							)
						}}
					</For>
					<span class="drawn-plan-rail-separator" />
					<button
						type="button"
						class="drawn-plan-rail-button drawn-plan-rail-toggle"
						classList={{ active: snapEnabled() }}
						aria-pressed={snapEnabled()}
						aria-label={t('drawnPlan.snap')}
						title={t('drawnPlan.snapHint')}
						onClick={(e: MouseEvent) => {
							blurAfterClick(e)
							toggleSnap()
						}}
					>
						<IconMagnet size={18} aria-hidden="true" />
					</button>
				</div>
				<Show when={tool() !== 'select'}>
					<div class="drawn-plan-hintbar" aria-live="polite">
						<strong>
							<Dynamic component={toolUi().icon} size={14} aria-hidden="true" />
							{t(toolUi().label)}
						</strong>
						<span>{toolHint()}</span>
					</div>
				</Show>
				<Show when={!dragging() && !marquee() ? actionsBox() : null}>
					{(box: () => Box) => (
						<section
							class="drawn-plan-card"
							aria-label={t('drawnPlan.selectionActions')}
							style={cardStyle(
								furnitureBox() ?? box(),
								furnitureBox() ? SIZE_CHIP_PX : 0,
							)}
							onPointerDown={(e: PointerEvent) => e.stopPropagation()}
						>
							<header class="drawn-plan-card-head">
								<span class="drawn-plan-card-icon">
									<Dynamic
										component={selectionHead().icon}
										size={16}
										aria-hidden="true"
									/>
								</span>
								<strong>{selectionHead().label}</strong>
							</header>
							<Show when={!multiple()}>
								<div class="drawn-plan-card-body">{inspector()}</div>
							</Show>
							<div class="drawn-plan-card-actions" role="toolbar">
								<Show when={multiple() || canRotate(selected() as Selected)}>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={t('drawnPlan.rotate')}
										aria-keyshortcuts="R"
										title={t('drawnPlan.withKey', {
											name: t('drawnPlan.rotate'),
											key: 'R',
										})}
										onClick={() =>
											multiple() ? rotateItems() : rotateSelected()
										}
									>
										<IconRotateClockwise size={16} />
									</button>
								</Show>
								<Show when={!multiple() && canFlip(selected() as Selected)}>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={flipLabel(selected() as Selected)}
										title={flipLabel(selected() as Selected)}
										onClick={flipSelected}
									>
										<IconFlipVertical size={16} />
									</button>
								</Show>
								<Show when={selectedDoor()}>
									{(opening: () => EditOpening) => (
										<button
											type="button"
											class="drawn-plan-action"
											aria-label={hingeLabel(opening())}
											title={hingeLabel(opening())}
											onClick={() => flipHinge(opening())}
										>
											<IconFlipHorizontal size={16} />
										</button>
									)}
								</Show>
								<Show when={selectedSpanDoor()}>
									{(door: () => EditSpanDoor) => (
										<button
											type="button"
											class="drawn-plan-action"
											aria-label={t('drawnPlan.flipSlide')}
											title={t('drawnPlan.flipSlide')}
											onClick={() => flipSlide(door())}
										>
											<IconFlipHorizontal size={16} />
										</button>
									)}
								</Show>
								<Show
									when={
										multiple() ||
										(selected()?.kind !== 'room' &&
											selected()?.kind !== 'spanDoor')
									}
								>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={t('drawnPlan.duplicate')}
										title={t('drawnPlan.duplicate')}
										onClick={() =>
											multiple() ? duplicateItems() : duplicateSelected()
										}
									>
										<IconCopy size={16} />
									</button>
								</Show>
								<button
									type="button"
									class="drawn-plan-action drawn-plan-action-danger"
									aria-label={t('common.delete')}
									title={t('drawnPlan.deleteHint')}
									onClick={deleteSelected}
								>
									<IconTrash size={16} />
								</button>
							</div>
						</section>
					)}
				</Show>
			</>
		)
	}

	/** Name of a rail tool. */
	function toolLabelOf(value: RailTool): MessageKey {
		switch (value) {
			case 'select':
				return 'drawnPlan.toolSelect'
			case 'move':
				return 'drawnPlan.toolMove'
			case 'pick':
				return 'drawnPlan.toolPick'
			case 'demolish':
				return 'drawnPlan.toolDemolish'
		}
	}

	/** Every shortcut, the tool keys first, for the shortcut overview. */
	function shortcutGroups(): ShortcutGroup[] {
		return [
			{
				title: 'drawnPlan.shortcutsTools',
				shortcuts: [
					...RAIL_TOOLS.map((entry: (typeof RAIL_TOOLS)[number]) => ({
						keys: [[entry.key]],
						label: toolLabelOf(entry.tool),
					})),
				],
			},
			...EDITOR_SHORTCUTS,
		]
	}

	/** The catalog right of the stage: modes, their tiles or panes, and the active tool's fields. */
	function dock(): JSX.Element {
		return (
			<section class="drawn-plan-dock" aria-label={t('drawnPlan.catalog')}>
				<div class="drawn-plan-modes">
					<For each={DOCK_MODES}>
						{(entry: (typeof DOCK_MODES)[number]): JSX.Element => {
							const Icon = entry.icon
							return (
								<button
									type="button"
									class="drawn-plan-mode"
									classList={{ active: mode() === entry.value }}
									aria-pressed={mode() === entry.value}
									onClick={() => setMode(entry.value)}
								>
									<Icon size={16} aria-hidden="true" />
									<span>{t(entry.label)}</span>
									<Show when={entry.value === 'network' && freeCount() > 0}>
										<span
											class="drawn-plan-mode-badge"
											title={tp('drawnPlan.unplacedCount', freeCount())}
										>
											{freeCount()}
										</span>
									</Show>
								</button>
							)
						}}
					</For>
				</div>
				<div class="drawn-plan-catalog">
					<Switch>
						<Match when={mode() === 'build'}>
							<div class="drawn-plan-tiles">
								<For each={BUILD_TILES}>{tileButton}</For>
							</div>
						</Match>
						<Match when={mode() === 'network'}>
							<div class="drawn-plan-network">
								<div class="floorplan-palette drawn-plan-objects">
									{objectsPane()}
								</div>
							</div>
						</Match>
						<Match when={mode() === 'plan'}>
							<div class="drawn-plan-plan-pane">{planPane()}</div>
						</Match>
					</Switch>
				</div>
				<aside class="drawn-plan-options">
					<h5 class="drawn-plan-options-title">
						<Dynamic component={toolUi().icon} size={16} aria-hidden="true" />
						{t(toolUi().label)}
					</h5>
					{toolFields()}
				</aside>
			</section>
		)
	}

	/** Fields of the active tool, in the dock's options column. */
	function toolFields(): JSX.Element {
		return (
			<>
				<Show when={tool() === 'wall'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newWallThickness')}
							step={0.5}
							value={thickness()}
							min={MIN_WALL_THICKNESS}
							max={MAX_WALL_THICKNESS}
							on_commit={setThickness}
						/>
						<NumberField
							label={t('drawnPlan.newWallHeight')}
							value={wallHeight()}
							min={MIN_WALL_HEIGHT}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setWallHeight}
						/>
					</div>
				</Show>
				<Show when={tool() === 'partition'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newPartitionThickness')}
							step={0.5}
							value={partitionThickness()}
							min={MIN_PARTITION_THICKNESS}
							max={MAX_PARTITION_THICKNESS}
							on_commit={setPartitionThickness}
						/>
						<NumberField
							label={t('drawnPlan.newPartitionHeight')}
							value={partitionHeight()}
							min={MIN_PARTITION_HEIGHT}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setPartitionHeight}
						/>
					</div>
				</Show>
				<Show when={tool() === 'pillar'}>
					<div class="drawn-plan-fields">
						<PillarFields
							pillar={newPillar()}
							on_commit={(patch: Partial<NewPillar>) =>
								setNewPillar(reshaped(newPillar(), patch))
							}
						/>
					</div>
				</Show>
				<Show when={tool() === 'tray'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newTrayWidth')}
							value={trayWidth()}
							min={MIN_TRAY_WIDTH}
							max={MAX_TRAY_WIDTH}
							on_commit={setTrayWidth}
						/>
						<NumberField
							label={t('drawnPlan.newTrayElevation')}
							value={trayElevation()}
							min={0}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setTrayElevation}
						/>
					</div>
				</Show>
				<Show when={tool() === 'desk'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.length')}
							value={deskLength()}
							min={MIN_DESK_DEPTH}
							max={MAX_DESK_LENGTH}
							on_commit={setDeskLength}
						/>
						<NumberField
							label={t('drawnPlan.depth')}
							value={deskDepth()}
							min={MIN_DESK_DEPTH}
							max={MAX_DESK_DEPTH}
							on_commit={setDeskDepth}
						/>
					</div>
				</Show>
				<Show when={tool() === 'deskGroup'}>
					<div class="drawn-plan-fields">
						<DeskGroupFields
							group={newGroup()}
							on_commit={(patch: Partial<NewDeskGroup>) =>
								setNewGroup(resized(newGroup(), patch))
							}
						/>
					</div>
				</Show>
				<Show when={tool() === 'stairs'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.width')}
							value={stairWidth()}
							min={MIN_STAIR_WIDTH}
							max={MAX_STAIR_WIDTH}
							on_commit={setStairWidth}
						/>
					</div>
				</Show>
			</>
		)
	}

	/** What the active tool does next, in the hint bar over the stage. */
	function toolHint(): JSX.Element {
		return (
			<Switch fallback={t('drawnPlan.drawHint')}>
				<Match when={tool() === 'move'}>{t('drawnPlan.moveViewHint')}</Match>
				<Match when={tool() === 'pick'}>{t('drawnPlan.pickHint')}</Match>
				<Match when={tool() === 'demolish'}>{t('drawnPlan.demolishHint')}</Match>
				<Match when={tool() === 'image'}>{t('drawnPlan.moveImageHint')}</Match>
				<Match when={tool() === 'calibrate'}>
					{t(calibration() ? 'floorplan.scaleSecondHint' : 'drawnPlan.calibrateHint')}
				</Match>
				<Match when={tool() === 'align'}>{t('drawnPlan.alignFloorHint')}</Match>
				<Match when={tool() === 'wall'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.wallHint')}
				</Match>
				<Match when={tool() === 'partition'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.partitionHint')}
				</Match>
				<Match when={tool() === 'pillar'}>{t('drawnPlan.pillarHint')}</Match>
				<Match when={tool() === 'sliding_door'}>{t('drawnPlan.slidingDoorHint')}</Match>
				<Match when={isOpeningKind(tool())}>{t('drawnPlan.openingHint')}</Match>
				<Match when={tool() === 'stairs'}>
					{t(stairDraft() ? 'drawnPlan.stairsNextHint' : 'drawnPlan.stairsHint')}
				</Match>
				<Match when={tool() === 'tray'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.trayHint')}
				</Match>
				<Match when={tool() === 'desk'}>
					{t(lineStart() ? 'drawnPlan.deskNextHint' : 'drawnPlan.deskHint')}
				</Match>
				<Match when={tool() === 'deskGroup'}>{t('drawnPlan.deskGroupHint')}</Match>
				<Match when={tool() === 'room'}>
					{t(roomDraft() ? 'drawnPlan.roomNextHint' : 'drawnPlan.roomHint')}
				</Match>
			</Switch>
		)
	}

	/** The unplaced racks, devices and outlets, in the dock's Network mode. */
	function objectsPane(): JSX.Element {
		return (
			<>
				<Show when={sequence() !== null}>
					<p class="floorplan-hint">{t('floorplan.sequenceActive')}</p>
				</Show>
				<input
					type="search"
					class="floorplan-palette-search"
					value={search()}
					placeholder={t('floorplan.paletteSearch')}
					aria-label={t('floorplan.paletteSearch')}
					onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
						setSearch(e.currentTarget.value)
					}
				/>
				<div class="drawn-plan-palette-list">
					<Palette
						search={search()}
						candidates={candidates()}
						loading={candidates.loading}
						placed={placed()}
						sequence={sequence()}
						on_sequence={(panelId: number | null) => {
							setTool('select')
							setSequence(panelId)
						}}
						on_drag={setDragged}
						on_place={(candidate: FloorplanCandidateJson) => {
							const [cx, cy] = zoom.viewCenter()
							addPlacement(candidate, [cx * sheet().width, cy * sheet().height])
						}}
					/>
				</div>
			</>
		)
	}

	/** The sheet and the reference image, in the dock's Plan mode. */
	function planPane(): JSX.Element {
		return (
			<>
				<section>
					<h5>{t('drawnPlan.layers')}</h5>
					<LayerList
						stack={props.stack}
						counts={layerCounts()}
						reference={reference() !== null}
					/>
				</section>
				<section>
					<h5>{t('drawnPlan.sheet')}</h5>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.sheetWidth')}
							value={sheet().width / 100}
							min={1}
							max={MAX_DRAWING_CM / 100}
							step={0.1}
							on_commit={(value: number) => setSheetSide('width', value)}
						/>
						<NumberField
							label={t('drawnPlan.sheetHeight')}
							value={sheet().height / 100}
							min={1}
							max={MAX_DRAWING_CM / 100}
							step={0.1}
							on_commit={(value: number) => setSheetSide('height', value)}
						/>
					</div>
				</section>
				<section>
					<h5>{t('drawnPlan.reference')}</h5>
					<div class="drawn-plan-reference">
						<select
							class="drawn-plan-control"
							aria-label={t('drawnPlan.referenceImage')}
							value={String(reference()?.attachment.id ?? '')}
							onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
								const id = Number(e.currentTarget.value)
								chooseReference(
									(images() ?? []).find(
										(image: AttachmentJson) => image.id === id,
									) ?? null,
								)
							}}
						>
							<option value="">{t('drawnPlan.noReference')}</option>
							<For each={images() ?? []}>
								{(image: AttachmentJson) => (
									<option value={String(image.id)}>
										{image.description || image.filename}
									</option>
								)}
							</For>
						</select>
						<label class="drawn-plan-upload" title={t('drawnPlan.uploadReference')}>
							<IconUpload size={16} aria-hidden="true" />
							<input
								type="file"
								class="drawn-plan-upload-input"
								aria-label={t('drawnPlan.uploadReference')}
								accept="image/png,image/jpeg"
								onChange={(e: Event & { currentTarget: HTMLInputElement }) => {
									const file = e.currentTarget.files?.[0]
									e.currentTarget.value = ''
									if (file) {
										void uploadReference(file)
									}
								}}
							/>
						</label>
					</div>
					<Show when={reference()}>
						<label class="drawn-plan-opacity">
							<span>{t('drawnPlan.opacity')}</span>
							<input
								type="range"
								min="0.1"
								max="1"
								step="0.05"
								value={String(referenceOpacity())}
								onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
									setReferenceOpacity(Number(e.currentTarget.value))
								}
							/>
						</label>
						<div class="drawn-plan-tools">
							{toolButton('image', IconHandMove, t('drawnPlan.moveImage'))}
							{toolButton('calibrate', IconRulerMeasure, t('drawnPlan.calibrate'))}
							<button type="button" class="drawn-plan-wide" onClick={fitSheetToImage}>
								<IconLabel icon={IconArrowsMaximize}>
									{t('drawnPlan.fitSheet')}
								</IconLabel>
							</button>
						</div>
					</Show>
				</section>
			</>
		)
	}

	/** Fields of the selected item, in the selection card. */
	function inspector(): JSX.Element {
		return (
			<Switch>
				<Match when={selectedWall()}>
					{(wall: () => EditWall) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={wallLength(wall())}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => setWallLength(wall(), value)}
							/>
							<NumberField
								label={t('drawnPlan.thickness')}
								step={0.5}
								value={wall().thickness}
								min={MIN_WALL_THICKNESS}
								max={MAX_WALL_THICKNESS}
								on_commit={(value: number) => {
									checkpoint()
									patchWall(wall().id, { thickness: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={wall().height}
								min={MIN_WALL_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchWall(wall().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedOpening()}>
					{(opening: () => EditOpening) => (
						<div class="floorplan-inspector">
							<label>
								<span>{t('common.type')}</span>
								<select
									value={opening().kind}
									onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
										const kind = e.currentTarget.value
										if (isOpeningKind(kind)) {
											checkpoint()
											patchOpening(opening().id, {
												kind,
												...switchedHeights(opening(), kind),
											})
										}
									}}
								>
									<For each={['door', 'sliding_door', 'window'] as const}>
										{(kind: OpeningKind) => (
											<option value={kind}>{t(OPENING_UI[kind].name)}</option>
										)}
									</For>
								</select>
							</label>
							<NumberField
								label={t('drawnPlan.width')}
								value={opening().width}
								step={0.5}
								min={MIN_OPENING_WIDTH}
								max={MAX_OPENING_WIDTH}
								on_commit={(value: number) => {
									const wall = walls().find(
										(w: EditWall) => w.id === opening().wall_id,
									)
									const width = wall ? Math.min(value, wallLength(wall)) : value
									checkpoint()
									patchOpening(opening().id, {
										width,
										offset: wall
											? clampOffset(wall, width, opening().offset)
											: opening().offset,
									})
								}}
							/>
							<Show when={opening().kind === 'window'}>
								<NumberField
									label={t('drawnPlan.sill')}
									value={opening().sill}
									min={0}
									max={MAX_DRAWING_HEIGHT}
									on_commit={(value: number) => {
										checkpoint()
										patchOpening(opening().id, { sill: value })
									}}
								/>
							</Show>
							<NumberField
								label={t('drawnPlan.height')}
								value={opening().height}
								min={MIN_OPENING_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchOpening(opening().id, { height: value })
								}}
							/>
							<Show when={opening().kind !== 'window'}>
								<button type="button" onClick={() => flipHinge(opening())}>
									{hingeLabel(opening())}
								</button>
								<button
									type="button"
									onClick={() => {
										checkpoint()
										patchOpening(opening().id, {
											side: opening().side === 'left' ? 'right' : 'left',
										})
									}}
								>
									{t(
										opening().kind === 'sliding_door'
											? 'drawnPlan.flipSlideSide'
											: 'drawnPlan.flipSwing',
									)}
								</button>
							</Show>
						</div>
					)}
				</Match>
				<Match when={selectedSpanDoor()}>
					{(door: () => EditSpanDoor) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.height')}
								value={door().height}
								min={MIN_OPENING_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchSpanDoor(door().id, { height: value })
								}}
							/>
							<button type="button" onClick={() => flipSlide(door())}>
								{t('drawnPlan.flipSlide')}
							</button>
							<button
								type="button"
								onClick={() => {
									checkpoint()
									patchSpanDoor(door().id, {
										side: door().side === 'left' ? 'right' : 'left',
									})
								}}
							>
								{t('drawnPlan.flipSlideSide')}
							</button>
						</div>
					)}
				</Match>
				<Match when={selectedPillar()}>
					{(pillar: () => EditPillar) => (
						<div class="floorplan-inspector">
							<PillarFields
								pillar={pillar()}
								on_commit={(patch: Partial<NewPillar>) =>
									reshapePillar(pillar(), patch)
								}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={pillar().height}
								min={MIN_WALL_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPillar(pillar().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedPartition()}>
					{(partition: () => EditPartition) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={distance(partition().a, partition().b)}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => {
									const to = lengthened(partition().a, partition().b, value)
									checkpoint()
									setPartitions((all: EditPartition[]) =>
										movedRunEnds(all, runEndsAt(all, partition().b), to),
									)
								}}
							/>
							<NumberField
								label={t('drawnPlan.thickness')}
								step={0.5}
								value={partition().thickness}
								min={MIN_PARTITION_THICKNESS}
								max={MAX_PARTITION_THICKNESS}
								on_commit={(value: number) => {
									checkpoint()
									patchPartition(partition().id, { thickness: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={partition().height}
								min={MIN_PARTITION_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPartition(partition().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedStair()}>
					{(stair: () => EditStair) => (
						<div class="floorplan-inspector">
							<Switch>
								<Match when={stair().turns.length === 0}>
									<NumberField
										label={t('drawnPlan.length')}
										value={distance(stair().a, stair().b)}
										min={MIN_WALL}
										max={MAX_DRAWING_CM}
										on_commit={(value: number) =>
											setStairLength(stair(), value)
										}
									/>
								</Match>
								<Match when={true}>
									<Index each={flightLengths(stair())}>
										{(length: () => number, index: number) => (
											<NumberField
												label={t('drawnPlan.stairFlight', {
													number: index + 1,
												})}
												value={length()}
												min={MIN_WALL}
												max={MAX_DRAWING_CM}
												on_commit={(value: number) =>
													setFlightLengths(stair(), [index], value)
												}
											/>
										)}
									</Index>
								</Match>
							</Switch>
							<NumberField
								label={t('drawnPlan.width')}
								value={stair().width}
								min={MIN_STAIR_WIDTH}
								max={MAX_STAIR_WIDTH}
								on_commit={(value: number) => {
									const shape = stairWithWidth(stair(), value)
									if (stairOnSheet(shape)) {
										checkpoint()
										reshapeStair(stair().id, shape)
									}
								}}
							/>
							<NumberField
								label={t('drawnPlan.steps')}
								value={stair().steps}
								min={MIN_STAIR_STEPS}
								max={MAX_STAIR_STEPS}
								on_commit={(value: number) => {
									checkpoint()
									patchStair(stair().id, { steps: Math.round(value) })
								}}
							/>
							<NumberField
								label={t('drawnPlan.stairRise')}
								value={stair().rise}
								min={MIN_STAIR_RISE}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchStair(stair().id, { rise: value })
								}}
							/>
							<button
								type="button"
								onClick={() => {
									checkpoint()
									patchStair(stair().id, reversedStair(stair()))
								}}
							>
								{t('drawnPlan.flipStairs')}
							</button>
						</div>
					)}
				</Match>
				<Match when={selectedTray()}>
					{(tray: () => EditTray) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={distance(tray().a, tray().b)}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => {
									const to = lengthened(tray().a, tray().b, value)
									checkpoint()
									setTrays((all: EditTray[]) =>
										movedRunEnds(all, runEndsAt(all, tray().b), to),
									)
								}}
							/>
							<NumberField
								label={t('drawnPlan.width')}
								value={tray().width}
								min={MIN_TRAY_WIDTH}
								max={MAX_TRAY_WIDTH}
								on_commit={(value: number) => {
									checkpoint()
									patchTray(tray().id, { width: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.mountingHeight')}
								value={tray().elevation}
								min={0}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchTray(tray().id, { elevation: value })
								}}
							/>
							<LocationField
								value={tray().location_id}
								locations={linkLocations() ?? []}
								known={knownLocations()}
								on_commit={(location_id: number | undefined) => {
									checkpoint()
									patchTray(tray().id, { location_id })
								}}
								add_label={t('drawnPlan.createLocation')}
								on_add={(name: string) => {
									const id = tray().id
									void addLinkLocation(name, 'other', null, (location_id) => {
										checkpoint()
										patchTray(id, { location_id })
									})
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedDesk()}>
					{(desk: () => EditDesk) => (
						<div class="floorplan-inspector">
							<LocationField
								value={desk().location_id}
								locations={linkLocations() ?? []}
								known={knownLocations()}
								keep={isDeskLocation}
								on_commit={(location_id: number | undefined) => {
									checkpoint()
									patchDesk(desk().id, { location_id })
								}}
								add_label={t('drawnPlan.createDesk')}
								on_add={(name: string) => {
									const id = desk().id
									void addLinkLocation(
										name,
										'desk',
										polygonCenter(deskOutline(desk())),
										(location_id) => {
											checkpoint()
											patchDesk(id, { location_id })
										},
									)
								}}
							/>
							<DeskEmployees location={desk().location_id} />
						</div>
					)}
				</Match>
				<Match when={selectedGroup()}>
					{(group: () => EditDeskGroup) => (
						<Show
							when={pickedDesk()}
							keyed
							fallback={
								<div class="floorplan-inspector">
									<GroupFrontField
										group={group()}
										on_commit={(patch: Partial<NewDeskGroup>) =>
											resizeDeskGroup(group(), patch)
										}
									/>
									<p class="field-hint floorplan-inspector-field">
										{t('drawnPlan.groupDeskHint')}
									</p>
								</div>
							}
						>
							{({ index }: { index: number }) => (
								<div class="floorplan-inspector">
									<LocationField
										label={t('drawnPlan.deskNumber', { number: index + 1 })}
										value={group().location_ids[index] ?? undefined}
										locations={linkLocations() ?? []}
										known={knownLocations()}
										keep={isDeskLocation}
										on_commit={(id: number | undefined) =>
											linkGroupDesk(group(), index, id)
										}
										add_label={t('drawnPlan.createDesk')}
										on_add={(name: string) => {
											const id = group().id
											void addLinkLocation(
												name,
												'desk',
												polygonCenter(deskGroupDesk(group(), index)),
												(location_id) => {
													const current = deskGroups().find(
														(other: EditDeskGroup) => other.id === id,
													)
													if (current) {
														linkGroupDesk(current, index, location_id)
													}
												},
											)
										}}
									/>
									<DeskEmployees
										location={group().location_ids[index] ?? undefined}
									/>
									<button type="button" onClick={() => setGroupDeskPick(null)}>
										{t('drawnPlan.wholeGroup')}
									</button>
								</div>
							)}
						</Show>
					)}
				</Match>
				<Match when={selectedRoom()}>
					{(room: () => EditRoom) => (
						<div class="floorplan-inspector">
							{/* Keyed: switching rooms remounts the field, so it takes focus again. */}
							<Show when={room().id} keyed>
								<RoomLocationField
									value={room().location_id}
									locations={linkLocations() ?? []}
									known={knownLocations()}
									taken={
										new Set(
											rooms().flatMap((other: EditRoom) =>
												other.id === room().id
													? []
													: (other.location_id ?? []),
											),
										)
									}
									on_commit={(location_id: number | undefined) => {
										checkpoint()
										patchRoom(room().id, { location_id })
									}}
									on_add={(name: string) => {
										const id = room().id
										void addLinkLocation(name, 'room', null, (location_id) => {
											checkpoint()
											patchRoom(id, { location_id })
										})
									}}
								/>
							</Show>
						</div>
					)}
				</Match>
				<Match when={selectedMarker()}>
					{(marker: () => FloorplanDrawingPlacementJson) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.mountingHeight')}
								value={marker().elevation}
								min={0}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPlacement(marker().id, { elevation: value })
								}}
							/>
						</div>
					)}
				</Match>
			</Switch>
		)
	}

	return (
		<div class="floorplan-editor">
			<Show when={props.actions_mount}>
				{(mount: () => HTMLElement) => (
					<Portal mount={mount()}>
						<div class="modal-actions">
							<div class="floorplan-history">
								<button
									type="button"
									class="floorplan-history-button"
									aria-label={t('floorplan.undo')}
									title={t('floorplan.undoHint')}
									disabled={undoStack().length === 0}
									onClick={undo}
								>
									<IconArrowBackUp size={16} />
								</button>
								<button
									type="button"
									class="floorplan-history-button"
									aria-label={t('floorplan.redo')}
									title={t('floorplan.redoHint')}
									disabled={redoStack().length === 0}
									onClick={redo}
								>
									<IconArrowForwardUp size={16} />
								</button>
							</div>
							<button
								type="submit"
								class="floorplan-save"
								classList={{ 'floorplan-saved': justSaved() }}
								title={t('floorplan.saveHint')}
								aria-keyshortcuts="Control+S"
								onClick={() => void onSave(false)}
								disabled={!canSave()}
							>
								<Show
									when={justSaved()}
									fallback={
										save.pending() ? t('common.saving') : t('common.save')
									}
								>
									<IconLabel icon={IconCheck}>{t('common.saved')}</IconLabel>
								</Show>
							</button>
							<button
								type="button"
								onClick={() => void onSave(true)}
								disabled={!canSave()}
							>
								{t('floorplan.saveAndClose')}
							</button>
							<span class="visually-hidden" role="status">
								{justSaved() ? t('common.saved') : ''}
							</span>
							<button type="button" onClick={onCancel} disabled={save.pending()}>
								{t('common.cancel')}
							</button>
						</div>
					</Portal>
				)}
			</Show>
			<InlineError message={error()} />
			<div
				class="drawn-plan-workspace"
				classList={{
					'drawn-plan-demolishing': tool() === 'demolish',
					'drawn-plan-picking': tool() === 'pick',
				}}
			>
				<DrawnPlanStage
					sheet={sheet()}
					zoom={zoom}
					reference={referenceVisible() ? reference() : null}
					reference_opacity={referenceOpacity()}
					grid={gridStep()}
					pointer={pointer()}
					overlay={overlay()}
					panAll={tool() === 'move'}
					ref={setStage}
					onPointerMove={(e: PointerEvent) => setPointer(stagePoint(e))}
					onPointerLeave={() => setPointer(null)}
					underlay={
						<>
							<Show when={props.stack.underlayDrawing()}>
								{(other: () => FloorplanDrawingJson) => (
									<UnderlayLayer drawing={other()} offset={sheetOffset()} />
								)}
							</Show>
							<Show when={props.stack.aboveDrawing()}>
								{(other: () => FloorplanDrawingJson) => (
									<UnderlayLayer drawing={other()} offset={sheetOffset()} above />
								)}
							</Show>
						</>
					}
					handlers={{
						onPointerDown: (e: PointerEvent) => {
							if (tool() !== 'select') {
								return
							}
							// Touch keeps panning the zoomed sheet; a mouse or pen draws a selection box.
							if (e.pointerType !== 'touch' && e.button === 0) {
								startMarquee(e)
							} else {
								setSelected(null)
							}
						},
						onDragOver: (e: DragEvent) => {
							if (dragged() !== null) {
								e.preventDefault()
							}
							if (draggedOpening()) {
								setHover(stagePoint(e))
							}
						},
						onDragLeave: () => {
							if (draggedOpening()) {
								setHover(null)
							}
						},
						onDrop,
					}}
					bar={
						<>
							<label class="floorplan-grid-size">
								<span>{t('floorplan.gridSize')}</span>
								<select
									value={String(gridStep())}
									onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
										const value = Number(e.currentTarget.value)
										setGridStep(
											GRID_STEPS.find((step) => step === value) ??
												DEFAULT_GRID_STEP,
										)
										// Hand the keys back to the plan's shortcuts.
										e.currentTarget.blur()
									}}
								>
									<For each={GRID_STEPS}>
										{(step: GridStep) => (
											<option value={String(step)}>
												{formatLength(step)}
											</option>
										)}
									</For>
								</select>
							</label>
							<UnderlaySnapToggle stack={props.stack} />
						</>
					}
					walls={
						<>
							<Show when={layerVisible('rooms')}>
								<RoomLayer
									rooms={stageRooms()}
									hovered={hoveredRoom()}
									selected={selectedKeys()}
									on_press={withRailTool(pressRoom)}
								/>
							</Show>
							<Show when={tool() === 'select'}>
								<GhostStairLayer stairs={ghostStairs()} on_adopt={adoptStair} />
							</Show>
							<StairLayer
								stairs={stageStairs()}
								selected={selectedKeys()}
								on_press={withRailTool(pressStair)}
							/>
							<Show when={layerVisible('desks')}>
								<DeskLayer
									desks={stageDesks()}
									selected={selectedKeys()}
									on_press={withRailTool(pressDesk)}
								/>
								<DeskGroupLayer
									groups={stageGroups()}
									selected={stageSelectedKeys()}
									on_press={withRailTool(pressDeskGroup)}
								/>
							</Show>
							<TrayLayer
								trays={stageTrays()}
								selected={selectedKeys()}
								on_press={withRailTool(pressTray)}
							/>
							<PartitionLayer
								partitions={stagePartitions()}
								selected={selectedKeys()}
								on_press={withRailTool(pressPartition)}
							/>
							<SpanDoorLayer
								doors={stageSpanDoors()}
								selected={selectedKeys()}
								on_press={withRailTool(pressSpanDoor)}
							/>
							<WallLayer
								walls={stageWalls()}
								selected={selectedKeys()}
								on_wall_press={withRailTool(pressWall)}
								on_opening_press={withRailTool(pressOpening)}
							/>
							<PillarLayer
								pillars={stagePillars()}
								selected={selectedKeys()}
								on_press={withRailTool(pressPillar)}
							/>
						</>
					}
					svg={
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
										points={svgPoints(
											deskOutline({ ...line(), depth: deskDepth() }),
										)}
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
													points={svgPoints(
														deskGroupDesk(group(), index),
													)}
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
					}
				>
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
					<Show when={selectedWall()}>
						{(wall: () => EditWall) => (
							<>
								<For each={['a', 'b'] as const}>
									{(end: 'a' | 'b') => (
										<div
											class="floorplan-handle floorplan-handle-vertex"
											style={toPercent(wall()[end])}
											title={t('drawnPlan.wallEnd')}
											onPointerDown={(e: PointerEvent) =>
												dragEnd(e, wall(), end)
											}
										/>
									)}
								</For>
								<span
									class="drawn-plan-label"
									style={toPercent(midpoint(wall().a, wall().b))}
								>
									{formatLength(wallLength(wall()))}
								</span>
							</>
						)}
					</Show>
					<Show when={selectedStair()}>
						{(stair: () => EditStair) => (
							<>
								<For each={stairPath(stair())}>
									{(point: Point, index: () => number) => (
										// biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only handle like the other corner handles; the double click is a shortcut.
										<div
											class="floorplan-handle floorplan-handle-vertex"
											style={toPercent(point)}
											title={t(
												index() === 0
													? 'drawnPlan.stairFoot'
													: index() === stair().turns.length + 1
														? 'drawnPlan.stairHead'
														: 'drawnPlan.stairTurn',
											)}
											onPointerDown={(e: PointerEvent) =>
												dragStairPoint(e, stair(), index())
											}
											onDblClick={() => removeStairTurn(stair(), index())}
										/>
									)}
								</For>
								<For each={['left', 'right'] as const}>
									{(side: 'left' | 'right') => (
										<div
											class="floorplan-handle floorplan-handle-side"
											classList={{
												// The width changes across the side: up and down along a level side.
												'floorplan-handle-side-level': levelSide(
													stairSideEdges(stair())[side],
												),
											}}
											style={toPercent(
												midpoint(...stairSideEdges(stair())[side]),
											)}
											title={t('drawnPlan.stairSide')}
											onPointerDown={(e: PointerEvent) =>
												dragStairSide(e, stair(), side)
											}
										/>
									)}
								</For>
								<span
									class="drawn-plan-label drawn-plan-label-steps"
									classList={{
										'drawn-plan-label-warning': !stairMetrics(stair())
											.comfortable,
									}}
									style={toPercent(stair().b)}
									title={t('drawnPlan.stairStepsHint')}
								>
									{stairStepsLabel(stair())}
								</span>
								<For each={stairEdges(stair())}>
									{(edge: { a: Point; b: Point }) => (
										<span
											class="drawn-plan-label"
											style={toPercent(midpoint(edge.a, edge.b))}
										>
											{formatLength(distance(edge.a, edge.b))}
										</span>
									)}
								</For>
							</>
						)}
					</Show>
					<Show when={selectedSpanDoor()}>
						{(door: () => EditSpanDoor) => (
							<Show when={spanEnds(walls(), door())}>
								{(ends: () => [Point, Point]) => (
									<>
										<For each={['a', 'b'] as const}>
											{(end: 'a' | 'b') => (
												<div
													class="floorplan-handle floorplan-handle-vertex"
													style={toPercent(ends()[end === 'a' ? 0 : 1])}
													title={t('drawnPlan.spanDoorEnd')}
													onPointerDown={(e: PointerEvent) =>
														dragSpanEnd(e, door(), end)
													}
												/>
											)}
										</For>
										<span
											class="drawn-plan-label"
											style={toPercent(midpoint(...ends()))}
										>
											{formatLength(distance(...ends()))}
										</span>
									</>
								)}
							</Show>
						)}
					</Show>
					<Show when={selectedPartition()}>
						{(partition: () => EditPartition) => (
							<>
								<For each={['a', 'b'] as const}>
									{(end: 'a' | 'b') => (
										<div
											class="floorplan-handle floorplan-handle-vertex"
											style={toPercent(partition()[end])}
											title={t('drawnPlan.partitionEnd')}
											onPointerDown={(e: PointerEvent) =>
												dragPartitionEnd(e, partition(), end)
											}
										/>
									)}
								</For>
								<span
									class="drawn-plan-label"
									style={toPercent(midpoint(partition().a, partition().b))}
								>
									{formatLength(distance(partition().a, partition().b))}
								</span>
							</>
						)}
					</Show>
					<Show when={selectedTray()}>
						{(tray: () => EditTray) => (
							<>
								<For each={['a', 'b'] as const}>
									{(end: 'a' | 'b') => (
										<div
											class="floorplan-handle floorplan-handle-vertex"
											style={toPercent(tray()[end])}
											title={t('drawnPlan.trayEnd')}
											onPointerDown={(e: PointerEvent) =>
												dragTrayEnd(e, tray(), end)
											}
										/>
									)}
								</For>
								<span
									class="drawn-plan-label"
									style={toPercent(midpoint(tray().a, tray().b))}
								>
									{formatLength(distance(tray().a, tray().b))}
								</span>
							</>
						)}
					</Show>
					<Show when={selectedDesk()}>
						{(desk: () => EditDesk) => {
							const outline = (): Point[] => deskOutline(desk())
							return (
								<>
									<For each={[0, 1, 2, 3]}>
										{(index: number) => (
											<div
												class="floorplan-handle"
												style={cornerHandle(
													outline()[index] as Point,
													polygonCenter(outline()),
												)}
												title={t('drawnPlan.dragToResize')}
												onPointerDown={(e: PointerEvent) =>
													dragDeskCorner(e, desk(), index)
												}
											/>
										)}
									</For>
									<SizeChip
										width={distance(desk().a, desk().b)}
										depth={desk().depth}
									/>
								</>
							)
						}}
					</Show>
					<Show when={selectedGroup()}>
						{(group: () => EditDeskGroup) => (
							<>
								<For each={[0, 1, 2, 3, 4, 5]}>
									{(corner: number) => (
										<div
											class="floorplan-handle"
											style={cornerHandle(
												groupFrontCorners(group())[corner] as Point,
												group().center,
											)}
											title={t('drawnPlan.groupSize')}
											onPointerDown={(e: PointerEvent) =>
												dragGroupCorner(e, group(), corner)
											}
										/>
									)}
								</For>
								<SizeChip width={group().arm} depth={group().depth} />
							</>
						)}
					</Show>
					<Show when={selectedRoom()}>
						{(room: () => EditRoom) => (
							<For each={room().points}>
								{(point: Point, index: () => number) => (
									// biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only handle like the other corner handles; the double click is a shortcut, Delete removes the room.
									<div
										class="floorplan-handle floorplan-handle-vertex"
										style={toPercent(point)}
										title={t('drawnPlan.roomCorner')}
										onPointerDown={(e: PointerEvent) =>
											dragRoomCorner(e, room(), index())
										}
										onDblClick={() => removeRoomCorner(room(), index())}
									/>
								)}
							</For>
						)}
					</Show>
					<Show
						when={
							draftStairEdge() ??
							draftDesk() ??
							draftTray() ??
							draftPartition() ??
							draftWall() ??
							draftRoomEdge() ??
							draftSpan()
						}
					>
						{(line: () => { a: Point; b: Point }) => (
							<span
								class="drawn-plan-label"
								classList={{ 'drawn-plan-label-typed': typed() !== '' }}
								style={toPercent(midpoint(line().a, line().b))}
							>
								{typed() !== ''
									? t('floorplan.centimeters', { value: typed() })
									: formatLength(distance(line().a, line().b))}
							</span>
						)}
					</Show>
					<For each={spanMarks()}>
						{(point: Point) => (
							<span
								class="floorplan-snap-mark"
								style={toPercent(point)}
								aria-hidden="true"
							/>
						)}
					</For>
					<Show when={snapMark()}>
						{(point: () => Point) => (
							<span
								class="floorplan-snap-mark"
								style={toPercent(point())}
								aria-hidden="true"
							/>
						)}
					</Show>
					<Show when={sequence() !== null}>
						<div class="floorplan-sequence-layer" onPointerDown={placeNext} />
					</Show>
					<Show when={drawsOnSheet()}>
						{/* Covers the sheet so the pointer draws instead of moving what lies below. */}
						{/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only drawing; Enter and Escape end a wall chain from the keyboard. */}
						<div
							class="floorplan-draw-layer"
							classList={{
								'drawn-plan-move-layer': tool() === 'image' || tool() === 'align',
							}}
							onPointerDown={toolPress}
							onPointerMove={toolHover}
							onPointerLeave={() => {
								setHover(null)
								setSpanHover(null)
								setQuickGhost(null)
								setSnapMark(null)
								setGuides([])
							}}
							onDblClick={() => {
								setChain(null)
								if (tool() === 'room') {
									finishRoom()
								}
								if (tool() === 'stairs') {
									finishStair()
								}
							}}
						/>
					</Show>
					<For each={dimensions()}>
						{(line: { a: Point; b: Point }) => (
							<span
								class="drawn-plan-label drawn-plan-label-dimension"
								style={toPercent(midpoint(line.a, line.b))}
							>
								{formatLength(distance(line.a, line.b))}
							</span>
						)}
					</For>
				</DrawnPlanStage>
				{dock()}
			</div>
			<Show when={props.shortcuts}>
				<ShortcutsDialog
					groups={shortcutGroups()}
					on_close={() => props.on_shortcuts(false)}
				/>
			</Show>
			<Show when={askDistance()}>
				<ScaleDistanceDialog
					centimeters={null}
					on_save={saveCalibration}
					on_close={() => {
						setAskDistance(false)
						setCalibration(null)
					}}
				/>
			</Show>
		</div>
	)
}
