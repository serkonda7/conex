import { type Accessor, createMemo } from 'solid-js'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import {
	clampPoint,
	deskGroupCorners,
	deskGroupEdges,
	deskOutline,
	distance,
	type Point,
	partitionOutline,
	pillarCorners,
	pillarEdges,
	pillarOutline,
	polygonCenter,
	projectOnSegment,
	roundTo,
	SAME_JOINT,
	stairShape,
	wallFaceTargets,
	wallMountAt,
} from '../drawn_plan_geometry'
import {
	type Box,
	boxOf,
	ringEdges,
	type SnapTargets,
	snapEnabled,
	snapPoint,
	snapShift,
} from '../drawn_plan_snap'
import {
	type UnderlayTargets,
	underlaySnapEnabled,
	underlayTargets,
	withTargets,
} from '../drawn_plan_stack'
import { type DeskSeat, pxPerCm } from '../drawn_plan_stage'
import {
	type DrawnPlanEditorProps,
	type EditDesk,
	type EditDeskGroup,
	type EditPartition,
	type EditPillar,
	type EditRoom,
	type EditStair,
	type EditTray,
	type EditWall,
	type NewDeskGroup,
	type NewPillar,
	type ObjectOutline,
	SNAP_PX,
	SNAP_STEP,
} from './model'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'
import type { StageView } from './view'

export interface Snapping {
	stagePoint: (e: { clientX: number; clientY: number }) => Point
	snapRange: () => number
	snapping: (e: { altKey: boolean }) => boolean
	snapAxis: (value: number) => number
	wallTargets: (exclude?: Set<number>) => SnapTargets
	faces: Accessor<{ points: Point[]; faces: [Point, Point][] }>
	objectTargets: (exclude?: Set<string>) => SnapTargets
	trayTargets: (exclude?: Set<number>) => SnapTargets
	partitionTargets: (exclude?: Set<number>) => SnapTargets
	allObjectTargets: Accessor<SnapTargets>
	allTrayTargets: Accessor<SnapTargets>
	allPartitionTargets: Accessor<SnapTargets>
	markerTargets: (exclude: number) => SnapTargets
	snapTo: (
		e: { altKey: boolean; shiftKey: boolean },
		raw: Point,
		from: Point | null,
		targets: SnapTargets,
	) => Point
	snapCorner: (
		e: { altKey: boolean; shiftKey: boolean },
		raw: Point,
		from: Point | null,
		exclude?: Set<number>,
	) => Point
	snapMove: (
		e: { altKey: boolean },
		corners: Point[],
		edges: [Point, Point][],
		delta: Point,
		targets: SnapTargets,
	) => Point
	keepOnSheet: (points: Point[], delta: Point) => Point
	wallAt: (at: Point) => { wall: EditWall; offset: number } | null
	itemsTargets: (keys: Set<string>) => SnapTargets
	pillarCenter: (
		e: { altKey: boolean },
		shape: NewPillar,
		raw: Point,
		targets: SnapTargets,
	) => Point
	groupCenter: (
		e: { altKey: boolean },
		shape: NewDeskGroup,
		raw: Point,
		targets: SnapTargets,
	) => Point
	snapMount: (
		e: { altKey: boolean },
		raw: Point,
		marker: Pick<FloorplanDrawingPlacementJson, 'port' | 'device_id'>,
	) => { at: Point; elevation: number | null } | null
}

export function createSnapping(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	view: StageView
}): Snapping {
	const { props } = deps
	const zoom = deps.props.zoom
	const {
		sheet,
		walls,
		sheetOffset,
		pillars,
		partitions,
		stairs,
		desks,
		deskGroups,
		rooms,
		trays,
		placements,
	} = deps.draft
	const { stage, setSnapMark, setGuides } = deps.session
	const { seats } = deps.view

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

	return {
		stagePoint,
		snapRange,
		snapping,
		snapAxis,
		wallTargets,
		faces,
		objectTargets,
		trayTargets,
		partitionTargets,
		allObjectTargets,
		allTrayTargets,
		allPartitionTargets,
		markerTargets,
		snapTo,
		snapCorner,
		snapMove,
		keepOnSheet,
		wallAt,
		itemsTargets,
		pillarCenter,
		groupCenter,
		snapMount,
	}
}
