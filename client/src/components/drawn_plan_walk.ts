/**
 * First person movement through the 3D view of a drawn floor plan, in its own
 * chunk that loads when walking starts. The camera stands at eye height and
 * walls, windows, pillars, room dividers, furniture and racks block the way;
 * doors never do, and stairs and other low steps are climbed.
 *
 * W A S D or the up and down arrows walk, the left and right arrows turn,
 * Shift runs. A click captures the pointer to look around; where the browser
 * refuses that, and on touch, dragging looks around instead. Esc frees the
 * pointer, a second Esc leaves.
 */
import { Euler, type PerspectiveCamera } from 'three'
import type { FloorplanDrawingJson } from '../api/floorplan_drawings'
import {
	DESK_GROUP_DESKS,
	deskGroupDesk,
	deskOutline,
	openingShape,
	type Point,
	partitionOutline,
	pillarOutline,
	projectOnSegment,
	stairBlocks,
	wallPieces,
} from './drawn_plan_geometry'
import { rackOutline, rackTop } from './drawn_plan_scene'
import { typingIn } from './zoom_viewport'

/** Vertical field of view, degrees: wider than the orbiting camera's, as rooms are close. */
const FOV = 65

/** Eye height above the ground, and the headroom a walker needs, cm. */
const EYE = 165
const HEADROOM = 175

/** Half the walker's width, cm. */
const RADIUS = 20

/** Highest step climbed without stopping, cm. */
const STEP = 45

/** Distance (cm) of the near plane; its corners stay within `RADIUS` on wide screens. */
const NEAR = 5

/** Walking and running speed, cm per second. */
const WALK_SPEED = 220
const RUN_SPEED = 480

/** Turning speed of the arrow keys, radians per second. */
const TURN_SPEED: number = Math.PI / 2

/** Time constant (s) in which speed and eye height ease toward their goal. */
const EASE = 0.08

/** Speed (cm/s, or 1/100 turn) and eye height offset (cm) below which the walker rests. */
const REST = 1

/** Longest move (cm) between collision checks: shorter than `RADIUS`, so no wall is skipped. */
const MAX_MOVE = 10

/** Rotation (radians) per pixel of pointer movement. */
const LOOK_SPEED = 0.0022

/** Steepest look up or down, radians. */
const MAX_PITCH: number = (85 * Math.PI) / 180

/** Passes that push the walker out of solids, as leaving one may enter the next. */
const PUSH_PASSES = 6

/** Spacing (cm) and count of the rings searched for a free place to stand. */
const SEARCH_STEP = 25
const SEARCH_RINGS = 80

/** Time (ms) after the pointer was freed in which an Esc still belongs to freeing it. */
const ESCAPE_GRACE = 300

/** Moves of the keys by `KeyboardEvent.code`: forward, right, turn left. */
const MOVES: Record<string, [number, number, number]> = {
	KeyW: [1, 0, 0],
	KeyS: [-1, 0, 0],
	KeyA: [0, -1, 0],
	KeyD: [0, 1, 0],
	ArrowUp: [1, 0, 0],
	ArrowDown: [-1, 0, 0],
	ArrowLeft: [0, 0, 1],
	ArrowRight: [0, 0, -1],
}

/** Something to bump into or step on: an outline on the sheet, `bottom` to `top` cm high. */
interface Solid {
	points: Point[]
	bottom: number
	top: number
	/** Bounds of the outline: left, top, right, bottom on the sheet. */
	box: [number, number, number, number]
}

function drawingSolids(drawing: FloorplanDrawingJson): Solid[] {
	const solids: Solid[] = []
	const add = (points: Point[], bottom: number, top: number): void => {
		if (points.length < 3 || top <= bottom) {
			return
		}
		const xs = points.map((p: Point) => p[0])
		const ys = points.map((p: Point) => p[1])
		solids.push({
			points,
			bottom,
			top,
			box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
		})
	}
	drawing.walls.forEach((wall, index: number) => {
		const openings = drawing.openings.filter((opening) => opening.wall === index)
		for (const piece of wallPieces(wall, openings)) {
			add(piece, 0, wall.height)
		}
		for (const opening of openings) {
			const passable = opening.kind !== 'window'
			add(
				openingShape(wall, opening).gap,
				0,
				passable ? Math.min(opening.sill, wall.height) : wall.height,
			)
		}
	})
	for (const pillar of drawing.pillars) {
		add(pillarOutline(pillar), 0, pillar.height)
	}
	for (const partition of drawing.partitions) {
		add(partitionOutline(partition), 0, partition.height)
	}
	for (const stair of drawing.stairs) {
		const { blocks, risers } = stairBlocks(stair)
		for (const block of blocks) {
			add(block.points, 0, (stair.rise / risers) * block.level)
		}
	}
	for (const desk of drawing.desks) {
		add(deskOutline(desk), 0, desk.height)
	}
	for (const group of drawing.desk_groups) {
		for (const index of DESK_GROUP_DESKS) {
			add(deskGroupDesk(group, index), 0, group.height)
		}
	}
	for (const placement of drawing.placements) {
		if (placement.rack_id !== null) {
			add(rackOutline(placement), placement.elevation, rackTop(placement))
		}
	}
	return solids
}

/** True when `p` lies inside `points` (even-odd rule). */
function inside(p: Point, points: Point[]): boolean {
	let odd = false
	points.forEach((a: Point, i: number) => {
		const b = points[(i + 1) % points.length] as Point
		if (
			a[1] > p[1] !== b[1] > p[1] &&
			p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
		) {
			odd = !odd
		}
	})
	return odd
}

/** True when `p` is within `margin` of the solid's bounds. */
function near(p: Point, { box }: Solid, margin: number): boolean {
	return (
		p[0] > box[0] - margin &&
		p[1] > box[1] - margin &&
		p[0] < box[2] + margin &&
		p[1] < box[3] + margin
	)
}

/** Where a walker at `p` is pushed so it no longer overlaps `solid`; `null` when it does not. */
function pushOut(p: Point, solid: Solid): Point | null {
	if (!near(p, solid, RADIUS)) {
		return null
	}
	let nearest: Point = p
	let gap = Number.POSITIVE_INFINITY
	let edge: [Point, Point] | null = null
	solid.points.forEach((a: Point, i: number) => {
		const b = solid.points[(i + 1) % solid.points.length] as Point
		const hit = projectOnSegment(p, a, b)
		if (hit.distance < gap) {
			gap = hit.distance
			nearest = hit.point
			edge = [a, b]
		}
	})
	const within = inside(p, solid.points)
	if (!edge || (!within && gap >= RADIUS - 1e-3)) {
		return null
	}
	let [x, y] = [p[0] - nearest[0], p[1] - nearest[1]]
	if (gap < 1e-6) {
		// Right on the edge: leave square to it, on the side that is outside.
		const [a, b] = edge as [Point, Point]
		const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
		;[x, y] = [(b[1] - a[1]) / length, (a[0] - b[0]) / length]
		const out = !inside([nearest[0] + x * 0.01, nearest[1] + y * 0.01], solid.points)
		return [nearest[0] + (out ? x : -x) * RADIUS, nearest[1] + (out ? y : -y) * RADIUS]
	}
	const scale = ((within ? -1 : 1) * RADIUS) / gap
	return [nearest[0] + x * scale, nearest[1] + y * scale]
}

export interface Walk {
	/** Walks on in another version of the drawing, e.g. with other layers shown. */
	setDrawing: (drawing: FloorplanDrawingJson) => void
	/** Moves the camera by the held keys; true asks for another frame. */
	on_frame: (seconds: number) => boolean
	/** Where the walker stands on the sheet. */
	position: () => Point
	/** Frees the pointer and gives the camera's lens back. */
	stop: () => void
}

/** Puts `camera` at eye height on `drawing`, at the free place nearest to `at`. */
export function startWalk(options: {
	camera: PerspectiveCamera
	canvas: HTMLCanvasElement
	drawing: FloorplanDrawingJson
	at: Point
	/** Heading, radians counterclockwise seen from above; 0 looks to the plan's top. */
	yaw: number
	render: () => void
	/** Runs whenever the walker moves or looks around. */
	on_move: () => void
	/** Runs on Esc with the pointer free; the owner then calls `stop`. */
	on_leave: () => void
}): Walk {
	const { camera, canvas, render } = options
	const lens = { fov: camera.fov, near: camera.near }
	const rotation = new Euler(0, 0, 0, 'YXZ')
	const held = new Set<string>()
	let drawing = options.drawing
	let solids = drawingSolids(drawing)
	let at = options.at
	let ground = 0
	let eye = EYE
	let yaw = options.yaw
	let pitch = 0
	/** Speeds forward and to the right, cm/s, and of the turn, radians/s. */
	let speed: [number, number, number] = [0, 0, 0]
	let running = false
	let drag: { id: number; x: number; y: number } | null = null
	let freedAt = Number.NEGATIVE_INFINITY

	const locked = (): boolean => document.pointerLockElement === canvas

	const blocks = (solid: Solid): boolean =>
		solid.top > ground + STEP && solid.bottom < ground + HEADROOM

	const onSheet = (p: Point): Point => [
		Math.min(drawing.width, Math.max(0, p[0])),
		Math.min(drawing.height, Math.max(0, p[1])),
	]

	/** `p` pushed out of everything around it; `null` where there is no room to stand. */
	const settle = (p: Point): Point | null => {
		let place = onSheet(p)
		for (let pass = 0; pass < PUSH_PASSES; pass++) {
			let free = true
			for (const solid of solids) {
				const pushed = blocks(solid) ? pushOut(place, solid) : null
				if (pushed) {
					place = onSheet(pushed)
					free = false
				}
			}
			if (free) {
				return place
			}
		}
		return null
	}

	/** Height of the highest step under `p` that the walker reaches from where it stands. */
	const groundAt = (p: Point): number =>
		solids.reduce(
			(height: number, solid: Solid) =>
				solid.top > height &&
				solid.top <= ground + STEP &&
				near(p, solid, 0) &&
				inside(p, solid.points)
					? solid.top
					: height,
			0,
		)

	/** The free place nearest to `p`, searched in rings around it. */
	const freePlace = (p: Point): Point => {
		const start = onSheet(p)
		for (let ring = 0; ring <= SEARCH_RINGS; ring++) {
			const count = Math.max(1, ring * 6)
			for (let i = 0; i < count; i++) {
				const angle = (2 * Math.PI * i) / count
				const place = settle([
					start[0] + Math.cos(angle) * ring * SEARCH_STEP,
					start[1] + Math.sin(angle) * ring * SEARCH_STEP,
				])
				if (place) {
					return place
				}
			}
		}
		return start
	}

	const place = (): void => {
		camera.position.set(at[0], eye, at[1])
		camera.quaternion.setFromEuler(rotation.set(pitch, yaw, 0))
	}

	const look = (dx: number, dy: number): void => {
		yaw -= dx * LOOK_SPEED
		pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch - dy * LOOK_SPEED))
		place()
		options.on_move()
		render()
	}

	/** Moves by `dx`, `dy` cm, sliding along what is in the way. */
	const move = (dx: number, dy: number): void => {
		const parts = Math.ceil(Math.hypot(dx, dy) / MAX_MOVE)
		for (let i = 0; i < parts; i++) {
			const next = settle([at[0] + dx / parts, at[1] + dy / parts])
			if (!next) {
				return
			}
			at = next
			ground = groundAt(at)
		}
	}

	const on_frame = (seconds: number): boolean => {
		let [forward, right, turn] = [0, 0, 0]
		for (const code of held) {
			const [f, r, l] = MOVES[code] as [number, number, number]
			forward += f
			right += r
			turn += l
		}
		// Diagonals go no faster than straight on; two keys of one direction count once.
		const pace = (running ? RUN_SPEED : WALK_SPEED) / Math.max(1, Math.hypot(forward, right))
		const goal = [forward * pace, right * pace, Math.sign(turn) * TURN_SPEED]
		const blend = 1 - Math.exp(-seconds / EASE)
		speed = speed.map((v: number, i: number) => {
			const next = v + ((goal[i] as number) - v) * blend
			return goal[i] === 0 && Math.abs(next) < (i === 2 ? REST / 100 : REST) ? 0 : next
		}) as [number, number, number]
		const rise = ground + EYE - eye
		if (speed.every((v: number) => v === 0) && rise === 0) {
			return false
		}
		yaw += speed[2] * seconds
		const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
		move(
			(-sin * speed[0] + cos * speed[1]) * seconds,
			(-cos * speed[0] - sin * speed[1]) * seconds,
		)
		const climb = ground + EYE - eye
		eye = Math.abs(climb) < REST ? ground + EYE : eye + climb * blend
		place()
		options.on_move()
		return true
	}

	const onKeyDown = (e: KeyboardEvent): void => {
		running = e.shiftKey
		if (e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) {
			return
		}
		if (e.key === 'Escape') {
			if (!locked() && !e.defaultPrevented && performance.now() - freedAt > ESCAPE_GRACE) {
				options.on_leave()
			}
			return
		}
		if (e.code in MOVES) {
			e.preventDefault()
			held.add(e.code)
			render()
		}
	}

	const onKeyUp = (e: KeyboardEvent): void => {
		running = e.shiftKey
		held.delete(e.code)
	}

	const onBlur = (): void => {
		held.clear()
		running = false
	}

	/** Captures the pointer; refused (no permission, too soon after Esc), drags look around. */
	const lock = (): void => {
		if (typeof canvas.requestPointerLock === 'function') {
			// Older browsers return nothing instead of a promise.
			Promise.resolve(canvas.requestPointerLock()).catch(() => undefined)
		}
	}

	const onPointerDown = (e: PointerEvent): void => {
		if (locked() || drag || (e.pointerType === 'mouse' && e.button !== 0)) {
			return
		}
		canvas.setPointerCapture(e.pointerId)
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
		if (e.pointerType === 'mouse') {
			lock()
		}
	}

	const onPointerMove = (e: PointerEvent): void => {
		if (locked()) {
			look(e.movementX, e.movementY)
		} else if (drag?.id === e.pointerId) {
			look(e.clientX - drag.x, e.clientY - drag.y)
			drag.x = e.clientX
			drag.y = e.clientY
		}
	}

	const onPointerEnd = (e: PointerEvent): void => {
		if (drag?.id === e.pointerId) {
			drag = null
		}
	}

	const onLockChange = (): void => {
		drag = null
		if (!locked()) {
			freedAt = performance.now()
		}
	}

	const listening = new AbortController()
	const { signal } = listening
	window.addEventListener('keydown', onKeyDown, { signal })
	window.addEventListener('keyup', onKeyUp, { signal })
	window.addEventListener('blur', onBlur, { signal })
	document.addEventListener('pointerlockchange', onLockChange, { signal })
	canvas.addEventListener('pointerdown', onPointerDown, { signal })
	canvas.addEventListener('pointermove', onPointerMove, { signal })
	canvas.addEventListener('pointerup', onPointerEnd, { signal })
	canvas.addEventListener('pointercancel', onPointerEnd, { signal })

	camera.fov = FOV
	camera.near = NEAR
	camera.updateProjectionMatrix()
	at = freePlace(at)
	place()
	lock()
	render()

	return {
		setDrawing: (next: FloorplanDrawingJson): void => {
			drawing = next
			solids = drawingSolids(next)
			at = freePlace(at)
			ground = groundAt(at)
			place()
			render()
		},
		on_frame,
		position: () => at,
		stop: () => {
			listening.abort()
			if (locked()) {
				document.exitPointerLock()
			}
			camera.fov = lens.fov
			camera.near = lens.near
			camera.updateProjectionMatrix()
		},
	}
}
