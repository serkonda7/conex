import { MIN_OPENING_WIDTH } from 'shared/src/schemas'
import { type Accessor, createMemo } from 'solid-js'
import type { FloorplanStair } from '../../api/floorplan_drawings'
import {
	DEFAULT_OPENING_WIDTH,
	type DeskGroupShape,
	distance,
	type OpeningShape,
	openingShape,
	type PillarShapeOf,
	type Point,
	wallLength,
} from '../drawn_plan_geometry'
import type { PlanEdits } from './edits'
import { type EditAnchor, isOpeningKind, MIN_WALL, spanEnds, spanFits } from './model'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'
import type { PlanTools } from './tools'

export interface PlanPreviews {
	ghostOpening: Accessor<OpeningShape | null>
	draftSpan: Accessor<{ a: Point; b: Point; fits: boolean } | null>
	spanMarks: Accessor<Point[]>
	draftWall: () => { a: Point; b: Point } | null
	draftTray: () => { a: Point; b: Point } | null
	draftPartition: () => { a: Point; b: Point } | null
	draftPillar: () => PillarShapeOf | null
	draftDesk: () => { a: Point; b: Point } | null
	draftStair: () => FloorplanStair | null
	draftStairEdge: () => { a: Point; b: Point } | null
	draftGroup: () => DeskGroupShape | null
	draftRoom: () => Point[] | null
	fillGhost: Accessor<Point[] | null>
	draftRoomEdge: () => { a: Point; b: Point } | null
	calibrationLine: () => { a: Point; b: Point } | null
}

export function createPreviews(deps: {
	draft: PlanDraft
	session: ToolSession
	snaps: Snapping
	edits: PlanEdits
	tools: PlanTools
}): PlanPreviews {
	const { walls } = deps.draft
	const {
		tool,
		hover,
		spanStart,
		spanHover,
		chain,
		drawEnd,
		newPillar,
		lineStart,
		stairPress,
		stairDraft,
		drawFrom,
		newGroup,
		roomDraft,
		fillAt,
		calibration,
	} = deps.session
	const { wallAt } = deps.snaps
	const { clampOffset, newStair, fillRoom } = deps.edits
	const { draggedOpening } = deps.tools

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

	/** The desk group the tool would put under the pointer. */
	const draftGroup = (): DeskGroupShape | null => {
		const at = hover()
		return at && tool() === 'deskGroup' ? { ...newGroup(), center: at } : null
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

	const calibrationLine = (): { a: Point; b: Point } | null => {
		const current = calibration()
		const b = current?.b ?? hover()
		return current && b ? { a: current.a, b } : null
	}

	return {
		ghostOpening,
		draftSpan,
		spanMarks,
		draftWall,
		draftTray,
		draftPartition,
		draftPillar,
		draftDesk,
		draftStair,
		draftStairEdge,
		draftGroup,
		draftRoom,
		fillGhost,
		draftRoomEdge,
		calibrationLine,
	}
}
