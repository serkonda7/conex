/**
 * Geometry of drawn floor plans: all lengths and coordinates are
 * centimeters on the sheet, x to the right and y down.
 *
 * A wall is a centered strip along its line. It is drawn as pieces between
 * its doors and windows; at its own ends a piece reaches half the thickness
 * past the end (like a square line cap), so walls meeting at a corner close
 * it without a notch.
 *
 * Stairs are a strip `width` wide along the line from their foot `a` through
 * their turns to their head `b`, mitered at each turn. Each turn is a
 * landing that fills the corner; the flights between the foot, the landings
 * and the head are divided into treads, and an arrow points up along the
 * line. A cable tray and
 * a room divider are strips like a wall. A pillar is a rectangle or an
 * ellipse around its center, turned by its rotation. A desk stands on its back edge `a`–`b` and reaches
 * `depth` to the left of it. A desk group is three desks around a center,
 * 120° apart, split by dividers; each desk's sides leave the outer ends of
 * its dividers at a right angle, and its front edge curves in.
 */
import {
	defaultStairRise,
	deskGroupFrontHalf,
	type FloorplanDesk,
	type FloorplanDeskGroup,
	type FloorplanOpening,
	type FloorplanPartition,
	type FloorplanPillar,
	type FloorplanSpanDoor,
	type FloorplanStair,
	type FloorplanWall,
	MAX_STAIR_STEPS,
	MAX_STAIR_WIDTH,
	MIN_STAIR_STEPS,
	MIN_STAIR_WIDTH,
	type OpeningKind,
	wallAnchorPoint,
} from 'shared/src/schemas'

export type Point = [number, number]

/*
 * Defaults of new elements follow common German building practice.
 */

/** Default thickness of a new wall, cm: an 11.5 cm interior masonry wall. */
export const DEFAULT_WALL_THICKNESS = 11.5

/**
 * Default width of a new door, sliding door and window, cm: the rough
 * openings (Rohbaurichtmaß) of a standard door (DIN 18101, 885 mm) and a
 * wide one (1010 mm), and a window on the eighth-meter grid (1135 mm).
 */
export const DEFAULT_OPENING_WIDTH: Record<OpeningKind, number> = {
	door: 88.5,
	sliding_door: 101,
	window: 113.5,
}

/** Default width of new stairs, cm: the usual clear width (DIN 18065). */
export const DEFAULT_STAIR_WIDTH = 100

/** Default side of a new pillar, cm: a 30 × 30 cm reinforced concrete column. */
export const DEFAULT_PILLAR_SIDE = 30

/** Default thickness of a new room divider, cm: an office partition screen. */
export const DEFAULT_PARTITION_THICKNESS = 5

/** Straight pieces a round pillar is drawn with. */
const PILLAR_SEGMENTS = 32

/** Default width of a new cable tray, cm: a 300 mm tray. */
export const DEFAULT_TRAY_WIDTH = 30

/** Default length of a desk put down with one click, cm: a 160 × 80 cm desk (ASR A1.2). */
export const DEFAULT_DESK_LENGTH = 160

/** Default depth of a new desk, cm. */
export const DEFAULT_DESK_DEPTH = 80

/** Divider length, depth (center to front corners) and front curve of a new desk group, cm. */
export const DEFAULT_DESK_GROUP = { arm: 118, depth: 126, curve: 18 } as const

/** Desks in a desk group. */
export const DESK_GROUP_DESKS = [0, 1, 2] as const

/** Straight pieces a desk group's curved front edge is drawn with. */
const ARC_SEGMENTS = 16

/** Usual depth of one tread, cm (17/29 stairs, DIN 18065): new stairs get as many steps as fit. */
export const TREAD_DEPTH = 29

/** Thickness of a sliding door's panel drawn beside its wall, cm. */
const PANEL_THICKNESS = 4

/** How far a sliding door's arrow between walls runs beside its track, cm. */
const SPAN_ARROW_OFFSET = 12

/** Endpoints closer than this (cm) count as the same joint. */
export const SAME_JOINT = 0.5

export function distance(a: Point, b: Point): number {
	return Math.hypot(b[0] - a[0], b[1] - a[1])
}

export function samePoint(a: Point, b: Point): boolean {
	return distance(a, b) < SAME_JOINT
}

/** Unit vector from `a` to `b`; `[1, 0]` for a zero-length segment. */
export function direction(a: Point, b: Point): Point {
	const length = distance(a, b)
	return length === 0 ? [1, 0] : [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
}

/** `p` moved `by` along unit vector `u`. */
export function along(p: Point, u: Point, by: number): Point {
	return [p[0] + u[0] * by, p[1] + u[1] * by]
}

/** Left normal of unit vector `u`, seen from the segment's start on screen (y down). */
function leftNormal(u: Point): Point {
	return [u[1], -u[0]]
}

/** Nearest point of segment `a`–`b` to `p`, with its distance from `a` along the segment. */
export function projectOnSegment(
	p: Point,
	a: Point,
	b: Point,
): { point: Point; offset: number; distance: number } {
	const length = distance(a, b)
	if (length === 0) {
		return { point: a, offset: 0, distance: distance(p, a) }
	}
	const u = direction(a, b)
	const offset = Math.min(length, Math.max(0, (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]))
	const point = along(a, u, offset)
	return { point, offset, distance: distance(p, point) }
}

/** Corners of the strip of thickness `thickness` along `a`–`b`, from `from` to `to` cm. */
function strip(a: Point, b: Point, thickness: number, from: number, to: number): Point[] {
	const u = direction(a, b)
	const n = leftNormal(u)
	const half = thickness / 2
	const p0 = along(a, u, from)
	const p1 = along(a, u, to)
	return [along(p0, n, half), along(p1, n, half), along(p1, n, -half), along(p0, n, -half)]
}

/** Corners of a desk: back edge `a`, `b`, then the front edge. */
export function deskOutline(desk: Pick<FloorplanDesk, 'a' | 'b' | 'depth'>): Point[] {
	const n = leftNormal(direction(desk.a, desk.b))
	return [desk.a, desk.b, along(desk.b, n, desk.depth), along(desk.a, n, desk.depth)]
}

/** What places and sizes a pillar. */
export type PillarShapeOf = Pick<
	FloorplanPillar,
	'center' | 'shape' | 'width' | 'depth' | 'rotation'
>

/** `p` of a pillar's own frame (x along its width, y along its depth) on the sheet. */
function pillarPoint(pillar: PillarShapeOf, x: number, y: number): Point {
	const u = heading(pillar.rotation)
	const v: Point = [-u[1], u[0]]
	return [pillar.center[0] + u[0] * x + v[0] * y, pillar.center[1] + u[1] * x + v[1] * y]
}

/** Outline of a pillar: its four corners, or a round one's circumference in straight pieces. */
export function pillarOutline(pillar: PillarShapeOf): Point[] {
	const [w, d] = [pillar.width / 2, pillar.depth / 2]
	if (pillar.shape === 'round') {
		return Array.from({ length: PILLAR_SEGMENTS }, (_, i): Point => {
			const angle = (2 * Math.PI * i) / PILLAR_SEGMENTS
			return pillarPoint(pillar, w * Math.cos(angle), d * Math.sin(angle))
		})
	}
	return [
		pillarPoint(pillar, -w, -d),
		pillarPoint(pillar, w, -d),
		pillarPoint(pillar, w, d),
		pillarPoint(pillar, -w, d),
	]
}

/**
 * The points of a pillar other things snap to and it snaps with: a
 * rectangle's corners, a round pillar's center and the ends of its axes.
 */
export function pillarCorners(pillar: PillarShapeOf): Point[] {
	if (pillar.shape === 'rect') {
		return pillarOutline(pillar)
	}
	const [w, d] = [pillar.width / 2, pillar.depth / 2]
	return [
		pillar.center,
		pillarPoint(pillar, w, 0),
		pillarPoint(pillar, 0, d),
		pillarPoint(pillar, -w, 0),
		pillarPoint(pillar, 0, -d),
	]
}

/** The straight edges of a pillar: a rectangle's sides, none of a round one. */
export function pillarEdges(pillar: PillarShapeOf): [Point, Point][] {
	if (pillar.shape === 'round') {
		return []
	}
	const corners = pillarOutline(pillar)
	return corners.map((p: Point, i: number): [Point, Point] => [
		p,
		corners[(i + 1) % corners.length] as Point,
	])
}

/** Outline of a room divider: a strip reaching half its thickness past its ends, like a wall. */
export function partitionOutline(
	partition: Pick<FloorplanPartition, 'a' | 'b' | 'thickness'>,
): Point[] {
	const half = partition.thickness / 2
	return strip(
		partition.a,
		partition.b,
		partition.thickness,
		-half,
		distance(partition.a, partition.b) + half,
	)
}

/** The shape of a desk group, without its links. */
export type DeskGroupShape = Pick<
	FloorplanDeskGroup,
	'center' | 'rotation' | 'arm' | 'depth' | 'curve'
>

/** Unit vector `degrees` clockwise from the x axis on screen (y down). */
function heading(degrees: number): Point {
	const radians = (degrees * Math.PI) / 180
	return [Math.cos(radians), Math.sin(radians)]
}

/** Direction desk `index` of a group faces, degrees: the first one down at rotation 0. */
function deskFacing(group: DeskGroupShape, index: number): number {
	return group.rotation + 90 + 120 * index
}

/** Outer ends of a desk group's three dividers, the first one up at rotation 0. */
export function deskGroupArms(group: DeskGroupShape): Point[] {
	return DESK_GROUP_DESKS.map((index: number) =>
		along(group.center, heading(deskFacing(group, index) + 180), group.arm),
	)
}

/** A chair drawn at a desk: its center and the way its sitter faces, degrees on screen. */
export interface Chair {
	at: Point
	degrees: number
}

/** Distance of a chair's center from the desk's front edge, cm. */
const CHAIR_OFFSET = 22

/** Chair in front of the front edge midpoint `front`, its sitter facing back along `out`. */
function chairAt(front: Point, out: Point): Chair {
	return {
		at: along(front, out, CHAIR_OFFSET),
		degrees: (Math.atan2(-out[1], -out[0]) * 180) / Math.PI,
	}
}

/** The chair at a desk, in front of its front edge. */
export function deskChair(desk: Pick<FloorplanDesk, 'a' | 'b' | 'depth'>): Chair {
	const outline = deskOutline(desk)
	const front: Point = [
		((outline[2] as Point)[0] + (outline[3] as Point)[0]) / 2,
		((outline[2] as Point)[1] + (outline[3] as Point)[1]) / 2,
	]
	return chairAt(front, leftNormal(direction(desk.a, desk.b)))
}

/** The chairs of a desk group, one in front of each desk. */
export function deskGroupChairs(group: DeskGroupShape): Chair[] {
	return DESK_GROUP_DESKS.map((index: number) => {
		const front = deskGroupFront(group, index)
		return chairAt(front, direction(group.center, front))
	})
}

/** Middle of the front edge of desk `index` (0–2) of a group, on its curve. */
export function deskGroupFront(group: DeskGroupShape, index: number): Point {
	return along(group.center, heading(deskFacing(group, index)), group.depth - group.curve)
}

/**
 * Corners of desk `index` of a group: the divider ends on either side and
 * the front corners, from the divider before it clockwise.
 */
function deskCorners(
	group: DeskGroupShape,
	index: number,
): { armA: Point; frontA: Point; frontB: Point; armB: Point } {
	const facing = deskFacing(group, index)
	const side = ((group.depth - group.arm / 2) * 2) / Math.sqrt(3)
	const armA = along(group.center, heading(facing - 60), group.arm)
	const armB = along(group.center, heading(facing + 60), group.arm)
	return {
		armA,
		frontA: along(armA, heading(facing + 30), side),
		frontB: along(armB, heading(facing - 30), side),
		armB,
	}
}

/**
 * Outline of desk `index` (0–2) of a group: the center, a divider end, the
 * front corners with the curved front edge between them, and the other
 * divider end.
 */
export function deskGroupDesk(group: DeskGroupShape, index: number): Point[] {
	const { armA, frontA, frontB, armB } = deskCorners(group, index)
	const half = deskGroupFrontHalf(group.arm, group.depth)
	const curve = Math.min(group.curve, half)
	if (curve <= 0 || half <= 0) {
		return [group.center, armA, frontA, frontB, armB]
	}
	// The front edge is an arc through both front corners, `curve` deep.
	const u = heading(deskFacing(group, index))
	const p = direction(frontA, frontB)
	const radius = (half * half + curve * curve) / (2 * curve)
	const circle = along(group.center, u, group.depth - curve + radius)
	const reach = Math.asin(Math.min(1, half / radius))
	const arc: Point[] = []
	for (let i = 1; i < ARC_SEGMENTS; i++) {
		const angle = -reach + (2 * reach * i) / ARC_SEGMENTS
		arc.push(along(along(circle, u, -radius * Math.cos(angle)), p, radius * Math.sin(angle)))
	}
	return [group.center, armA, frontA, ...arc, frontB, armB]
}

/** The corners of a desk group other things snap to: the center, divider ends and front corners. */
export function deskGroupCorners(group: DeskGroupShape): Point[] {
	return [
		group.center,
		...deskGroupArms(group),
		...DESK_GROUP_DESKS.flatMap((index: number) => {
			const { frontA, frontB } = deskCorners(group, index)
			return [frontA, frontB]
		}),
	]
}

/** The straight outer edges of a desk group: from each divider end to the front corners beside it. */
export function deskGroupEdges(group: DeskGroupShape): [Point, Point][] {
	return DESK_GROUP_DESKS.flatMap((index: number): [Point, Point][] => {
		const { armA, frontA, frontB, armB } = deskCorners(group, index)
		return [
			[armA, frontA],
			[armB, frontB],
		]
	})
}

/** Center of mass of a polygon; the mean of its corners when it has no area. */
export function polygonCenter(points: Point[]): Point {
	let area = 0
	let x = 0
	let y = 0
	for (let i = 0; i < points.length; i++) {
		const [x0, y0] = points[i] as Point
		const [x1, y1] = points[(i + 1) % points.length] as Point
		const cross = x0 * y1 - x1 * y0
		area += cross
		x += (x0 + x1) * cross
		y += (y0 + y1) * cross
	}
	if (Math.abs(area) < 1e-9) {
		const n = Math.max(1, points.length)
		return [
			points.reduce((sum, p) => sum + p[0], 0) / n,
			points.reduce((sum, p) => sum + p[1], 0) / n,
		]
	}
	return [x / (3 * area), y / (3 * area)]
}

/** Where the lines through `a`–`b` and `c`–`d` cross; `null` when parallel. */
function lineCross(a: Point, b: Point, c: Point, d: Point): Point | null {
	const r: Point = [b[0] - a[0], b[1] - a[1]]
	const s: Point = [d[0] - c[0], d[1] - c[1]]
	const denominator = r[0] * s[1] - r[1] * s[0]
	if (Math.abs(denominator) < 1e-9) {
		return null
	}
	const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / denominator
	return [a[0] + r[0] * t, a[1] + r[1] * t]
}

/** The two faces of a wall, reaching half the thickness past its ends like its pieces. */
function wallFaces(wall: Pick<FloorplanWall, 'a' | 'b' | 'thickness'>): [Point, Point][] {
	const [p0, p1, p2, p3] = strip(
		wall.a,
		wall.b,
		wall.thickness,
		-wall.thickness / 2,
		wallLength(wall) + wall.thickness / 2,
	) as [Point, Point, Point, Point]
	return [
		[p0, p1],
		[p3, p2],
	]
}

/**
 * Snap targets on the walls' faces, for what stands against a wall (desks,
 * rooms, trays): the faces, and the corners where the faces of walls joined
 * at an end meet (inside and outside), or a free end's corners.
 */
export function wallFaceTargets(walls: Pick<FloorplanWall, 'a' | 'b' | 'thickness'>[]): {
	points: Point[]
	faces: [Point, Point][]
} {
	const faces = walls.map(wallFaces)
	const points: Point[] = []
	walls.forEach((wall, i: number) => {
		for (const end of [wall.a, wall.b]) {
			const joined = walls.flatMap((other, j: number) =>
				j !== i && (samePoint(other.a, end) || samePoint(other.b, end)) ? [j] : [],
			)
			if (joined.length === 0) {
				const cap = end === wall.a ? 0 : 1
				for (const face of faces[i] ?? []) {
					points.push(face[cap])
				}
				continue
			}
			for (const j of joined) {
				if (j < i) {
					continue
				}
				const reach = Math.max(wall.thickness, walls[j]?.thickness ?? 0) * 2
				for (const mine of faces[i] ?? []) {
					for (const theirs of faces[j] ?? []) {
						const hit = lineCross(mine[0], mine[1], theirs[0], theirs[1])
						if (hit && distance(hit, end) <= reach) {
							points.push(hit)
						}
					}
				}
			}
		}
	})
	return { points, faces: faces.flat() }
}

/** Where a wall-mounted object sits: the point on a wall face and the face's outward normal. */
export interface WallMount {
	at: Point
	/** Unit vector out of the wall. */
	normal: Point
	/** Unit vector along the face. */
	along: Point
	/** The face from the wall's start to its end. */
	face: [Point, Point]
}

/**
 * The wall face `p` lies on or nearest to, within `reach` cm of it (or
 * anywhere inside the wall): the point on it and which way it faces; `null`
 * when no wall is that close. Faces stop at the wall's ends.
 */
export function wallMountAt(
	p: Point,
	walls: Pick<FloorplanWall, 'a' | 'b' | 'thickness'>[],
	reach: number,
): WallMount | null {
	let best: (WallMount & { distance: number }) | null = null
	for (const wall of walls) {
		const u = direction(wall.a, wall.b)
		const n = leftNormal(u)
		const d: Point = [p[0] - wall.a[0], p[1] - wall.a[1]]
		const offset = d[0] * u[0] + d[1] * u[1]
		// Past an end the wall's cap, not its face, is nearest.
		if (offset < 0 || offset > wallLength(wall)) {
			continue
		}
		const side = d[0] * n[0] + d[1] * n[1]
		const half = wall.thickness / 2
		const off = Math.abs(side) - half
		if (off > reach || (best && Math.abs(off) >= best.distance)) {
			continue
		}
		const normal: Point = side >= 0 ? n : [-n[0], -n[1]]
		best = {
			at: along(along(wall.a, u, offset), normal, half),
			normal,
			along: u,
			face: [along(wall.a, normal, half), along(wall.b, normal, half)],
			distance: Math.abs(off),
		}
	}
	if (!best) {
		return null
	}
	const { distance: _, ...mount } = best
	return mount
}

/** Opening's extent along its wall (cm from the wall's start), kept on the wall. */
/** What places a door or window along its wall, and how it opens. */
export type OpeningPlan = Pick<FloorplanOpening, 'kind' | 'offset' | 'width' | 'hinge' | 'side'>

export function openingSpan(wall: FloorplanWall, opening: OpeningPlan): [number, number] {
	const length = wallLength(wall)
	const half = Math.min(opening.width, length) / 2
	const center = Math.min(length - half, Math.max(half, opening.offset))
	return [center - half, center + half]
}

export function wallLength(wall: Pick<FloorplanWall, 'a' | 'b'>): number {
	return distance(wall.a, wall.b)
}

/**
 * Polygons of the solid pieces of a wall between its openings. The pieces
 * at the wall's ends reach half the thickness past them.
 */
export function wallPieces(wall: FloorplanWall, openings: OpeningPlan[]): Point[][] {
	const length = wallLength(wall)
	const half = wall.thickness / 2
	const gaps = openings
		.map((opening: OpeningPlan) => openingSpan(wall, opening))
		.sort((x, y) => x[0] - y[0])
	const pieces: Point[][] = []
	let at = -half
	for (const [start, end] of gaps) {
		if (start > at) {
			pieces.push(strip(wall.a, wall.b, wall.thickness, at, start))
		}
		at = Math.max(at, end)
	}
	if (length + half > at) {
		pieces.push(strip(wall.a, wall.b, wall.thickness, at, length + half))
	}
	return pieces
}

/** What the stage draws for a door or window. */
export interface OpeningShape {
	/** The opening's jambs on the wall line. */
	start: Point
	end: Point
	/** The gap across the wall's thickness, for the hit area and the window frame. */
	gap: Point[]
	/** Door: the open leaf from the hinge, and the swing arc as an SVG path. */
	leaf: [Point, Point] | null
	arc: string | null
	/** Window: the glass line along the wall. */
	glass: [Point, Point] | null
	/** Sliding door: the half-open panel beside the wall, and the arrow it slides along. */
	panel: Point[] | null
	slide: string | null
	/** Sliding door between walls: the line it closes along; its gap is then only the hit area. */
	track: [Point, Point] | null
	/** Points around everything drawn (the swing arc, the panel), for the selection's box. */
	extent: Point[]
}

/** SVG path of a line from `from` to `to` with an arrowhead `head` cm long at `to`. */
function arrowPath(from: Point, to: Point, head: number): string {
	return arrowLine([from, to], head)
}

/** SVG path along `points` with an arrowhead `head` cm long at the last one. */
function arrowLine(points: Point[], head: number): string {
	const to = points[points.length - 1] as Point
	const u = direction(points[points.length - 2] as Point, to)
	const n = leftNormal(u)
	const back = along(to, u, -head)
	const left = along(back, n, head * 0.6)
	const right = along(back, n, -head * 0.6)
	const line = points.map((p: Point, i: number) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`)
	return `${line.join(' ')} M ${left[0]} ${left[1]} L ${to[0]} ${to[1]} L ${right[0]} ${right[1]}`
}

export function openingShape(wall: FloorplanWall, opening: OpeningPlan): OpeningShape {
	const [from, to] = openingSpan(wall, opening)
	const u = direction(wall.a, wall.b)
	const start = along(wall.a, u, from)
	const end = along(wall.a, u, to)
	const gap = strip(wall.a, wall.b, wall.thickness, from, to)
	const none = {
		leaf: null,
		arc: null,
		glass: null,
		panel: null,
		slide: null,
		track: null,
		extent: gap,
	}
	if (opening.kind === 'window') {
		return { start, end, gap, ...none, glass: [start, end] }
	}
	const width = to - from
	const n = leftNormal(u)
	const side = opening.side === 'left' ? 1 : -1
	if (opening.kind === 'sliding_door') {
		// Half open toward `hinge`: half over the gap, half along the wall.
		const shift = opening.hinge === 'start' ? -width / 2 : width / 2
		const half = wall.thickness / 2
		const face = (at: number, by: number): Point => along(along(wall.a, u, at), n, side * by)
		const panel = [
			face(from + shift, half),
			face(to + shift, half),
			face(to + shift, half + PANEL_THICKNESS),
			face(from + shift, half + PANEL_THICKNESS),
		]
		const tail = opening.hinge === 'start' ? to - width * 0.2 : from + width * 0.2
		const tip = opening.hinge === 'start' ? from + width * 0.2 : to - width * 0.2
		const slide = arrowPath(
			along(wall.a, u, tail),
			along(wall.a, u, tip),
			Math.min(15, width / 4),
		)
		return { start, end, gap, ...none, panel, slide, extent: [...gap, ...panel] }
	}
	const hinge = opening.hinge === 'start' ? start : end
	const closed = opening.hinge === 'start' ? end : start
	const open = along(hinge, n, side * width)
	// Sweep from the closed leaf to the open one: the sign of their cross product.
	const cross =
		(closed[0] - hinge[0]) * (open[1] - hinge[1]) -
		(closed[1] - hinge[1]) * (open[0] - hinge[0])
	const sweep = cross > 0 ? 1 : 0
	const arc = `M ${closed[0]} ${closed[1]} A ${width} ${width} 0 0 ${sweep} ${open[0]} ${open[1]}`
	// The quarter circle from the closed leaf to the open one.
	const shut = direction(hinge, closed)
	const swing = Array.from({ length: 7 }, (_, i): Point => {
		const angle = (Math.PI / 2) * (i / 6)
		return along(along(hinge, shut, width * Math.cos(angle)), n, side * width * Math.sin(angle))
	})
	return { start, end, gap, ...none, leaf: [hinge, open], arc, extent: [...gap, ...swing] }
}

/** A sliding door between two walls: where it closes, from `a` to `b`, and how it opens. */
export type SpanDoorPlan = { a: Point; b: Point } & Pick<FloorplanSpanDoor, 'hinge' | 'side'>

/**
 * Where `door` closes, from its point on one wall to its point on the other;
 * `null` while either wall is missing.
 */
export function spanDoorEnds(
	walls: readonly Pick<FloorplanWall, 'a' | 'b'>[],
	door: Pick<FloorplanSpanDoor, 'a' | 'b'>,
): [Point, Point] | null {
	const [wallA, wallB] = [walls[door.a.wall], walls[door.b.wall]]
	return wallA && wallB ? [wallAnchorPoint(wallA, door.a), wallAnchorPoint(wallB, door.b)] : null
}

/**
 * What the stage draws for a sliding door between walls: like one in a
 * wall, its closed place (the track, a panel thick) and the half-open panel
 * beside it, with the arrow outside the track.
 */
export function spanDoorShape(door: SpanDoorPlan): OpeningShape {
	const width = distance(door.a, door.b)
	const shape = openingShape(
		{ a: door.a, b: door.b, thickness: PANEL_THICKNESS, height: 0 },
		{ kind: 'sliding_door', offset: width / 2, width, hinge: door.hinge, side: door.side },
	)
	// The arrow beside the track, away from the panel: on the track a panel thick it would not show.
	const u = direction(door.a, door.b)
	const away = (door.side === 'left' ? -1 : 1) * SPAN_ARROW_OFFSET
	const at = (by: number): Point => along(along(door.a, u, by), leftNormal(u), away)
	const [tail, tip] =
		door.hinge === 'start' ? [width * 0.8, width * 0.2] : [width * 0.2, width * 0.8]
	const [from, to] = [at(tail), at(tip)]
	return {
		...shape,
		slide: arrowPath(from, to, Math.min(15, width / 4)),
		track: [door.a, door.b],
		extent: [...shape.extent, from, to],
	}
}

/** Stairs as far as their shape goes; without turns they are one straight flight. */
export type StairPlan = Pick<FloorplanStair, 'a' | 'b' | 'width' | 'steps'> & {
	turns?: readonly Point[]
}

type StairLine = Pick<StairPlan, 'a' | 'b' | 'turns'>

/** The line of stairs: foot, turns, head. */
export function stairPath(stair: StairLine): Point[] {
	return [stair.a, ...(stair.turns ?? []), stair.b]
}

/** The ends and turns of stairs along `path` (foot, turns, head). */
export function pathStair(path: Point[]): { a: Point; b: Point; turns: Point[] } {
	return {
		a: path[0] as Point,
		b: path[path.length - 1] as Point,
		turns: path.slice(1, -1),
	}
}

/** `stair` with each point of its line moved by `move`. */
export function movedStair<T extends StairLine>(
	stair: T,
	move: (p: Point) => Point,
): T & { turns: Point[] } {
	return { ...stair, ...pathStair(stairPath(stair).map(move)) }
}

/** `stair` the other way round: its head becomes the foot. */
export function reversedStair<T extends StairLine>(stair: T): T & { turns: Point[] } {
	return { ...stair, ...pathStair(stairPath(stair).reverse()) }
}

/** Length of the line of stairs, through their turns, cm. */
export function stairLength(stair: StairLine): number {
	const path = stairPath(stair)
	return path
		.slice(1)
		.reduce((sum: number, p: Point, i: number) => sum + distance(path[i] as Point, p), 0)
}

/** Half the turn of the line at a landing counted at most, so its miter stays finite. */
const MAX_HALF_TURN: number = (80 * Math.PI) / 180

/** One flight of stairs, between the foot, the landings and the head. */
interface StairFlight {
	/** Where its treads start and end on the line, its direction and that length. */
	from: Point
	to: Point
	u: Point
	run: number
	treads: number
	/** Whether a landing lies below or above it. */
	landing_below: boolean
	landing_above: boolean
}

/** Outline, flights and landings of stairs. */
interface StairLayout {
	outline: Point[]
	flights: StairFlight[]
	/** One polygon per turn, up the stairs; `landings[i]` lies above `flights[i]`. */
	landings: Point[][]
}

/** `points` without those on the point before them (around the ring). */
function dedupeRing(points: Point[]): Point[] {
	const out: Point[] = []
	for (const p of points) {
		if (out.length === 0 || !samePoint(out[out.length - 1] as Point, p)) {
			out.push(p)
		}
	}
	while (out.length > 1 && samePoint(out[0] as Point, out[out.length - 1] as Point)) {
		out.pop()
	}
	return out
}

/** `total` split into whole parts in proportion to `weights` (largest remainder). */
function apportion(total: number, weights: number[]): number[] {
	const sum = weights.reduce((a: number, b: number) => a + b, 0)
	const shares = weights.map((w: number) =>
		sum > 0 ? (total * w) / sum : total / weights.length,
	)
	const parts = shares.map((share: number) => Math.floor(share))
	let left = total - parts.reduce((a: number, b: number) => a + b, 0)
	const order = shares
		.map((share: number, i: number) => ({ i, rest: share - Math.floor(share) }))
		.sort((x, y) => y.rest - x.rest)
	for (const { i } of order) {
		if (left <= 0) {
			break
		}
		parts[i] = (parts[i] as number) + 1
		left--
	}
	return parts
}

/**
 * Lays out stairs: the strip along their line, mitered at each turn. A
 * landing fills the corner of its turn, reaching back along both flights
 * as far as the miter does (half the width at a right angle, so two turns a
 * width apart make the half landing of U-shaped stairs). The treads are
 * shared by the flights by their length.
 */
function stairLayout(stair: StairPlan): StairLayout {
	const path = stairPath(stair)
	const half = stair.width / 2
	const segments = path.slice(1).map((to: Point, i: number) => {
		const from = path[i] as Point
		const u = direction(from, to)
		return { from, u, n: leftNormal(u), length: distance(from, to) }
	})
	const last = path.length - 1
	// Left and right corners of the strip at each point of the line, and how far each landing reaches back.
	const lefts: Point[] = []
	const rights: Point[] = []
	const setback: number[] = path.map(() => 0)
	path.forEach((p: Point, k: number) => {
		const before = segments[Math.max(0, k - 1)] as (typeof segments)[number]
		const after = segments[Math.min(segments.length - 1, k)] as (typeof segments)[number]
		if (k === 0 || k === last) {
			const n = k === 0 ? after.n : before.n
			lefts.push(along(p, n, half))
			rights.push(along(p, n, -half))
			return
		}
		const dot = Math.max(-1, Math.min(1, before.u[0] * after.u[0] + before.u[1] * after.u[1]))
		const halfTurn = Math.min(Math.acos(dot) / 2, MAX_HALF_TURN)
		setback[k] = half * Math.tan(halfTurn)
		const sum: Point = [before.n[0] + after.n[0], before.n[1] + after.n[1]]
		const bisector = Math.hypot(sum[0], sum[1]) < 1e-9 ? before.u : direction([0, 0], sum)
		const miter = half / Math.cos(halfTurn)
		lefts.push(along(p, bisector, miter))
		rights.push(along(p, bisector, -miter))
	})
	const outline = dedupeRing([...lefts, ...[...rights].reverse()])
	const landings = path.slice(1, -1).map((corner: Point, i: number) => {
		const k = i + 1
		const before = segments[i] as (typeof segments)[number]
		const after = segments[k] as (typeof segments)[number]
		const back = along(corner, before.u, -(setback[k] as number))
		const on = along(corner, after.u, setback[k] as number)
		return dedupeRing([
			along(back, before.n, half),
			lefts[k] as Point,
			along(on, after.n, half),
			along(on, after.n, -half),
			rights[k] as Point,
			along(back, before.n, -half),
		])
	})
	const runs = segments.map((segment, i: number) =>
		Math.max(0, segment.length - (setback[i] as number) - (setback[i + 1] as number)),
	)
	const treads = apportion(Math.max(1, Math.round(stair.steps)), runs)
	const flights = segments.map((segment, i: number): StairFlight => {
		const from = along(segment.from, segment.u, setback[i] as number)
		return {
			from,
			to: along(from, segment.u, runs[i] as number),
			u: segment.u,
			run: runs[i] as number,
			treads: treads[i] as number,
			landing_below: i > 0,
			landing_above: i < segments.length - 1,
		}
	})
	return { outline, flights, landings }
}

/** What the stage draws for stairs. */
export interface StairShape {
	outline: Point[]
	/** Lines between the treads, and between the flights and the landings. */
	treads: [Point, Point][]
	/** Arrow up the stairs, along their line, as an SVG path. */
	arrow: string
}

export function stairShape(stair: StairPlan): StairShape {
	const { outline, flights } = stairLayout(stair)
	const half = stair.width / 2
	const treads = flights.flatMap((flight: StairFlight): [Point, Point][] => {
		if (flight.run <= 0 || flight.treads === 0) {
			return []
		}
		const n = leftNormal(flight.u)
		const depth = flight.run / flight.treads
		const lines: [Point, Point][] = []
		const first = flight.landing_below ? 0 : 1
		const end = flight.landing_above ? flight.treads : flight.treads - 1
		for (let j = first; j <= end; j++) {
			const at = along(flight.from, flight.u, depth * j)
			lines.push([along(at, n, half), along(at, n, -half)])
		}
		return lines
	})
	const path = stairPath(stair)
	const foot = flights[0] as StairFlight
	const head = flights[flights.length - 1] as StairFlight
	const footLength = distance(path[0] as Point, path[1] as Point)
	const headLength = distance(path[path.length - 2] as Point, stair.b)
	const footDepth = foot.treads > 0 ? foot.run / foot.treads : footLength
	const headDepth = head.treads > 0 ? head.run / head.treads : headLength
	const arrow = arrowLine(
		[
			along(path[0] as Point, foot.u, Math.min(footDepth / 2, footLength / 4)),
			...path.slice(1, -1),
			along(stair.b, head.u, -Math.min(headDepth / 4, headLength / 8)),
		],
		Math.min(stair.width * 0.25, headLength / 4, 30),
	)
	return { outline, treads, arrow }
}

/** A tread or landing of stairs in 3D: its outline, `level` risers up. */
export interface StairBlock {
	points: Point[]
	level: number
}

/**
 * The treads and landings of stairs, each a riser above the one below,
 * and the risers in all. Landings with no tread between them (the half
 * landing of U-shaped stairs) share a level; a flight too short for a
 * tread lies level with the landing below it.
 */
export function stairBlocks(stair: StairPlan): { blocks: StairBlock[]; risers: number } {
	const { flights, landings } = stairLayout(stair)
	const blocks: StairBlock[] = []
	let level = 0
	let onLanding = false
	flights.forEach((flight: StairFlight, i: number) => {
		if (flight.run > 0 && flight.treads > 0) {
			const depth = flight.run / flight.treads
			for (let j = 0; j < flight.treads; j++) {
				level++
				blocks.push({
					points: strip(flight.from, flight.to, stair.width, depth * j, depth * (j + 1)),
					level,
				})
			}
			onLanding = false
		} else if (flight.run > 0 && level > 0) {
			blocks.push({
				points: strip(flight.from, flight.to, stair.width, 0, flight.run),
				level,
			})
		}
		const landing = landings[i]
		if (landing) {
			if (!onLanding) {
				level++
				onLanding = true
			}
			blocks.push({ points: landing, level })
		}
	})
	return { blocks, risers: Math.max(1, level) }
}

/** Length of the flights of stairs, without their landings, cm: what their treads share. */
export function stairRun(stair: StairPlan): number {
	return stairLayout(stair).flights.reduce((sum: number, f: StairFlight) => sum + f.run, 0)
}

/** Steps of new stairs `length` cm long at the usual tread depth. */
export function defaultSteps(length: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.round(length / TREAD_DEPTH)))
}

/**
 * The direction of stairs' flights as a turn: `left` is counter-clockwise as
 * seen on screen (y down), so a flight along +x turns up the screen (-y);
 * `right` is clockwise.
 */
export type StairTurn = 'left' | 'right'

/**
 * The shape of stairs: one flight, an L with one turn, a U with two, or any
 * other. A U's middle segment is at least its width: exactly the width
 * makes one half landing, more a middle flight between two quarter landings.
 */
export type StairKind = 'straight' | 'L' | 'U' | 'custom'

/** Tolerance of a right-angle turn, degrees. */
const RIGHT_ANGLE_TOLERANCE = 1

/** How far the middle segment of U-shaped stairs may fall short of their width, cm. */
const MIDDLE_TOLERANCE = 1

/** Shortest flight a constrained edit leaves, cm. */
const MIN_FLIGHT = 1

/** `u` turned a quarter turn to `turn`. */
function turned(u: Point, turn: StairTurn): Point {
	const n = leftNormal(u)
	return turn === 'left' ? n : [0 - n[0], 0 - n[1]]
}

/** Dot product of two vectors. */
function dotProduct(p: Point, q: Point): number {
	return p[0] * q[0] + p[1] * q[1]
}

/** The turn of the line at its point `k` if it is a right angle (within the tolerance), else null. */
function rightAngleTurn(path: Point[], k: number): StairTurn | null {
	const before = direction(path[k - 1] as Point, path[k] as Point)
	const after = direction(path[k] as Point, path[k + 1] as Point)
	const angle = (Math.acos(Math.max(-1, Math.min(1, dotProduct(before, after)))) * 180) / Math.PI
	if (Math.abs(angle - 90) > RIGHT_ANGLE_TOLERANCE) {
		return null
	}
	return dotProduct(after, leftNormal(before)) > 0 ? 'left' : 'right'
}

/**
 * What kind of stairs these are: straight (no turn), L (one right-angle
 * turn), U (two right-angle turns the same way, at least a width apart) or custom.
 * `turn` is the way of the turns for L and U, else null.
 */
export function stairKind(stair: StairPlan): { kind: StairKind; turn: StairTurn | null } {
	const path = stairPath(stair)
	const custom = { kind: 'custom' as const, turn: null }
	if (path.length === 2) {
		return { kind: 'straight', turn: null }
	}
	if (path.length === 3) {
		const turn = rightAngleTurn(path, 1)
		return turn ? { kind: 'L', turn } : custom
	}
	if (path.length === 4) {
		const first = rightAngleTurn(path, 1)
		const second = rightAngleTurn(path, 2)
		const middle = distance(path[1] as Point, path[2] as Point)
		if (first && first === second && middle >= stair.width - MIDDLE_TOLERANCE) {
			return { kind: 'U', turn: first }
		}
	}
	return custom
}

/**
 * `stair` `width` wide. U-shaped stairs keep their first flight and the
 * gap between the first and the last flight, so the last one moves aside;
 * the others keep their line.
 */
export function stairWithWidth(
	stair: StairPlan,
	width: number,
): { a: Point; b: Point; turns: Point[]; width: number } {
	const path = stairPath(stair)
	const { kind, turn } = stairKind(stair)
	if (kind !== 'U' || !turn) {
		return { ...pathStair(path), width }
	}
	const [a, corner, far, head] = path as [Point, Point, Point, Point]
	const v = turned(direction(a, corner), turn)
	const by = width - stair.width
	return { a, b: along(head, v, by), turns: [corner, along(far, v, by)], width }
}

/** Lengths of the segments of the line of stairs, foot to head, cm. */
export function flightLengths(stair: StairLine): number[] {
	const path = stairPath(stair)
	return path.slice(1).map((p: Point, i: number) => distance(path[i] as Point, p))
}

/**
 * `stair` with segment `index` of its line `length` cm long (at least 1),
 * every later point moved with it so the angles stay.
 */
export function withFlightLength(
	stair: StairLine,
	index: number,
	length: number,
): { a: Point; b: Point; turns: Point[] } {
	const path = stairPath(stair)
	if (index < 0 || index >= path.length - 1) {
		return pathStair(path)
	}
	const from = path[index] as Point
	const to = path[index + 1] as Point
	const u = direction(from, to)
	const by = Math.max(MIN_FLIGHT, length) - distance(from, to)
	return pathStair(path.map((p: Point, k: number): Point => (k > index ? along(p, u, by) : p)))
}

/** Whether every segment of `path` is at least `MIN_FLIGHT` long and still heads the way of `reference`. */
function flightsHold(path: Point[], reference: Point[]): boolean {
	return path.slice(1).every((p: Point, i: number) => {
		const from = path[i] as Point
		const was = direction(reference[i] as Point, reference[i + 1] as Point)
		return distance(from, p) >= MIN_FLIGHT && dotProduct(direction(from, p), was) > 0
	})
}

/**
 * The path `build(t)` for the largest `t` in 0..1 at which its flights
 * hold (and that `t`); `build(0)` is the path as it was.
 */
function furthestHolding(
	build: (t: number) => Point[],
	reference: Point[],
): { path: Point[]; t: number } {
	if (flightsHold(build(1), reference)) {
		return { path: build(1), t: 1 }
	}
	let [low, high] = [0, 1]
	for (let i = 0; i < 30; i++) {
		const mid = (low + high) / 2
		if (flightsHold(build(mid), reference)) {
			low = mid
		} else {
			high = mid
		}
	}
	return { path: build(low), t: low }
}

/**
 * `stair` with its foot or head moved to where `to` projects on its own
 * flight's line: the end only slides along the flight (staying at least 1
 * cm from the next point); the other points stay.
 */
export function movedStairEnd(
	stair: StairLine,
	end: 'foot' | 'head',
	to: Point,
): { a: Point; b: Point; turns: Point[] } {
	const path = stairPath(stair)
	const last = path.length - 1
	if (end === 'foot') {
		const next = path[1] as Point
		const u = direction(stair.a, next)
		const reach = Math.max(MIN_FLIGHT, dotProduct(u, [next[0] - to[0], next[1] - to[1]]))
		return pathStair([along(next, u, -reach), ...path.slice(1)])
	}
	const prev = path[last - 1] as Point
	const u = direction(prev, stair.b)
	const reach = Math.max(MIN_FLIGHT, dotProduct(u, [to[0] - prev[0], to[1] - prev[1]]))
	return pathStair([...path.slice(0, last), along(prev, u, reach)])
}

/** `path` offset to its left by `by` (negative: right), mitered at its points. */
function offsetPath(path: Point[], by: number): Point[] {
	const normals = path
		.slice(1)
		.map((p: Point, i: number) => leftNormal(direction(path[i] as Point, p)))
	return path.map((p: Point, k: number): Point => {
		const before = normals[Math.max(0, k - 1)] as Point
		const after = normals[Math.min(normals.length - 1, k)] as Point
		const denominator = 1 + dotProduct(before, after)
		if (k === 0 || k === path.length - 1 || denominator < 1e-6) {
			return along(p, k === 0 ? after : before, by)
		}
		const scale = by / denominator
		return [p[0] + (before[0] + after[0]) * scale, p[1] + (before[1] + after[1]) * scale]
	})
}

/**
 * `stair` widened or narrowed by dragging its `left` or `right` side (seen
 * walking up the stairs) to where `to` is, within the allowed widths. The
 * opposite side stays where it is. Straight, L-shaped and custom stairs
 * offset their line (mitered at the turns; `to` counts on the flight
 * nearest to it). U-shaped stairs keep the outer long edge opposite the
 * dragged one, the far edge of the landings and the gap between the first
 * and the last flight.
 */
export function widenedStair(
	stair: StairPlan,
	side: 'left' | 'right',
	to: Point,
): { a: Point; b: Point; turns: Point[]; width: number } {
	const path = stairPath(stair)
	const width = stair.width
	const sign = side === 'left' ? 1 : -1
	const { kind, turn } = stairKind(stair)
	if (kind === 'U' && turn) {
		return widenedU(stair, path, sign, turn, to)
	}
	// The segment nearest to `to`, and how far `to` lies out to the dragged side of its line.
	let best = { reach: Infinity, out: 0 }
	path.slice(1).forEach((p: Point, i: number) => {
		const from = path[i] as Point
		const u = direction(from, p)
		const ahead = Math.max(
			0,
			Math.min(distance(from, p), dotProduct(u, [to[0] - from[0], to[1] - from[1]])),
		)
		const reach = distance(to, along(from, u, ahead))
		if (reach < best.reach) {
			best = {
				reach,
				out: sign * dotProduct(leftNormal(u), [to[0] - from[0], to[1] - from[1]]),
			}
		}
	})
	const target = Math.min(MAX_STAIR_WIDTH, Math.max(MIN_STAIR_WIDTH, best.out + width / 2))
	const { path: out, t } = furthestHolding(
		(share: number): Point[] => offsetPath(path, (sign * share * (target - width)) / 2),
		path,
	)
	return { ...pathStair(out), width: width + t * (target - width) }
}

/** `widenedStair` for U-shaped stairs; `sign` is 1 for the left side. */
function widenedU(
	stair: StairPlan,
	path: Point[],
	sign: number,
	turn: StairTurn,
	to: Point,
): { a: Point; b: Point; turns: Point[]; width: number } {
	const [a, corner, far, head] = path as [Point, Point, Point, Point]
	const width = stair.width
	const u = direction(a, corner)
	const m = leftNormal(u)
	const v = turned(u, turn)
	// Between the first and the last flight: none for a half landing.
	const gap = Math.max(0, distance(corner, far) - width)
	// Across the stairs, from the foot along `m`: the first flight's line is at 0, the strip spans `low`..`high`.
	const slide = (p: Point): number => dotProduct(m, [p[0] - a[0], p[1] - a[1]])
	const low = turn === 'left' ? -width / 2 : -(1.5 * width + gap)
	const high = low + 2 * width + gap
	const toward = slide(to)
	const raw = (sign > 0 ? toward - low - gap : high - toward - gap) / 2
	const target = Math.min(MAX_STAIR_WIDTH, Math.max(MIN_STAIR_WIDTH, raw))
	const landingEnd = dotProduct(u, [corner[0] - a[0], corner[1] - a[1]]) + width / 2
	const headAt = dotProduct(u, [head[0] - a[0], head[1] - a[1]])
	const build = (share: number): Point[] => {
		const grown = width + share * (target - width)
		// From the kept edge to the first flight's line: half a width, or across the last flight and the gap too.
		const near = grown / 2
		const across = 1.5 * grown + gap
		const fromLow = turn === 'left' ? near : across
		const fromHigh = turn === 'left' ? across : near
		const centre = sign > 0 ? low + fromLow : high - fromHigh
		const foot = along(a, m, centre)
		const reach = landingEnd - grown / 2
		const first = along(foot, u, reach)
		const second = along(first, v, grown + gap)
		return [foot, first, second, along(along(foot, u, headAt), v, grown + gap)]
	}
	const { path: out, t } = furthestHolding(build, [a, corner, far, head])
	return { ...pathStair(out), width: width + t * (target - width) }
}

/**
 * `stair` with the landing at point `index` of its line (a turn's index
 * plus one) dragged to `to`. L-shaped stairs: it slides along the lower
 * flight and the upper flight moves with it, so the head moves as far.
 * U-shaped stairs: both landings slide along the flights' direction, so both
 * flights get longer or shorter by the same, the foot and head stay. Custom
 * stairs: the point moves freely.
 */
export function movedLanding(
	stair: StairPlan,
	index: number,
	to: Point,
): { a: Point; b: Point; turns: Point[] } {
	const path = stairPath(stair)
	const here = path[index]
	if (!here || index < 1 || index > path.length - 2) {
		return pathStair(path)
	}
	const { kind } = stairKind(stair)
	const u = direction(path[0] as Point, path[1] as Point)
	if (kind === 'L') {
		const reach = Math.max(MIN_FLIGHT, dotProduct(u, [to[0] - stair.a[0], to[1] - stair.a[1]]))
		const by = reach - distance(stair.a, here)
		return pathStair(path.map((p: Point, k: number): Point => (k >= 1 ? along(p, u, by) : p)))
	}
	if (kind === 'U') {
		const [, corner, far, head] = path as [Point, Point, Point, Point]
		const shortest = Math.min(
			distance(stair.a, corner),
			dotProduct(u, [far[0] - head[0], far[1] - head[1]]),
		)
		const by = Math.max(
			MIN_FLIGHT - shortest,
			dotProduct(u, [to[0] - here[0], to[1] - here[1]]),
		)
		return pathStair(
			path.map((p: Point, k: number): Point => (k === 1 || k === 2 ? along(p, u, by) : p)),
		)
	}
	return pathStair(path.map((p: Point, k: number): Point => (k === index ? to : p)))
}

/**
 * A segment of each side edge of stairs, to put handles on: `left` and
 * `right` as seen walking up. Straight stairs: the whole sides. L-shaped and
 * custom: the sides of the first flight, from the foot to its landing's
 * miter. U-shaped: the outer long edges of the whole stairs (the side
 * towards the turn is the second flight's), from its head to the landing.
 */
export function stairSideEdges(stair: StairPlan): {
	left: [Point, Point]
	right: [Point, Point]
} {
	const path = stairPath(stair)
	const half = stair.width / 2
	const { kind, turn } = stairKind(stair)
	if (kind === 'U' && turn) {
		const [a, corner, far, head] = path as [Point, Point, Point, Point]
		const u = direction(a, corner)
		const v = turned(u, turn)
		const turnSide: [Point, Point] = [along(head, v, half), along(along(far, u, half), v, half)]
		const otherSide: [Point, Point] = [
			along(a, v, -half),
			along(along(corner, u, half), v, -half),
		]
		return turn === 'left'
			? { left: turnSide, right: otherSide }
			: { left: otherSide, right: turnSide }
	}
	const ends = kind === 'straight' ? path : path.slice(0, 3)
	const left = offsetPath(ends, half)
	const right = offsetPath(ends, -half)
	return {
		left: [left[0] as Point, left[1] as Point],
		right: [right[0] as Point, right[1] as Point],
	}
}

/**
 * `after` with the steps and the rise following its new length: when
 * `before` still had the automatic count of steps (for its run) and the
 * automatic rise (for its risers), `after` gets the automatic ones too.
 * Values set by hand are kept.
 */
export function restepped<T extends StairPlan & { rise: number }>(before: T, after: T): T {
	let result = after
	const automaticSteps =
		before.steps === defaultSteps(stairRun(before), MIN_STAIR_STEPS, MAX_STAIR_STEPS)
	if (automaticSteps) {
		result = {
			...result,
			steps: defaultSteps(stairRun(after), MIN_STAIR_STEPS, MAX_STAIR_STEPS),
		}
	}
	const automaticRise =
		Math.abs(before.rise - defaultStairRise(stairBlocks(before).risers)) < 0.01
	if (automaticRise) {
		result = { ...result, rise: defaultStairRise(stairBlocks(result).risers) }
	}
	return result
}

/** Lowest and highest 2 · riser + tread that is comfortable, cm (Schrittmaßregel, DIN 18065). */
const COMFORT_RANGE: [number, number] = [59, 65]

/**
 * How stairs climb: their treads in all, the average depth of a tread
 * (cm, over the flights that have treads), the height of a riser (cm) and
 * whether 2 · riser + tread is a comfortable step (59–65 cm).
 */
export function stairMetrics(stair: StairPlan & { rise: number }): {
	treads: number
	tread: number
	riser: number
	comfortable: boolean
} {
	const flights = stairLayout(stair).flights.filter(
		(flight: StairFlight) => flight.treads > 0 && flight.run > 0,
	)
	const treads = flights.reduce((sum: number, f: StairFlight) => sum + f.treads, 0)
	const run = flights.reduce((sum: number, f: StairFlight) => sum + f.run, 0)
	const tread = treads > 0 ? run / treads : 0
	const riser = stair.rise / stairBlocks(stair).risers
	const step = 2 * riser + tread
	return {
		treads,
		tread,
		riser,
		comfortable: treads > 0 && step >= COMFORT_RANGE[0] && step <= COMFORT_RANGE[1],
	}
}

/** `value` rounded to the nearest multiple of `step`. */
export function roundTo(value: number, step: number): number {
	return Math.round(value / step) * step
}

/** Angle step walls and scale lines snap to, degrees; it divides 90°. */
export const ANGLE_STEP = 15

/**
 * `to` constrained to a multiple of `ANGLE_STEP` from `from`, its length
 * rounded to `step` (0 keeps it).
 */
export function constrainAngle(from: Point, to: Point, step: number): Point {
	const unit = (ANGLE_STEP * Math.PI) / 180
	const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
	const snapped = Math.round(angle / unit) * unit
	const raw = distance(from, to) * Math.cos(angle - snapped)
	const length = step > 0 ? roundTo(raw, step) : raw
	return [from[0] + Math.cos(snapped) * length, from[1] + Math.sin(snapped) * length]
}

export function clampPoint(p: Point, width: number, height: number): Point {
	return [Math.min(width, Math.max(0, p[0])), Math.min(height, Math.max(0, p[1]))]
}

/** Bounding box of every drawn point and marker: the smallest sheet that holds the drawing. */
export function contentExtent(points: Point[], markers: { x: number; y: number }[]): Point {
	let [x, y] = [0, 0]
	for (const point of points) {
		x = Math.max(x, point[0])
		y = Math.max(y, point[1])
	}
	for (const marker of markers) {
		x = Math.max(x, marker.x)
		y = Math.max(y, marker.y)
	}
	return [x, y]
}
