import {
	DEFAULT_PARTITION_HEIGHT,
	DEFAULT_TRAY_ELEVATION,
	DEFAULT_WALL_HEIGHT,
} from 'shared/src/schemas'
import { type Accessor, createSignal, type Setter } from 'solid-js'
import {
	along,
	clampPoint,
	DEFAULT_DESK_DEPTH,
	DEFAULT_DESK_GROUP,
	DEFAULT_DESK_LENGTH,
	DEFAULT_PARTITION_THICKNESS,
	DEFAULT_PILLAR_SIDE,
	DEFAULT_STAIR_WIDTH,
	DEFAULT_TRAY_WIDTH,
	DEFAULT_WALL_THICKNESS,
	direction,
	distance,
	type Point,
} from '../drawn_plan_geometry'
import type { Guide } from '../drawn_plan_snap'
import {
	type DockMode,
	type DraggedStair,
	type EditAnchor,
	MIN_WALL,
	type NewDeskGroup,
	type NewPillar,
	type Tool,
} from './model'
import type { PlanDraft } from './state'

export interface ToolSession {
	marquee: Accessor<{ a: Point; b: Point } | null>
	setMarquee: Setter<{ a: Point; b: Point } | null>
	tool: Accessor<Tool>
	thickness: Accessor<number>
	setThickness: Setter<number>
	wallHeight: Accessor<number>
	setWallHeight: Setter<number>
	partitionThickness: Accessor<number>
	setPartitionThickness: Setter<number>
	partitionHeight: Accessor<number>
	setPartitionHeight: Setter<number>
	newPillar: Accessor<NewPillar>
	setNewPillar: Setter<NewPillar>
	trayWidth: Accessor<number>
	setTrayWidth: Setter<number>
	trayElevation: Accessor<number>
	setTrayElevation: Setter<number>
	deskDepth: Accessor<number>
	setDeskDepth: Setter<number>
	newGroup: Accessor<NewDeskGroup>
	setNewGroup: Setter<NewDeskGroup>
	spanStart: Accessor<EditAnchor | null>
	setSpanStart: Setter<EditAnchor | null>
	spanHover: Accessor<EditAnchor | null>
	setSpanHover: Setter<EditAnchor | null>
	chain: Accessor<{ first: Point; last: Point } | null>
	setChain: Setter<{ first: Point; last: Point } | null>
	lineStart: Accessor<Point | null>
	setLineStart: Setter<Point | null>
	stairDraft: Accessor<Point[] | null>
	setStairDraft: Setter<Point[] | null>
	stairWidth: Accessor<number>
	setStairWidth: Setter<number>
	stairPress: Accessor<{ start: Point; plan: DraggedStair | null } | null>
	setStairPress: Setter<{ start: Point; plan: DraggedStair | null } | null>
	typed: Accessor<string>
	setTyped: Setter<string>
	quickGhost: Accessor<{ a: Point; b: Point } | null>
	setQuickGhost: Setter<{ a: Point; b: Point } | null>
	deskLength: Accessor<number>
	setDeskLength: Setter<number>
	roomDraft: Accessor<Point[] | null>
	setRoomDraft: Setter<Point[] | null>
	fillAt: Accessor<Point | null>
	setFillAt: Setter<Point | null>
	hover: Accessor<Point | null>
	setHover: Setter<Point | null>
	pointer: Accessor<Point | null>
	setPointer: Setter<Point | null>
	snapMark: Accessor<Point | null>
	setSnapMark: Setter<Point | null>
	guides: Accessor<Guide[]>
	setGuides: Setter<Guide[]>
	calibration: Accessor<{ a: Point; b: Point | null } | null>
	setCalibration: Setter<{ a: Point; b: Point | null } | null>
	askDistance: Accessor<boolean>
	setAskDistance: Setter<boolean>
	search: Accessor<string>
	setSearch: Setter<string>
	mode: Accessor<DockMode>
	setMode: Setter<DockMode>
	dragged: Accessor<string | null>
	setDragged: Setter<string | null>
	sequence: Accessor<number | null>
	setSequence: Setter<number | null>
	stage: Accessor<HTMLDivElement | undefined>
	setStage: Setter<HTMLDivElement | undefined>
	hoveredRoom: Accessor<string | null>
	setHoveredRoom: Setter<string | null>
	setTool: (next: Tool) => void
	drawFrom: () => Point | null
	typedLength: () => number | null
	drawEnd: () => Point | null
}

export function createToolSession(deps: { draft: PlanDraft }): ToolSession {
	const { setSelected, sheet } = deps.draft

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
	const [search, setSearch] = createSignal('')
	const [mode, setMode] = createSignal<DockMode>('build')
	const [dragged, setDragged] = createSignal<string | null>(null)
	const [sequence, setSequence] = createSignal<number | null>(null)
	const [stage, setStage] = createSignal<HTMLDivElement>()
	/** Key of the room whose label the pointer is over. */
	const [hoveredRoom, setHoveredRoom] = createSignal<string | null>(null)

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

	return {
		marquee,
		setMarquee,
		tool,
		thickness,
		setThickness,
		wallHeight,
		setWallHeight,
		partitionThickness,
		setPartitionThickness,
		partitionHeight,
		setPartitionHeight,
		newPillar,
		setNewPillar,
		trayWidth,
		setTrayWidth,
		trayElevation,
		setTrayElevation,
		deskDepth,
		setDeskDepth,
		newGroup,
		setNewGroup,
		spanStart,
		setSpanStart,
		spanHover,
		setSpanHover,
		chain,
		setChain,
		lineStart,
		setLineStart,
		stairDraft,
		setStairDraft,
		stairWidth,
		setStairWidth,
		stairPress,
		setStairPress,
		typed,
		setTyped,
		quickGhost,
		setQuickGhost,
		deskLength,
		setDeskLength,
		roomDraft,
		setRoomDraft,
		fillAt,
		setFillAt,
		hover,
		setHover,
		pointer,
		setPointer,
		snapMark,
		setSnapMark,
		guides,
		setGuides,
		calibration,
		setCalibration,
		askDistance,
		setAskDistance,
		search,
		setSearch,
		mode,
		setMode,
		dragged,
		setDragged,
		sequence,
		setSequence,
		stage,
		setStage,
		hoveredRoom,
		setHoveredRoom,
		setTool,
		drawFrom,
		typedLength,
		drawEnd,
	}
}
