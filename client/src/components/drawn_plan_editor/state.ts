import { type Accessor, batch, createMemo, createSignal, type Setter } from 'solid-js'
import type {
	FloorplanDesk,
	FloorplanDeskGroup,
	FloorplanDrawingJson,
	FloorplanDrawingPlacementJson,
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
import { type Point, wallMountAt } from '../drawn_plan_geometry'
import { followWalls } from '../drawn_plan_rooms'
import type { Sheet, StageReference } from '../drawn_plan_stage'
import {
	type DrawnPlanEditorProps,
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
	itemLists,
	keyOf,
	MAX_UNDO,
	ON_FACE,
	type Selected,
	type Snapshot,
	toPut,
} from './model'

export interface PlanDraft {
	error: Accessor<string | null>
	setError: Setter<string | null>
	freshId: () => number
	sheet: Accessor<Sheet>
	setSheet: Setter<Sheet>
	reference: Accessor<StageReference | null>
	setReference: Setter<StageReference | null>
	level: () => number | null
	sheetOffset: Accessor<FloorplanOffset>
	setSheetOffset: Setter<FloorplanOffset>
	walls: Accessor<EditWall[]>
	setWallsOnly: Setter<EditWall[]>
	openings: Accessor<EditOpening[]>
	setOpenings: Setter<EditOpening[]>
	spanDoors: Accessor<EditSpanDoor[]>
	setSpanDoors: Setter<EditSpanDoor[]>
	pillars: Accessor<EditPillar[]>
	setPillars: Setter<EditPillar[]>
	partitions: Accessor<EditPartition[]>
	setPartitions: Setter<EditPartition[]>
	stairs: Accessor<EditStair[]>
	setStairs: Setter<EditStair[]>
	trays: Accessor<EditTray[]>
	setTrays: Setter<EditTray[]>
	desks: Accessor<EditDesk[]>
	setDesks: Setter<EditDesk[]>
	deskGroups: Accessor<EditDeskGroup[]>
	setDeskGroups: Setter<EditDeskGroup[]>
	rooms: Accessor<EditRoom[]>
	setRooms: Setter<EditRoom[]>
	setWalls: (update: (all: EditWall[]) => EditWall[]) => void
	placements: Accessor<FloorplanDrawingPlacementJson[]>
	setPlacements: Setter<FloorplanDrawingPlacementJson[]>
	selection: Accessor<Selected[]>
	setSelection: Setter<Selected[]>
	selected: Accessor<Selected | null>
	setSelected: (next: Selected | null) => void
	selectedKeys: Accessor<Set<string>>
	setGroupDeskPick: Setter<{ key: string; index: number } | null>
	pickedDesk: Accessor<{ index: number } | null>
	stageSelectedKeys: Accessor<Set<string>>
	multiple: () => boolean
	dragging: Accessor<boolean>
	setDragging: Setter<boolean>
	undoStack: Accessor<Snapshot[]>
	redoStack: Accessor<Snapshot[]>
	snapshot: () => Snapshot
	setBaseline: Setter<string>
	dirty: Accessor<boolean>
	selectedWall: Accessor<EditWall | undefined>
	selectedOpening: Accessor<EditOpening | undefined>
	selectedDoor: Accessor<EditOpening | undefined>
	selectedSpanDoor: Accessor<EditSpanDoor | undefined>
	selectedPillar: Accessor<EditPillar | undefined>
	selectedPartition: Accessor<EditPartition | undefined>
	selectedStair: Accessor<EditStair | undefined>
	selectedTray: Accessor<EditTray | undefined>
	selectedDesk: Accessor<EditDesk | undefined>
	selectedGroup: Accessor<EditDeskGroup | undefined>
	selectedRoom: Accessor<EditRoom | undefined>
	selectedMarker: Accessor<FloorplanDrawingPlacementJson | undefined>
	mountedFace: Accessor<[Point, Point] | null>
	checkpoint: () => void
	/** Replaces the whole draft; call `checkpoint` first to keep it undoable. */
	restore: (state: Snapshot) => void
	undo: () => void
	redo: () => void
	/** Ends a drag's record of the walls and rooms it found. */
	resetDragStart: () => void
}

/** The parts of a plan the editor works on. */
export type PlanContent = Pick<
	FloorplanDrawingJson,
	| 'width'
	| 'height'
	| 'reference'
	| 'offset'
	| 'walls'
	| 'openings'
	| 'span_doors'
	| 'pillars'
	| 'partitions'
	| 'stairs'
	| 'trays'
	| 'desks'
	| 'desk_groups'
	| 'rooms'
	| 'placements'
>

/** `plan` as editor state: items get ids, openings point at their wall's id. */
export function toSnapshot(plan: PlanContent): Snapshot {
	const numbered = <T>(items: T[]): (T & { id: number })[] =>
		items.map((item: T, i: number) => ({ ...item, id: i + 1 }))
	return {
		sheet: { width: plan.width, height: plan.height },
		reference: plan.reference,
		offset: plan.offset,
		walls: numbered<FloorplanWall>(plan.walls),
		openings: plan.openings.map(({ wall, ...opening }: FloorplanOpening, i: number) => ({
			...opening,
			id: i + 1,
			wall_id: wall + 1,
		})),
		spanDoors: plan.span_doors.map((door: FloorplanSpanDoor, i: number) => ({
			...door,
			id: i + 1,
			a: { wall_id: door.a.wall + 1, offset: door.a.offset },
			b: { wall_id: door.b.wall + 1, offset: door.b.offset },
		})),
		pillars: numbered<FloorplanPillar>(plan.pillars),
		partitions: numbered<FloorplanPartition>(plan.partitions),
		stairs: numbered<FloorplanStair>(plan.stairs),
		trays: numbered<FloorplanTray>(plan.trays),
		desks: numbered<FloorplanDesk>(plan.desks),
		deskGroups: numbered<FloorplanDeskGroup>(plan.desk_groups),
		rooms: numbered<FloorplanRoom>(plan.rooms),
		placements: plan.placements,
	}
}

export function createPlanDraft(props: DrawnPlanEditorProps): PlanDraft {
	const [error, setError] = createSignal<string | null>(null)
	// Items added in the editor get negative ids, which never clash.
	let nextId = -1
	const freshId = (): number => nextId--

	const initial = toSnapshot(props.drawing)
	const [sheet, setSheet] = createSignal<Sheet>(initial.sheet)
	const [reference, setReference] = createSignal<StageReference | null>(initial.reference)
	/** Storey of the owning location, set on the location. */
	const level = (): number | null => props.drawing.level
	const [sheetOffset, setSheetOffset] = createSignal<FloorplanOffset>(initial.offset)
	const [walls, setWallsOnly] = createSignal<EditWall[]>(initial.walls)
	const [openings, setOpenings] = createSignal<EditOpening[]>(initial.openings)
	const [spanDoors, setSpanDoors] = createSignal<EditSpanDoor[]>(initial.spanDoors)
	const [pillars, setPillars] = createSignal<EditPillar[]>(initial.pillars)
	const [partitions, setPartitions] = createSignal<EditPartition[]>(initial.partitions)
	const [stairs, setStairs] = createSignal<EditStair[]>(initial.stairs)
	const [trays, setTrays] = createSignal<EditTray[]>(initial.trays)
	const [desks, setDesks] = createSignal<EditDesk[]>(initial.desks)
	const [deskGroups, setDeskGroups] = createSignal<EditDeskGroup[]>(initial.deskGroups)
	const [rooms, setRooms] = createSignal<EditRoom[]>(initial.rooms)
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
		initial.placements,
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
	/** True while an object or handle is dragged; hides the selection's actions. */
	const [dragging, setDragging] = createSignal(false)
	const [undoStack, setUndoStack] = createSignal<Snapshot[]>([])
	const [redoStack, setRedoStack] = createSignal<Snapshot[]>([])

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
	const selectedSpanDoor = createMemo(() => {
		const current = selected()
		return current?.kind === 'spanDoor'
			? spanDoors().find((door: EditSpanDoor) => door.id === current.id)
			: undefined
	})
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

	const selectedStair = createMemo(() => {
		const current = selected()
		return current?.kind === 'stair'
			? stairs().find((stair: EditStair) => stair.id === current.id)
			: undefined
	})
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

	function resetDragStart(): void {
		dragStart = null
	}

	return {
		error,
		setError,
		freshId,
		sheet,
		setSheet,
		reference,
		setReference,
		level,
		sheetOffset,
		setSheetOffset,
		walls,
		setWallsOnly,
		openings,
		setOpenings,
		spanDoors,
		setSpanDoors,
		pillars,
		setPillars,
		partitions,
		setPartitions,
		stairs,
		setStairs,
		trays,
		setTrays,
		desks,
		setDesks,
		deskGroups,
		setDeskGroups,
		rooms,
		setRooms,
		setWalls,
		placements,
		setPlacements,
		selection,
		setSelection,
		selected,
		setSelected,
		selectedKeys,
		setGroupDeskPick,
		pickedDesk,
		stageSelectedKeys,
		multiple,
		dragging,
		setDragging,
		undoStack,
		redoStack,
		snapshot,
		setBaseline,
		dirty,
		selectedWall,
		selectedOpening,
		selectedDoor,
		selectedSpanDoor,
		selectedPillar,
		selectedPartition,
		selectedStair,
		selectedTray,
		selectedDesk,
		selectedGroup,
		selectedRoom,
		selectedMarker,
		mountedFace,
		checkpoint,
		restore,
		undo,
		redo,
		resetDragStart,
	}
}
