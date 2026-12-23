/**
 * 3D view of a drawn floor plan, the view's alternative to the 2D stage:
 * the scene of `drawn_plan_scene.ts` under an orbiting camera, with the
 * markers and the room and desk labels as HTML on top, so they keep their
 * screen size and link like on the 2D plan. Loaded on demand with three.js.
 *
 * Drag rotates, right-drag pans, wheel and pinch zoom. On the
 * keyboard W A S D pan, the arrow keys rotate and tilt, Q / E and + / - zoom. The
 * cube in the corner turns with the camera; a click on a face turns the
 * camera to that side. The view renders only when something changed.
 *
 * The walk button swaps the orbiting camera for first person movement
 * (`drawn_plan_walk.ts`, loaded on first use); leaving it orbits the place
 * walked to.
 */
import { IconFocus2, IconWalk } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { createEffect, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js'
import {
	AmbientLight,
	Color,
	DirectionalLight,
	HemisphereLight,
	Matrix4,
	MOUSE,
	type Object3D,
	PerspectiveCamera,
	Raycaster,
	Scene,
	Spherical,
	Vector3,
	WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import type { FloorplanDrawingJson } from '../api/floorplan_drawings'
import { type MessageKey, t } from '../i18n'
import type { PlanLabel } from './drawn_plan'
import type { Point } from './drawn_plan_geometry'
import {
	buildPlanScene,
	markerAnchor,
	type PlanScene,
	type SceneColors,
	tallestWall,
	worldPoint,
} from './drawn_plan_scene'
import type { Walk } from './drawn_plan_walk'
import { InlineError } from './feedback'
import { isOutlet, type OutletPlacement, OutletPopover } from './floorplan_outlet'
import { MarkerGlyph, MarkerName, markerClasses, markerHref, markerTitle } from './plan_markers'
import { typingIn } from './zoom_viewport'

/** Vertical field of view, degrees. */
const FOV = 45

/** Quiet time (ms) after the last frame before hidden markers and labels are dimmed. */
const REST_DELAY = 150

/** Camera movement per frame, relative to its distance, below which it counts as resting. */
const SETTLED = 1e-4

/** Farthest markers and labels shown while walking, cm. */
const WALK_RANGE = 1500

/** Time (s) between checks for hidden markers and labels while walking. */
const WALK_CHECK = 0.2

/** Camera elevation of the starting view, degrees above the floor. */
const START_ELEVATION = 55

/** The camera stays this far (degrees) above the floor. */
const MIN_ELEVATION = 5

/** A camera move: pan right, pan forward, rotate left, tilt up, zoom in; each -1..1. */
type KeyMove = [number, number, number, number, number]

/** Moves of the keys by `KeyboardEvent.code`, the same keys on any layout. */
const KEY_MOVES: Record<string, KeyMove> = {
	KeyW: [0, 1, 0, 0, 0],
	KeyS: [0, -1, 0, 0, 0],
	KeyA: [-1, 0, 0, 0, 0],
	KeyD: [1, 0, 0, 0, 0],
	ArrowLeft: [0, 0, 1, 0, 0],
	ArrowRight: [0, 0, -1, 0, 0],
	ArrowUp: [0, 0, 0, 1, 0],
	ArrowDown: [0, 0, 0, -1, 0],
	KeyQ: [0, 0, 0, 0, 1],
	KeyE: [0, 0, 0, 0, -1],
}

/** Zoom keys by `KeyboardEvent.key`, as + and - sit on different keys per layout. */
const KEY_ZOOM: Record<string, number> = { '+': 1, '=': 1, '-': -1 }

/** Pan speed of the keys, camera distances per second. */
const KEY_PAN_SPEED = 0.55

/** Rotate and tilt speed of the keys, radians per second. */
const KEY_TURN_SPEED: number = Math.PI / 3
const KEY_TILT_SPEED: number = Math.PI / 6

/** Zoom speed of the keys: the distance changes by e^speed per second. */
const KEY_ZOOM_SPEED = 0.8

/** Time constant (s) in which a key move eases toward its speed, on press and release. */
const KEY_EASE = 0.15

/** Speed (fraction of full) below which a released key move stops. */
const KEY_REST = 0.01

/** Time constant (s) in which a click on the view cube turns the camera to its side. */
const TURN_EASE = 0.12

/** Angle (radians) below which a view cube turn snaps to its end. */
const TURN_DONE = 1e-3

/** Rotation (radians) per pixel of a drag on the view cube. */
const CUBE_DRAG_SPEED = 0.012

/** Pointer travel (px) after which a press on the view cube drags instead of clicking. */
const CUBE_DRAG_THRESHOLD = 3

/** Polar angle (radians) below which the camera counts as looking from the top. */
const FROM_TOP: number = (15 * Math.PI) / 180

type Vec = [number, number, number]

/** A face of the view cube: its outward normal and its text's right and down, in the world. */
interface CubeFace {
	label: MessageKey
	/** Azimuth of the camera looking at this side; `null` for the top. */
	theta: number | null
	right: Vec
	down: Vec
	normal: Vec
}

/** The faces of the view cube; the floor's side never shows above the floor. Front is +z, the plan's bottom. */
const CUBE_FACES: CubeFace[] = [
	{
		label: 'drawnPlan.cubeTop',
		theta: null,
		right: [1, 0, 0],
		down: [0, 0, 1],
		normal: [0, 1, 0],
	},
	{
		label: 'drawnPlan.cubeFront',
		theta: 0,
		right: [1, 0, 0],
		down: [0, -1, 0],
		normal: [0, 0, 1],
	},
	{
		label: 'drawnPlan.cubeRight',
		theta: Math.PI / 2,
		right: [0, 0, -1],
		down: [0, -1, 0],
		normal: [1, 0, 0],
	},
	{
		label: 'drawnPlan.cubeBack',
		theta: Math.PI,
		right: [-1, 0, 0],
		down: [0, -1, 0],
		normal: [0, 0, -1],
	},
	{
		label: 'drawnPlan.cubeLeft',
		theta: -Math.PI / 2,
		right: [0, 0, 1],
		down: [0, -1, 0],
		normal: [-1, 0, 0],
	},
]

/**
 * CSS transform of a world basis: CSS has y pointing down, so each vector
 * flips y; then out along the normal to the cube's surface.
 */
function faceTransform(face: CubeFace): string {
	const [u, v, n] = [face.right, face.down, face.normal]
	const columns = [u, v, n].map((c: Vec) => `${c[0]},${-c[1]},${c[2]},0`).join(',')
	return `matrix3d(${columns},0,0,0,1) translateZ(calc(var(--cube-size) / 2))`
}

/** The theme's colors under `host`, as colors three.js can read. */
function sceneColors(host: HTMLElement): SceneColors {
	const probe = document.createElement('span')
	probe.hidden = true
	host.append(probe)
	// A canvas normalizes every CSS color syntax (also `color(srgb …)`) to hex or rgba.
	const context = document.createElement('canvas').getContext('2d')
	const color = (name: string): string => {
		probe.style.color = `var(${name})`
		const computed = getComputedStyle(probe).color
		if (!context) {
			return computed
		}
		context.fillStyle = computed
		return context.fillStyle
	}
	const link = new Color(color('--link'))
	const raised = new Color(color('--bg-raised'))
	const wall = new Color(color('--text-secondary'))
	const surface = new Color(color('--bg-surface'))
	const colors: SceneColors = {
		background: color('--bg-raised'),
		floor: color('--bg-surface'),
		wall: color('--text-secondary'),
		door: color('--text-muted'),
		glass: color('--link'),
		partition: `#${wall.clone().lerp(surface, 0.45).getHexString()}`,
		room: color('--link'),
		stair: color('--bg-hover'),
		tray: color('--warning'),
		desk: color('--bg-raised'),
		deskLinked: `#${raised.clone().lerp(link, 0.25).getHexString()}`,
		rack: color('--border-strong'),
		pole: color('--text-muted'),
		plate: color('--bg-raised'),
		jack: color('--text'),
		edge: color('--text-secondary'),
	}
	probe.remove()
	return colors
}

/** An outlet's open popover, at its marker in fractions of the view (0..1). */
interface OpenOutlet {
	placement: OutletPlacement
	x: number
	y: number
}

/** Everything the view sets up once its container is in the page. */
interface Viewer {
	renderer: WebGLRenderer
	labels: CSS2DRenderer
	scene: Scene
	camera: PerspectiveCamera
	controls: OrbitControls
	/** False while walking: `controls` then leave the camera alone. */
	orbiting: boolean
	render: () => void
	/** Runs once the camera came to rest after rendering. */
	on_rest: (() => void) | null
	/** Runs before each frame with the seconds since the last; true asks for another frame. */
	on_frame: ((seconds: number) => boolean) | null
	dispose: () => void
}

function createViewer(host: HTMLDivElement, background: string): Result<Viewer, Error> {
	const created = Result.try({
		try: () => new WebGLRenderer({ antialias: true }),
		catch: () => new Error(t('drawnPlan.noWebgl')),
	})
	if (Result.isError(created)) {
		return created
	}
	const renderer = created.value
	// Beyond 2x the extra pixels cost frame time but hardly show.
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
	renderer.localClippingEnabled = true
	renderer.domElement.classList.add('drawn-plan-3d-canvas')
	host.append(renderer.domElement)

	const labels = new CSS2DRenderer()
	labels.domElement.classList.add('drawn-plan-3d-labels')
	host.append(labels.domElement)
	// Markers and labels cover the canvas: pass the wheel on, so it zooms over them too.
	labels.domElement.addEventListener(
		'wheel',
		(e: WheelEvent): void => {
			e.preventDefault()
			renderer.domElement.dispatchEvent(new WheelEvent('wheel', e))
		},
		{ passive: false },
	)

	const scene = new Scene()
	scene.background = new Color(background)
	scene.add(new HemisphereLight(0xffffff, 0x444444, 1.4))
	scene.add(new AmbientLight(0xffffff, 0.4))
	const sun = new DirectionalLight(0xffffff, 1.6)
	sun.position.set(-0.6, 1, 0.45)
	scene.add(sun)

	const camera = new PerspectiveCamera(FOV, 1, 1, 10)
	const controls = new OrbitControls(camera, renderer.domElement)
	controls.enableDamping = true
	controls.dampingFactor = 0.1
	controls.maxPolarAngle = ((90 - MIN_ELEVATION) * Math.PI) / 180
	controls.screenSpacePanning = false
	// OrbitControls pans on Shift + left drag; read per press, PAN + Shift rotates instead.
	const leftRotates = (e: PointerEvent): void => {
		controls.mouseButtons.LEFT = e.shiftKey ? MOUSE.PAN : MOUSE.ROTATE
	}
	renderer.domElement.addEventListener('pointerdown', leftRotates, { capture: true })

	let frame = 0
	/** Time of the last frame of a run of frames, -1 before its first. */
	let lastFrame = -1
	let rest: ReturnType<typeof setTimeout> | undefined
	const before = new Vector3()
	const draw = (now: number): void => {
		frame = 0
		before.copy(camera.position)
		const seconds =
			lastFrame < 0 ? 1 / 60 : Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
		lastFrame = now
		const stepping = viewer.on_frame?.(seconds) ?? false
		// Damping keeps the camera moving after a drag: render until it stops.
		const moving = (viewer.orbiting && controls.update()) || stepping
		renderer.render(scene, camera)
		labels.render(scene, camera)
		// Damping fades out slowly: the camera rests once it barely moves.
		const settled =
			!moving ||
			(viewer.orbiting &&
				camera.position.distanceTo(before) < controls.getDistance() * SETTLED)
		if (!settled) {
			clearTimeout(rest)
			rest = undefined
		} else if (rest === undefined) {
			rest = setTimeout(() => {
				rest = undefined
				viewer.on_rest?.()
			}, REST_DELAY)
		}
		if (moving) {
			render()
		} else {
			lastFrame = -1
		}
	}
	const render = (): void => {
		if (frame === 0) {
			frame = requestAnimationFrame(draw)
		}
	}
	controls.addEventListener('change', render)

	const resize = new ResizeObserver(() => {
		const { clientWidth: width, clientHeight: height } = host
		if (width === 0 || height === 0) {
			return
		}
		renderer.setSize(width, height)
		labels.setSize(width, height)
		camera.aspect = width / height
		camera.updateProjectionMatrix()
		render()
	})
	resize.observe(host)

	const viewer: Viewer = {
		renderer,
		labels,
		scene,
		camera,
		controls,
		orbiting: true,
		render,
		on_rest: null,
		on_frame: null,
		dispose: () => {
			cancelAnimationFrame(frame)
			clearTimeout(rest)
			resize.disconnect()
			controls.dispose()
			renderer.domElement.removeEventListener('pointerdown', leftRotates, { capture: true })
			renderer.dispose()
			renderer.forceContextLoss()
			renderer.domElement.remove()
			labels.domElement.remove()
		},
	}
	return Result.ok(viewer)
}

/**
 * Moves the camera by the held keys: `velocity` eases toward their moves and
 * steps the camera each frame. Returns the frame hook and the key handlers.
 */
function keyNavigation(
	viewer: Viewer,
	shown: () => boolean,
	on_start: () => void,
): {
	on_frame: (seconds: number) => boolean
	keydown: (e: KeyboardEvent) => void
	keyup: (e: KeyboardEvent) => void
	stop: () => void
} {
	const { camera, controls } = viewer
	/** Held keys by `KeyboardEvent.code`, with their move. */
	const held = new Map<string, KeyMove>()
	let velocity: KeyMove = [0, 0, 0, 0, 0]
	const offset = new Vector3()
	const forward = new Vector3()
	const right = new Vector3()
	const spherical = new Spherical()

	const on_frame = (seconds: number): boolean => {
		const target: KeyMove = [0, 0, 0, 0, 0]
		for (const move of held.values()) {
			for (let i = 0; i < 5; i++) {
				target[i] += move[i]
			}
		}
		// Diagonal pans go no faster than straight ones; opposite keys cancel.
		const pan = Math.hypot(target[0], target[1])
		if (pan > 1) {
			target[0] /= pan
			target[1] /= pan
		}
		for (let i = 2; i < 5; i++) {
			target[i] = Math.max(-1, Math.min(1, target[i]))
		}
		const blend = 1 - Math.exp(-seconds / KEY_EASE)
		velocity = velocity.map((v: number, i: number) => {
			const next = v + (target[i] - v) * blend
			return held.size === 0 && Math.abs(next) < KEY_REST ? 0 : next
		}) as KeyMove
		const [panX, panY, turn, tilt, zoom] = velocity
		if (velocity.every((v: number) => v === 0)) {
			return false
		}

		const distance = controls.getDistance()
		// Pan along the floor, forward being where the camera looks.
		forward.subVectors(controls.target, camera.position).setY(0)
		if (forward.lengthSq() < 1e-9) {
			forward.set(0, 0, -1)
		}
		forward.normalize()
		right.set(-forward.z, 0, forward.x)
		const step = distance * KEY_PAN_SPEED * seconds
		const shift = right.multiplyScalar(panX * step).addScaledVector(forward, panY * step)
		controls.target.add(shift)
		camera.position.add(shift)

		offset.subVectors(camera.position, controls.target)
		spherical.setFromVector3(offset)
		spherical.theta -= turn * KEY_TURN_SPEED * seconds
		spherical.phi = Math.max(
			Math.max(1e-3, controls.minPolarAngle),
			Math.min(controls.maxPolarAngle, spherical.phi - tilt * KEY_TILT_SPEED * seconds),
		)
		spherical.radius = Math.max(
			controls.minDistance,
			Math.min(
				controls.maxDistance,
				spherical.radius * Math.exp(-zoom * KEY_ZOOM_SPEED * seconds),
			),
		)
		offset.setFromSpherical(spherical)
		camera.position.copy(controls.target).add(offset)
		return true
	}

	const keydown = (e: KeyboardEvent): void => {
		if (e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || !shown()) {
			return
		}
		const zoom = KEY_ZOOM[e.key]
		const move: KeyMove | undefined =
			KEY_MOVES[e.code] ?? (zoom === undefined ? undefined : [0, 0, 0, 0, zoom])
		if (!move) {
			return
		}
		e.preventDefault()
		if (held.size === 0) {
			on_start()
		}
		held.set(e.code, move)
		viewer.render()
	}

	const keyup = (e: KeyboardEvent): void => {
		held.delete(e.code)
	}

	const stop = (): void => {
		held.clear()
		velocity = [0, 0, 0, 0, 0]
	}

	return { on_frame, keydown, keyup, stop }
}

/**
 * Eases the camera around its target toward an azimuth and polar angle, for
 * the view cube. Returns the frame hook, the start and the stop.
 */
function cameraTurn(viewer: Viewer): {
	on_frame: (seconds: number) => boolean
	to: (theta: number, phi: number) => void
	stop: () => void
} {
	const { camera, controls } = viewer
	const offset = new Vector3()
	const spherical = new Spherical()
	let goal: { theta: number; phi: number } | null = null

	const on_frame = (seconds: number): boolean => {
		if (!goal) {
			return false
		}
		offset.subVectors(camera.position, controls.target)
		spherical.setFromVector3(offset)
		// The short way round.
		const dTheta = Math.atan2(
			Math.sin(goal.theta - spherical.theta),
			Math.cos(goal.theta - spherical.theta),
		)
		const dPhi = goal.phi - spherical.phi
		const done = Math.abs(dTheta) < TURN_DONE && Math.abs(dPhi) < TURN_DONE
		const blend = done ? 1 : 1 - Math.exp(-seconds / TURN_EASE)
		spherical.theta += dTheta * blend
		spherical.phi += dPhi * blend
		offset.setFromSpherical(spherical)
		camera.position.copy(controls.target).add(offset)
		if (done) {
			goal = null
		}
		return true
	}

	const to = (theta: number, phi: number): void => {
		goal = {
			theta,
			phi: Math.max(
				Math.max(1e-3, controls.minPolarAngle),
				Math.min(controls.maxPolarAngle, phi),
			),
		}
		viewer.render()
	}

	const stop = (): void => {
		goal = null
	}

	return { on_frame, to, stop }
}

/** Points the camera at the sheet's center from the south, the whole sheet in view. */
function frameSheet(viewer: Viewer, sheet: FloorplanDrawingJson): void {
	const { camera, controls } = viewer
	const walls = tallestWall(sheet)
	const extent = Math.max(sheet.width, sheet.height)
	const half = (FOV * Math.PI) / 360
	const elevation = (START_ELEVATION * Math.PI) / 180
	// Seen from above at an angle, the sheet's depth and the walls' height share the frame's height.
	const span = Math.max(
		sheet.height * Math.sin(elevation) + walls * Math.cos(elevation),
		sheet.width / Math.max(0.1, camera.aspect),
	)
	const reach = (span / 2 / Math.tan(half)) * 1.1
	controls.target.set(sheet.width / 2, 0, sheet.height / 2)
	camera.position.set(
		sheet.width / 2,
		Math.sin(elevation) * reach,
		sheet.height / 2 + Math.cos(elevation) * reach,
	)
	camera.near = Math.max(1, extent / 5000)
	camera.far = extent * 20 + walls * 10
	camera.updateProjectionMatrix()
	controls.minDistance = 50
	controls.maxDistance = extent * 6
	controls.update()
	viewer.render()
}

/**
 * The 3D view: the canvas with the markers and `labels` on top and the
 * bar below with Reset view and the owner's `bar` items (the mode toggle).
 */
export default function DrawnPlan3D(props: {
	drawing: FloorplanDrawingJson
	labels: PlanLabel[]
	/** Opacity of the reference image, 0..1; `null` hides it. */
	reference_opacity: number | null
	/** Extra controls in the bar. */
	bar?: JSX.Element
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [outlet, setOutlet] = createSignal<OpenOutlet | null>(null)
	let host: HTMLDivElement | undefined
	let viewer: Viewer | undefined
	/** Read from the theme once: reading forces style recalculations. */
	let colors: SceneColors | undefined
	const [ready, setReady] = createSignal(false)
	/** What hides the markers and labels behind it, and the pinned markers and labels. */
	let occluders: Object3D[] = []
	let pins: CSS2DObject[] = []
	let cube: HTMLDivElement | undefined
	let cubeTurn: ReturnType<typeof cameraTurn> | undefined
	const cubeRotation = new Matrix4()
	/** The orbiting camera seen from its target, as walking started. */
	const orbitOffset = new Vector3()
	const flipY = new Matrix4().makeScale(1, -1, 1)

	/** Turns the view cube like the scene: the camera's inverse rotation, in CSS's y-down axes. */
	const orientCube = (): void => {
		if (!viewer || !cube) {
			return
		}
		cubeRotation.makeRotationFromQuaternion(viewer.camera.quaternion).transpose()
		cubeRotation.premultiply(flipY).multiply(flipY)
		cube.style.transform = `matrix3d(${cubeRotation.elements.join(',')})`
	}

	/** Turns the camera to `face`'s side; the sides keep the tilt, unless seen from the top. */
	const turnTo = (face: CubeFace): void => {
		if (!viewer || !cubeTurn) {
			return
		}
		setOutlet(null)
		const at = new Spherical().setFromVector3(
			new Vector3().subVectors(viewer.camera.position, viewer.controls.target),
		)
		if (face.theta === null) {
			// From the top, the nearest quarter turn keeps the plan upright.
			cubeTurn.to(Math.round(at.theta / (Math.PI / 2)) * (Math.PI / 2), 0)
			return
		}
		const phi = at.phi < FROM_TOP ? Math.PI / 2 - (START_ELEVATION * Math.PI) / 180 : at.phi
		cubeTurn.to(face.theta, phi)
	}

	/** A press on the view cube: where it was, and whether it became a drag. */
	let cubePress: { id: number; x: number; y: number; dragged: boolean } | null = null
	const [cubeDragging, setCubeDragging] = createSignal(false)

	const onCubePointerDown = (e: PointerEvent): void => {
		if (e.pointerType === 'mouse' && e.button !== 0) {
			return
		}
		cubePress = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false }
	}

	/** Dragging the cube turns the camera like a drag on the scene. */
	const onCubePointerMove = (e: PointerEvent): void => {
		if (!cubePress || cubePress.id !== e.pointerId || !viewer) {
			return
		}
		const [dx, dy] = [e.clientX - cubePress.x, e.clientY - cubePress.y]
		if (!cubePress.dragged) {
			if (Math.hypot(dx, dy) < CUBE_DRAG_THRESHOLD) {
				return
			}
			// Captured only once dragging, so a plain click still reaches its face.
			cubePress.dragged = true
			;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
			setCubeDragging(true)
			cubeTurn?.stop()
			setOutlet(null)
		}
		cubePress.x = e.clientX
		cubePress.y = e.clientY
		const { camera, controls } = viewer
		const offset = new Vector3().subVectors(camera.position, controls.target)
		const at = new Spherical().setFromVector3(offset)
		at.theta -= dx * CUBE_DRAG_SPEED
		at.phi = Math.max(
			Math.max(1e-3, controls.minPolarAngle),
			Math.min(controls.maxPolarAngle, at.phi - dy * CUBE_DRAG_SPEED),
		)
		camera.position.copy(controls.target).add(offset.setFromSpherical(at))
		viewer.render()
	}

	const onCubePointerUp = (e: PointerEvent): void => {
		if (cubePress?.id === e.pointerId && !cubePress.dragged) {
			cubePress = null
		}
		setCubeDragging(false)
	}

	/** A press that dragged does not also click the face below. */
	const onCubeClickCapture = (e: MouseEvent): void => {
		if (cubePress?.dragged) {
			e.preventDefault()
			e.stopPropagation()
		}
		cubePress = null
	}

	/** First person movement while it is on. */
	let walk: Walk | undefined
	const [walking, setWalking] = createSignal(false)
	const [walkLoading, setWalkLoading] = createSignal(false)
	const [walkError, setWalkError] = createSignal<string | null>(null)
	let disposed = false
	let stopKeys: (() => void) | undefined
	/** Seconds walked since the last check for hidden markers and labels. */
	let unchecked = 0

	/** Back to the orbiting camera, turned and tilted as before, around the place walked to. */
	const leaveWalk = (): void => {
		if (!viewer || !walk) {
			return
		}
		const { camera, controls } = viewer
		const [x, z] = walk.position()
		walk.stop()
		walk = undefined
		setWalking(false)
		setOutlet(null)
		const target = new Vector3(x, 0, z)
		camera.position.copy(orbitOffset).add(target)
		controls.target.copy(target)
		controls.enabled = true
		viewer.orbiting = true
		viewer.render()
	}

	/** Loads the walk mode on first use and starts it where the camera looks. */
	const enterWalk = async (): Promise<void> => {
		if (walkLoading()) {
			return
		}
		setWalkError(null)
		setWalkLoading(true)
		const loaded = await Result.tryPromise({
			try: () => import('./drawn_plan_walk'),
			catch: () => new Error(t('drawnPlan.walkFailed')),
		})
		if (disposed || !viewer) {
			return
		}
		setWalkLoading(false)
		if (Result.isError(loaded)) {
			setWalkError(loaded.error.message)
			return
		}
		const { camera, controls, renderer, render } = viewer
		cubeTurn?.stop()
		stopKeys?.()
		setOutlet(null)
		orbitOffset.subVectors(camera.position, controls.target)
		controls.enabled = false
		viewer.orbiting = false
		walk = loaded.value.startWalk({
			camera,
			canvas: renderer.domElement,
			drawing: props.drawing,
			at: [controls.target.x, controls.target.z],
			yaw: controls.getAzimuthalAngle(),
			render,
			on_move: () => setOutlet(null),
			on_leave: () => {
				// Esc closes an open outlet popover first.
				if (outlet() === null) {
					leaveWalk()
				}
			},
		})
		setWalking(true)
		dimHidden()
	}

	/** Dims the markers and labels the walls hide from the camera, and while walking the far ones. */
	const dimHidden = (): void => {
		if (!viewer) {
			return
		}
		const eye = viewer.camera.position
		const ray = new Raycaster()
		const at = new Vector3()
		for (const pin of pins) {
			pin.getWorldPosition(at)
			const length = at.distanceTo(eye)
			if (walking() && length > WALK_RANGE) {
				pin.element.classList.add('drawn-plan-3d-hidden')
				continue
			}
			ray.set(eye, at.sub(eye).normalize())
			ray.far = Math.max(0, length - 1)
			const hidden = ray.intersectObjects(occluders, false).length > 0
			pin.element.classList.toggle('drawn-plan-3d-hidden', hidden)
		}
	}

	onMount(() => {
		if (!host) {
			return
		}
		colors = sceneColors(host)
		const created = createViewer(host, colors.background)
		if (Result.isError(created)) {
			setError(created.error.message)
			return
		}
		viewer = created.value
		viewer.on_rest = dimHidden
		const turn = cameraTurn(viewer)
		cubeTurn = turn
		// Moving the camera leaves an open outlet popover behind its marker: close it.
		viewer.controls.addEventListener('start', () => {
			turn.stop()
			setOutlet(null)
		})
		const frame = host
		const keys = keyNavigation(
			viewer,
			() => !walking() && frame.getClientRects().length > 0,
			() => {
				turn.stop()
				setOutlet(null)
			},
		)
		stopKeys = keys.stop
		viewer.on_frame = (seconds: number): boolean => {
			if (walk) {
				const moved = walk.on_frame(seconds)
				unchecked += seconds
				if (moved && unchecked > WALK_CHECK) {
					unchecked = 0
					dimHidden()
				}
				return moved
			}
			const keyed = keys.on_frame(seconds)
			return turn.on_frame(seconds) || keyed
		}
		viewer.controls.addEventListener('change', orientCube)
		window.addEventListener('keydown', keys.keydown)
		window.addEventListener('keyup', keys.keyup)
		window.addEventListener('blur', keys.stop)
		onCleanup(() => {
			window.removeEventListener('keydown', keys.keydown)
			window.removeEventListener('keyup', keys.keyup)
			window.removeEventListener('blur', keys.stop)
		})
		setReady(true)
		frameSheet(viewer, props.drawing)
		orientCube()
	})
	onCleanup(() => {
		disposed = true
		walk?.stop()
		viewer?.dispose()
	})

	/** Opens the popover of `placement` under its marker `el`. */
	const openOutlet = (placement: OutletPlacement, el: HTMLElement): void => {
		const box = host?.getBoundingClientRect()
		const at = el.getBoundingClientRect()
		if (!box || box.width === 0 || box.height === 0) {
			return
		}
		setOutlet({
			placement,
			x: (at.left + at.width / 2 - box.left) / box.width,
			y: (at.top + at.height / 2 - box.top) / box.height,
		})
	}

	// The scene: rebuilt when the plan changes.
	createEffect(() => {
		if (!ready() || !viewer || !colors) {
			return
		}
		const current = viewer
		const built: PlanScene = buildPlanScene(props.drawing, colors, () => current.render())
		current.scene.add(built.root)
		occluders = built.occluders
		walk?.setDrawing(props.drawing)
		// On its own, so showing, hiding or fading the image rebuilds nothing.
		createEffect(() => {
			built.setReferenceOpacity(props.reference_opacity)
			current.render()
		})
		onCleanup(() => {
			occluders = []
			current.scene.remove(built.root)
			built.dispose()
			current.render()
		})
	})

	// Markers and labels as HTML pinned to the scene.
	createEffect(() => {
		if (!ready() || !viewer) {
			return
		}
		const current = viewer
		const pinned: CSS2DObject[] = []
		const pin = (el: HTMLElement, at: Point, height: number): void => {
			const object = new CSS2DObject(el)
			object.position.copy(worldPoint(at, height))
			current.scene.add(object)
			pinned.push(object)
		}
		for (const label of props.labels) {
			const classList = { 'drawn-plan-name-desk': label.kind === 'desk' }
			const el = (
				label.location_id === null ? (
					<span class="drawn-plan-name" classList={classList}>
						{label.text}
					</span>
				) : (
					<a
						href={`/locations/${label.location_id}`}
						class="drawn-plan-name"
						classList={classList}
						title={label.text}
						draggable={false}
					>
						{label.text}
					</a>
				)
			) as HTMLElement
			pin(el, label.at, label.height + 2)
		}
		for (const placement of props.drawing.placements) {
			const outletPlacement = isOutlet(placement) ? placement : null
			const glyph = (): JSX.Element => (
				<>
					<MarkerGlyph placement={placement} size={16} />
					<MarkerName placement={placement} />
				</>
			)
			const el = (
				outletPlacement ? (
					<button
						type="button"
						class="floorplan-marker"
						classList={markerClasses(placement)}
						title={markerTitle(placement)}
						aria-label={markerTitle(placement)}
						onClick={(e: MouseEvent): void =>
							openOutlet(outletPlacement, e.currentTarget as HTMLElement)
						}
					>
						{glyph()}
					</button>
				) : (
					<a
						href={markerHref(placement)}
						class="floorplan-marker"
						classList={markerClasses(placement)}
						title={markerTitle(placement)}
						aria-label={markerTitle(placement)}
						draggable={false}
					>
						{glyph()}
					</a>
				)
			) as HTMLElement
			const anchor = markerAnchor(placement, props.drawing.walls)
			pin(el, anchor.at, anchor.height)
		}
		pins = pinned
		current.render()
		onCleanup(() => {
			pins = []
			for (const object of pinned) {
				current.scene.remove(object)
				object.element.remove()
			}
			current.render()
		})
	})

	return (
		<div class="drawn-plan-3d-frame">
			<Show when={error() === null} fallback={<p class="floorplan-hint">{error()}</p>}>
				<div
					class="drawn-plan-3d"
					classList={{ 'drawn-plan-3d-walking': walking() }}
					ref={host}
				>
					<div
						class="drawn-plan-3d-cube"
						classList={{ 'drawn-plan-3d-cube-dragging': cubeDragging() }}
						onPointerDown={onCubePointerDown}
						onPointerMove={onCubePointerMove}
						onPointerUp={onCubePointerUp}
						onPointerCancel={onCubePointerUp}
						on:click={{ handleEvent: onCubeClickCapture, capture: true }}
					>
						<div class="drawn-plan-3d-cube-body" ref={cube}>
							<For each={CUBE_FACES}>
								{(face: CubeFace): JSX.Element => (
									<button
										type="button"
										class="drawn-plan-3d-cube-face"
										style={{ transform: faceTransform(face) }}
										onClick={(): void => turnTo(face)}
									>
										{t(face.label)}
									</button>
								)}
							</For>
						</div>
					</div>
					<Show when={outlet()}>
						{(open: () => OpenOutlet): JSX.Element => (
							<OutletPopover
								placement={open().placement}
								x={open().x}
								y={open().y}
								on_close={(): void => {
									setOutlet(null)
								}}
							/>
						)}
					</Show>
				</div>
			</Show>
			<div class="zoom-bar">
				<Show when={error() === null}>
					<button
						type="button"
						class="zoom-button drawn-plan-3d-walk"
						classList={{ active: walking() }}
						title={t('drawnPlan.walk')}
						aria-label={t('drawnPlan.walk')}
						aria-pressed={walking()}
						disabled={walkLoading()}
						onClick={(): void => {
							if (walking()) {
								leaveWalk()
							} else {
								void enterWalk()
							}
						}}
					>
						<IconWalk size={16} aria-hidden="true" />
					</button>
					<button
						type="button"
						class="zoom-button"
						title={t('drawnPlan.resetView')}
						aria-label={t('drawnPlan.resetView')}
						onClick={(): void => {
							leaveWalk()
							setOutlet(null)
							if (viewer) {
								frameSheet(viewer, props.drawing)
							}
						}}
					>
						<IconFocus2 size={16} aria-hidden="true" />
					</button>
				</Show>
				<Show when={walking()}>
					<span class="drawn-plan-3d-hint">{t('drawnPlan.walkHint')}</span>
				</Show>
				{props.bar}
			</div>
			<InlineError message={walkError()} />
		</div>
	)
}
