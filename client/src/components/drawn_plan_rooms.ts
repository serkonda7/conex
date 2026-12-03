/**
 * Rooms of a drawn plan that follow its walls.
 *
 * A room put in walls (`roomInWalls`) is the area the walls' center lines
 * close around a point, inset to the walls' inner faces. The center lines
 * are split where they meet or cross, wall stubs ending in the open are
 * dropped, and the smallest closed area around the point is taken.
 *
 * A room corner lying on wall faces follows those walls when they change
 * (`followWalls`): one on the faces of two walls stays where those faces
 * meet, one on a single face keeps its distance from the nearer end of that
 * wall.
 */
import { direction, distance, type Point, SAME_JOINT } from './drawn_plan_geometry'

/** What a room needs of a wall: its center line, its thickness and an id that stays across edits. */
export interface RoomWall {
	id: number
	a: Point
	b: Point
	thickness: number
}

/** Rooms with fewer square cm than this are slivers, not rooms. */
const MIN_ROOM_AREA = 100

/** Corners closer than this (cm) to a face count as lying on it. */
const ON_FACE = 0.1

function cross(u: Point, v: Point): number {
	return u[0] * v[1] - u[1] * v[0]
}

function dot(u: Point, v: Point): number {
	return u[0] * v[0] + u[1] * v[1]
}

function sub(a: Point, b: Point): Point {
	return [a[0] - b[0], a[1] - b[1]]
}

function shifted(p: Point, n: Point, by: number): Point {
	return [p[0] + n[0] * by, p[1] + n[1] * by]
}

/** Normal of unit vector `u` with the area on its side when walked with positive area. */
function inward(u: Point): Point {
	return [-u[1], u[0]]
}

/** Twice the signed area of a ring: positive when the inside lies left of each edge (`inward`). */
function signedArea(points: Point[]): number {
	let sum = 0
	for (let i = 0; i < points.length; i++) {
		sum += cross(points[i] as Point, points[(i + 1) % points.length] as Point)
	}
	return sum / 2
}

function insideRing(p: Point, points: Point[]): boolean {
	let inside = false
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		const [xi, yi] = points[i] as Point
		const [xj, yj] = points[j] as Point
		if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
			inside = !inside
		}
	}
	return inside
}

/** Where the lines through `a` along `u` and `b` along `v` cross; `null` when (nearly) parallel. */
function lineCross(a: Point, u: Point, b: Point, v: Point): Point | null {
	const denominator = cross(u, v)
	if (Math.abs(denominator) < 1e-6) {
		return null
	}
	const t = cross(sub(b, a), v) / denominator
	return [a[0] + u[0] * t, a[1] + u[1] * t]
}

/** True when `p` lies inside a room of `rooms`. */
export function inRoom(p: Point, rooms: { points: Point[] }[]): boolean {
	return rooms.some((room) => insideRing(p, room.points))
}

/** The smallest room of `rooms` that `p` lies inside, if any. */
export function roomAt<R extends { points: Point[] }>(p: Point, rooms: R[]): R | undefined {
	return rooms
		.filter((room: R) => insideRing(p, room.points))
		.sort((x: R, y: R) => Math.abs(signedArea(x.points)) - Math.abs(signedArea(y.points)))[0]
}

// --- the closed areas of the walls -----------------------------------------

interface Edge {
	u: number
	v: number
	thickness: number
}

/** The walls' center lines as a graph, split where they meet or cross. */
function wallGraph(walls: RoomWall[]): { vertices: Point[]; edges: Edge[] } {
	const vertices: Point[] = []
	const vertexAt = (p: Point): number => {
		const found = vertices.findIndex((v: Point) => distance(v, p) < SAME_JOINT)
		if (found >= 0) {
			return found
		}
		vertices.push(p)
		return vertices.length - 1
	}
	const edges = new Map<string, Edge>()
	for (const wall of walls) {
		const length = distance(wall.a, wall.b)
		if (length < SAME_JOINT) {
			continue
		}
		const u = direction(wall.a, wall.b)
		// Distances along the wall where it is split.
		const cuts = [0, length]
		const cutAt = (p: Point): void => {
			const at = dot(sub(p, wall.a), u)
			const off = Math.abs(cross(u, sub(p, wall.a)))
			if (off < SAME_JOINT && at > SAME_JOINT && at < length - SAME_JOINT) {
				cuts.push(at)
			}
		}
		for (const other of walls) {
			if (other === wall) {
				continue
			}
			cutAt(other.a)
			cutAt(other.b)
			const v = direction(other.a, other.b)
			const hit = lineCross(wall.a, u, other.a, v)
			if (hit) {
				const s = dot(sub(hit, other.a), v)
				if (s > -SAME_JOINT && s < distance(other.a, other.b) + SAME_JOINT) {
					cutAt(hit)
				}
			}
		}
		cuts.sort((x: number, y: number) => x - y)
		let from = vertexAt(wall.a)
		for (const at of cuts.slice(1)) {
			const to = vertexAt(at >= length ? wall.b : shifted(wall.a, u, at))
			if (to !== from) {
				const key = from < to ? `${from}:${to}` : `${to}:${from}`
				const known = edges.get(key)
				if (!known || known.thickness < wall.thickness) {
					edges.set(key, { u: from, v: to, thickness: wall.thickness })
				}
			}
			from = to
		}
	}
	return { vertices, edges: [...edges.values()] }
}

/** `edges` without the stubs ending in the open, which close no area. */
function withoutStubs(vertexCount: number, edges: Edge[]): Edge[] {
	let rest = edges
	for (;;) {
		const degree = new Array<number>(vertexCount).fill(0)
		for (const edge of rest) {
			degree[edge.u] = (degree[edge.u] ?? 0) + 1
			degree[edge.v] = (degree[edge.v] ?? 0) + 1
		}
		const next = rest.filter(
			(edge: Edge) => (degree[edge.u] ?? 0) > 1 && (degree[edge.v] ?? 0) > 1,
		)
		if (next.length === rest.length) {
			return rest
		}
		rest = next
	}
}

/** A closed area of the walls: its corners on the center lines, and the thickness of the wall along each edge (from corner i to i + 1). */
interface Ring {
	points: Point[]
	thickness: number[]
}

/** The areas the graph closes, each walked with its inside on the left (positive area). */
function closedAreas(vertices: Point[], edges: Edge[]): Ring[] {
	interface Half {
		from: number
		to: number
		thickness: number
		angle: number
		seen: boolean
	}
	const out: Half[][] = vertices.map(() => [])
	for (const edge of edges) {
		for (const [from, to] of [
			[edge.u, edge.v],
			[edge.v, edge.u],
		] as const) {
			const d = sub(vertices[to] as Point, vertices[from] as Point)
			out[from]?.push({
				from,
				to,
				thickness: edge.thickness,
				angle: Math.atan2(d[1], d[0]),
				seen: false,
			})
		}
	}
	for (const list of out) {
		list.sort((x: Half, y: Half) => x.angle - y.angle)
	}
	const rings: Ring[] = []
	for (const list of out) {
		for (const start of list) {
			if (start.seen) {
				continue
			}
			const points: Point[] = []
			const thickness: number[] = []
			let half: Half | undefined = start
			while (half && !half.seen) {
				half.seen = true
				points.push(vertices[half.from] as Point)
				thickness.push(half.thickness)
				const at: Half[] = out[half.to] ?? []
				const back = at.findIndex((h: Half) => h.to === half?.from)
				// The next edge is the one just before the way back by angle, which walks the area with its inside on the left.
				half = at[(back - 1 + at.length) % at.length]
			}
			if (half === start && signedArea(points) > 0) {
				rings.push({ points, thickness })
			}
		}
	}
	return rings
}

/** `ring` without the corners where it runs straight on along walls of one thickness. */
function straightened(ring: Ring): Ring {
	const points: Point[] = []
	const thickness: number[] = []
	const n = ring.points.length
	for (let i = 0; i < n; i++) {
		const prev = ring.points[(i - 1 + n) % n] as Point
		const here = ring.points[i] as Point
		const next = ring.points[(i + 1) % n] as Point
		const before = direction(prev, here)
		const after = direction(here, next)
		const straight = Math.abs(cross(before, after)) < 1e-6 && dot(before, after) > 0
		if (straight && ring.thickness[(i - 1 + n) % n] === ring.thickness[i]) {
			continue
		}
		points.push(here)
		thickness.push(ring.thickness[i] as number)
	}
	return { points, thickness }
}

/**
 * The room inside a ring of wall center lines: each edge moved in by half
 * its wall's thickness, the corners where the moved edges meet. Where two
 * walls of different thickness run on in line, the room steps between their
 * faces. `null` when the walls leave no room inside.
 */
function insetRing(ring: Ring): Point[] | null {
	const { points, thickness } = straightened(ring)
	const n = points.length
	if (n < 3) {
		return null
	}
	const room: Point[] = []
	for (let i = 0; i < n; i++) {
		const prev = points[(i - 1 + n) % n] as Point
		const here = points[i] as Point
		const next = points[(i + 1) % n] as Point
		const before = direction(prev, here)
		const after = direction(here, next)
		const prevHalf = (thickness[(i - 1 + n) % n] as number) / 2
		const half = (thickness[i] as number) / 2
		const meet = lineCross(
			shifted(here, inward(before), prevHalf),
			before,
			shifted(here, inward(after), half),
			after,
		)
		if (meet) {
			room.push(meet)
		} else {
			room.push(shifted(here, inward(before), prevHalf), shifted(here, inward(after), half))
		}
	}
	const area = signedArea(room)
	return area >= MIN_ROOM_AREA && Math.abs(area) <= Math.abs(signedArea(points)) ? room : null
}

/**
 * The room the walls close around `at`, on their inner faces; `null` when
 * no walls close around it.
 */
export function roomInWalls(walls: RoomWall[], at: Point): Point[] | null {
	const { vertices, edges } = wallGraph(walls)
	const around = closedAreas(vertices, withoutStubs(vertices.length, edges))
		.filter((area: Ring) => insideRing(at, area.points))
		.sort((x: Ring, y: Ring) => signedArea(x.points) - signedArea(y.points))
	const ring = around[0]
	if (!ring) {
		return null
	}
	const room = insetRing(ring)
	return room && insideRing(at, room) ? room : null
}

/** A stretch of a rectangle's side: on a wall already there (its thickness), or `fresh` to be built. */
interface SidePiece {
	from: Point
	to: Point
	thickness: number
	fresh: boolean
}

/** The side `a`–`b` of a rectangle cut into stretches along the walls lying on it, and the rest. */
function sidePieces(a: Point, b: Point, walls: RoomWall[], thickness: number): SidePiece[] {
	const length = distance(a, b)
	const u = direction(a, b)
	const on = (p: Point): boolean => Math.abs(cross(u, sub(p, a))) < SAME_JOINT
	const spans = walls
		.filter((wall: RoomWall) => on(wall.a) && on(wall.b))
		.map((wall: RoomWall) => {
			const [s, t] = [dot(sub(wall.a, a), u), dot(sub(wall.b, a), u)]
			return { from: Math.min(s, t), to: Math.max(s, t), thickness: wall.thickness }
		})
	const cuts = [
		0,
		length,
		...spans.flatMap((span) => [span.from, span.to]).filter((x) => x > 0 && x < length),
	].sort((x: number, y: number) => x - y)
	const pieces: { from: number; to: number; thickness: number; fresh: boolean }[] = []
	for (let i = 0; i + 1 < cuts.length; i++) {
		const from = cuts[i] as number
		const to = cuts[i + 1] as number
		if (to - from < SAME_JOINT) {
			continue
		}
		const middle = (from + to) / 2
		const covering = spans.filter((span) => span.from <= middle && span.to >= middle)
		const fresh = covering.length === 0
		const piece = {
			from,
			to,
			thickness: fresh ? thickness : Math.max(...covering.map((span) => span.thickness)),
			fresh,
		}
		const last = pieces[pieces.length - 1]
		if (last && last.fresh === piece.fresh && last.thickness === piece.thickness) {
			last.to = to
		} else {
			pieces.push(piece)
		}
	}
	const first = pieces[0]
	const last = pieces[pieces.length - 1]
	if (first && last) {
		first.from = 0
		last.to = length
	}
	return pieces.map((piece) => ({
		from: piece.from === 0 ? a : shifted(a, u, piece.from),
		to: piece.to === length ? b : shifted(a, u, piece.to),
		thickness: piece.thickness,
		fresh: piece.fresh,
	}))
}

/**
 * A rectangular room with corners `p` and `q` on the walls' center lines:
 * the walls to build (`thickness` thick) where none lie yet, and the room
 * inside on the walls' faces; `null` when too small for a room.
 */
export function rectangleRoom(
	p: Point,
	q: Point,
	walls: RoomWall[],
	thickness: number,
): { walls: [Point, Point][]; room: Point[] } | null {
	const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])]
	const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])]
	if (x1 - x0 < SAME_JOINT || y1 - y0 < SAME_JOINT) {
		return null
	}
	// Walked with the inside on the left (positive area).
	const corners: Point[] = [
		[x0, y0],
		[x1, y0],
		[x1, y1],
		[x0, y1],
	]
	const pieces = corners.flatMap((corner: Point, i: number) =>
		sidePieces(corner, corners[(i + 1) % corners.length] as Point, walls, thickness),
	)
	const room = insetRing({
		points: pieces.map((piece: SidePiece) => piece.from),
		thickness: pieces.map((piece: SidePiece) => piece.thickness),
	})
	if (!room) {
		return null
	}
	return {
		walls: pieces
			.filter((piece: SidePiece) => piece.fresh)
			.map((piece: SidePiece): [Point, Point] => [piece.from, piece.to]),
		room,
	}
}

// --- room corners following the walls ----------------------------------------

/** One of a wall's two faces: `side` 1 on the left of a→b (`inward`), -1 on the right. */
interface Face {
	id: number
	side: 1 | -1
}

type Anchor =
	| { kind: 'corner'; first: Face; second: Face }
	| { kind: 'face'; face: Face; end: 'a' | 'b'; from: number }

/** The line of a wall's face, from the side of `a` along the wall. */
function faceLine(wall: RoomWall, side: 1 | -1): { at: Point; u: Point } {
	const u = direction(wall.a, wall.b)
	return { at: shifted(wall.a, inward(u), (side * wall.thickness) / 2), u }
}

/** The faces of `walls` a room corner `p` lies on, nearest the walls' extent first. */
function facesAt(p: Point, walls: RoomWall[]): { face: Face; along: number; outside: number }[] {
	const reach = Math.max(0, ...walls.map((wall: RoomWall) => wall.thickness))
	const found: { face: Face; along: number; outside: number }[] = []
	for (const wall of walls) {
		const length = distance(wall.a, wall.b)
		if (length < SAME_JOINT) {
			continue
		}
		for (const side of [1, -1] as const) {
			const line = faceLine(wall, side)
			const offset = sub(p, line.at)
			const along = dot(offset, line.u)
			const outside = Math.max(0, -along, along - length)
			if (Math.abs(cross(line.u, offset)) < ON_FACE && outside <= reach) {
				found.push({ face: { id: wall.id, side }, along, outside })
			}
		}
	}
	return found.sort((x, y) => x.outside - y.outside)
}

/** What holds room corner `p` to the walls: the faces it lies on; `null` when none. */
function anchorOf(p: Point, walls: RoomWall[], byId: Map<number, RoomWall>): Anchor | null {
	const faces = facesAt(p, walls)
	let best: { first: Face; second: Face; sine: number } | null = null
	for (let i = 0; i < faces.length; i++) {
		for (let j = i + 1; j < faces.length; j++) {
			const first = faces[i]?.face as Face
			const second = faces[j]?.face as Face
			const sine = Math.abs(
				cross(
					faceLine(byId.get(first.id) as RoomWall, 1).u,
					faceLine(byId.get(second.id) as RoomWall, 1).u,
				),
			)
			if (sine > 0.1 && (!best || sine > best.sine + 1e-9)) {
				best = { first, second, sine }
			}
		}
	}
	if (best) {
		return { kind: 'corner', first: best.first, second: best.second }
	}
	const nearest = faces[0]
	if (!nearest) {
		return null
	}
	const wall = byId.get(nearest.face.id) as RoomWall
	const length = distance(wall.a, wall.b)
	return nearest.along <= length / 2
		? { kind: 'face', face: nearest.face, end: 'a', from: nearest.along }
		: { kind: 'face', face: nearest.face, end: 'b', from: length - nearest.along }
}

/** Where an anchored corner lies on `walls`; `null` when a wall it holds to is gone. */
function anchoredAt(anchor: Anchor, byId: Map<number, RoomWall>): Point | null {
	if (anchor.kind === 'corner') {
		const first = byId.get(anchor.first.id)
		const second = byId.get(anchor.second.id)
		if (!first || !second) {
			return null
		}
		const one = faceLine(first, anchor.first.side)
		const two = faceLine(second, anchor.second.side)
		return lineCross(one.at, one.u, two.at, two.u)
	}
	const wall = byId.get(anchor.face.id)
	if (!wall) {
		return null
	}
	const line = faceLine(wall, anchor.face.side)
	const length = distance(wall.a, wall.b)
	return shifted(line.at, line.u, anchor.end === 'a' ? anchor.from : length - anchor.from)
}

function anchorIds(anchor: Anchor): number[] {
	return anchor.kind === 'corner' ? [anchor.first.id, anchor.second.id] : [anchor.face.id]
}

function sameWall(x: RoomWall, y: RoomWall | undefined): boolean {
	return (
		y !== undefined &&
		x.thickness === y.thickness &&
		x.a[0] === y.a[0] &&
		x.a[1] === y.a[1] &&
		x.b[0] === y.b[0] &&
		x.b[1] === y.b[1]
	)
}

/**
 * `rooms` with the corners lying on the faces of walls changed from
 * `before` to `after` moved along with them. Corners on a wall that is gone
 * stay; rooms with no corner moved stay the same objects.
 */
export function followWalls<R extends { points: Point[] }>(
	rooms: R[],
	before: RoomWall[],
	after: RoomWall[],
): R[] {
	const afterById = new Map(after.map((wall: RoomWall) => [wall.id, wall]))
	const changed = new Set(
		before
			.filter((wall: RoomWall) => !sameWall(wall, afterById.get(wall.id)))
			.map((wall: RoomWall) => wall.id),
	)
	if (changed.size === 0) {
		return rooms
	}
	const beforeById = new Map(before.map((wall: RoomWall) => [wall.id, wall]))
	return rooms.map((room: R) => {
		let moved = false
		const points = room.points.map((p: Point) => {
			const anchor = anchorOf(p, before, beforeById)
			if (!anchor || !anchorIds(anchor).some((id: number) => changed.has(id))) {
				return p
			}
			const to = anchoredAt(anchor, afterById)
			if (!to) {
				return p
			}
			moved = true
			return to
		})
		return moved ? { ...room, points } : room
	})
}
