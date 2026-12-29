import {
	IconArrowsMove,
	IconColorPicker,
	type IconDoor,
	IconHammer,
	IconHandMove,
	IconHandStop,
	IconPointer,
	IconRulerMeasure,
} from '@tabler/icons-solidjs'
import { MAX_ROOM_POINTS, MAX_STAIR_TURNS, type OpeningKind } from 'shared/src/schemas'
import type { FloorplanCandidateJson } from '../../api/floorplan_drawings'
import type { MessageKey } from '../../i18n'
import {
	along,
	clampPoint,
	constrainAngle,
	deskOutline,
	direction,
	distance,
	type Point,
	projectOnSegment,
	samePoint,
	stairShape,
} from '../drawn_plan_geometry'
import { ringEdges } from '../drawn_plan_snap'
import { candidateKey } from '../floorplan_palette'
import { catalogMode, DRAW_TOOLS } from './catalog'
import type { PlanData } from './data'
import type { PlanDrags } from './drags'
import type { PlanEdits } from './edits'
import type { ItemOps } from './items'
import {
	DRAG_PX,
	type DraggedStair,
	type EditAnchor,
	type EditWall,
	isOpeningKind,
	itemOfKey,
	MIN_WALL,
	type Selected,
	spanEnds,
	type Tool,
} from './model'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export interface PlanTools {
	placeNext: (e: PointerEvent) => void
	draggedOpening: () => OpeningKind | null
	onDrop: (e: DragEvent) => void
	placePoint: (at: Point) => void
	toolPress: (e: PointerEvent) => void
	toolHover: (e: PointerEvent) => void
	drawsOnSheet: () => boolean
	railPress: (e: PointerEvent, key: string) => boolean
	withRailTool: (
		press: (e: PointerEvent, key: string) => void,
	) => (e: PointerEvent, key: string) => void
	toolUi: () => { icon: typeof IconDoor; label: MessageKey }
}

export function createTools(deps: {
	draft: PlanDraft
	session: ToolSession
	data: PlanData
	snaps: Snapping
	edits: PlanEdits
	itemOps: ItemOps
	drags: PlanDrags
}): PlanTools {
	const {
		walls,
		checkpoint,
		sheet,
		openings,
		pillars,
		partitions,
		stairs,
		trays,
		desks,
		deskGroups,
		setSelection,
	} = deps.draft
	const {
		setStairPress,
		stairPress,
		setSnapMark,
		setGuides,
		sequence,
		setSequence,
		dragged,
		setDragged,
		setHover,
		setTyped,
		tool,
		chain,
		setChain,
		stairDraft,
		setStairDraft,
		roomDraft,
		setRoomDraft,
		deskLength,
		deskDepth,
		setQuickGhost,
		setLineStart,
		setSpanStart,
		setSpanHover,
		spanHover,
		newPillar,
		drawFrom,
		newGroup,
		setFillAt,
		calibration,
		setCalibration,
		setAskDistance,
		spanStart,
		lineStart,
		setMode,
		setThickness,
		setWallHeight,
		setNewPillar,
		setPartitionThickness,
		setPartitionHeight,
		setStairWidth,
		setTrayWidth,
		setTrayElevation,
		setDeskLength,
		setDeskDepth,
		setNewGroup,
		setTool,
	} = deps.session
	const { candidates, placed } = deps.data
	const {
		allObjectTargets,
		snapTo,
		stagePoint,
		keepOnSheet,
		snapMove,
		snapping,
		faces,
		snapCorner,
		allPartitionTargets,
		pillarCenter,
		groupCenter,
		allTrayTargets,
	} = deps.snaps
	const {
		newStair,
		addStair,
		addPlacement,
		addOpening,
		addWall,
		addPartition,
		addTray,
		finishStair,
		finishRoom,
		addDesk,
		addSpanDoor,
		addPillar,
		addDeskGroup,
		fillsRoom,
		fillRoom,
		addRoom,
	} = deps.edits
	const { deleteSelected } = deps.itemOps
	const { spanAnchorAt, dragReference, dragUnderlay } = deps.drags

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

	return {
		placeNext,
		draggedOpening,
		onDrop,
		placePoint,
		toolPress,
		toolHover,
		drawsOnSheet,
		railPress,
		withRailTool,
		toolUi,
	}
}
