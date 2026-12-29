import { MAX_DESK_DEPTH, MIN_DESK_DEPTH, wallAnchorPoint } from 'shared/src/schemas'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import {
	along,
	deskGroupFront,
	deskOutline,
	direction,
	distance,
	movedLanding,
	movedStair,
	movedStairEnd,
	type Point,
	pathStair,
	projectOnSegment,
	roundTo,
	stairPath,
	stairShape,
	wallLength,
	widenedStair,
} from '../drawn_plan_geometry'
import { layerVisible } from '../drawn_plan_panels'
import { roomAt } from '../drawn_plan_rooms'
import { ringEdges } from '../drawn_plan_snap'
import type { PlanEdits } from './edits'
import type { ItemOps } from './items'
import {
	clampTo,
	DRAG_PX,
	depthRange,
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
	groupFrontCorners,
	keyOf,
	MAX_DESK_LENGTH,
	MIN_WALL,
	movedRunEnds,
	nearestGroupDesk,
	resized,
	roundPoint,
	runEndsAt,
	type Selected,
	SNAP_STEP,
	scaledGroup,
	slidSpanDoor,
	spanEnds,
	spanFits,
	transformed,
} from './model'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export interface PlanDrags {
	startMarquee: (e: PointerEvent) => void
	dragEnd: (e: PointerEvent, wall: EditWall, end: 'a' | 'b') => void
	pressWall: (e: PointerEvent, key: string) => void
	pressOpening: (e: PointerEvent, key: string) => void
	spanAnchorAt: (
		e: { altKey: boolean },
		raw: Point,
		exclude: number | null,
		from: Point | null,
	) => EditAnchor | null
	pressSpanDoor: (e: PointerEvent, key: string) => void
	dragSpanEnd: (e: PointerEvent, door: EditSpanDoor, end: 'a' | 'b') => void
	pressPillar: (e: PointerEvent, key: string) => void
	pressPartition: (e: PointerEvent, key: string) => void
	dragPartitionEnd: (e: PointerEvent, partition: EditPartition, end: 'a' | 'b') => void
	pressStair: (e: PointerEvent, key: string) => void
	dragStairPoint: (e: PointerEvent, stair: EditStair, index: number) => void
	dragStairSide: (e: PointerEvent, stair: EditStair, side: 'left' | 'right') => void
	pressTray: (e: PointerEvent, key: string) => void
	dragTrayEnd: (e: PointerEvent, tray: EditTray, end: 'a' | 'b') => void
	pressDesk: (e: PointerEvent, key: string) => void
	dragDeskCorner: (e: PointerEvent, desk: EditDesk, index: number) => void
	pressDeskGroup: (e: PointerEvent, key: string) => void
	dragGroupCorner: (e: PointerEvent, group: EditDeskGroup, corner: number) => void
	pressRoom: (e: PointerEvent, key: string) => void
	dragRoomCorner: (e: PointerEvent, room: EditRoom, index: number) => void
	dragMarker: (e: PointerEvent, placement: FloorplanDrawingPlacementJson) => void
	dragReference: (e: PointerEvent) => void
	dragUnderlay: (e: PointerEvent) => void
}

export function createDrags(deps: {
	draft: PlanDraft
	session: ToolSession
	snaps: Snapping
	geometry: SelectionGeometry
	edits: PlanEdits
	itemOps: ItemOps
}): PlanDrags {
	const {
		checkpoint,
		setDragging,
		setSelection,
		selectedKeys,
		multiple,
		selection,
		snapshot,
		setSelected,
		rooms,
		walls,
		openings,
		spanDoors,
		pillars,
		partitions,
		setPartitions,
		stairs,
		trays,
		setTrays,
		desks,
		deskGroups,
		selected,
		setGroupDeskPick,
		reference,
		setReference,
		sheetOffset,
		setSheetOffset,
		resetDragStart,
	} = deps.draft
	const { setSnapMark, setGuides, setMarquee, tool } = deps.session
	const {
		stagePoint,
		itemsTargets,
		keepOnSheet,
		snapMove,
		snapCorner,
		wallTargets,
		snapping,
		snapRange,
		objectTargets,
		pillarCenter,
		partitionTargets,
		snapTo,
		trayTargets,
		groupCenter,
		allObjectTargets,
		markerTargets,
		snapMount,
		snapAxis,
	} = deps.snaps
	const { itemsOutline, selectionOutline } = deps.geometry
	const {
		jointAt,
		moveEnds,
		patchOpening,
		clampOffset,
		patchSpanDoor,
		patchPillar,
		patchStair,
		stairOnSheet,
		reshapeStair,
		patchDesk,
		patchDeskGroup,
		patchRoom,
		patchPlacement,
	} = deps.edits
	const { setItems, itemsIn } = deps.itemOps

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
			resetDragStart()
			setSnapMark(null)
			setGuides([])
			end?.()
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
		window.addEventListener('pointercancel', onUp)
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

	return {
		startMarquee,
		dragEnd,
		pressWall,
		pressOpening,
		spanAnchorAt,
		pressSpanDoor,
		dragSpanEnd,
		pressPillar,
		pressPartition,
		dragPartitionEnd,
		pressStair,
		dragStairPoint,
		dragStairSide,
		pressTray,
		dragTrayEnd,
		pressDesk,
		dragDeskCorner,
		pressDeskGroup,
		dragGroupCorner,
		pressRoom,
		dragRoomCorner,
		dragMarker,
		dragReference,
		dragUnderlay,
	}
}
