/**
 * Zoomable viewport for an image and anything drawn on it: the floor plan
 * stage and the attachment lightbox.
 *
 * Zoom is view-only: the stage is scaled and shifted with a CSS transform,
 * so coordinates on it stay normalized (0..1) and pointer mapping through
 * `getBoundingClientRect` of the stage keeps working. Overlay pieces scale
 * back by `--inv-zoom` to keep their screen size.
 *
 * The stage zooms by the buttons in the bar below, wheel and pinch,
 * and pans by a drag while zoomed in. Pieces on the stage that take a press
 * for their own drag still pan with the middle mouse button. With `keyPan`
 * (the drawn plan) W A S D pan too, also during a drag or while placing:
 * the pointer is replayed after each step so what follows it keeps up.
 *
 * Every zoomable image uses this component (design decision 0003). It has
 * two layouts:
 *
 * - Shrink-wrapped (default, the floor plan): the viewport is exactly as
 *   large as the image capped in height, so the floor plan's toolbar and
 *   stage bar line up with the image.
 * - Fill (`fill`, the lightbox): a box as wide as the frame and as high as
 *   the image at that width, capped by the viewport's CSS `max-height`
 *   (70vh), with the image fitted, centered and never upscaled. Otherwise a
 *   very narrow, tall image (rack photo) would stay a thin strip when zoomed.
 *
 * Zoom and pan treat each axis on its own: while the zoomed image is smaller
 * than the viewport along an axis it stays centered there; once larger it
 * keeps covering the viewport. Zooming into a tall image first widens it into
 * the empty space and only then crops it.
 */
import { IconZoomIn, IconZoomOut, IconZoomReset } from '@tabler/icons-solidjs'
import { type Accessor, createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js'
import { t } from '../i18n'

/** Zoom range of the stage; 1 fits the whole image. */
const MIN_ZOOM = 1
export const MAX_ZOOM = 8

/**
 * Factor for overlay line widths: lines thin out as the plan zooms in, so
 * zoomed-in detail is not covered by them (1 at 100 %, half from 4x on).
 */
function lineZoom(scale: number): number {
	return Math.max(0.5, Math.min(1, 1 / Math.sqrt(scale)))
}

/** Factor of one zoom button step. */
const ZOOM_STEP = 1.5

/** Pointer travel (px) after which a press on the stage pans instead of clicking. */
const PAN_THRESHOLD = 4

/** Pan speed of the W A S D keys, px per second on screen. */
const KEY_PAN_SPEED = 800

/** Time constant (s) in which a key pan eases toward its speed, on press and release. */
const KEY_PAN_EASE = 0.08

/** Speed (px/s) below which a released key pan stops. */
const KEY_PAN_REST = 5

/** Direction each pan key moves the view in (the stage moves the other way). */
const KEY_PAN: Record<string, [number, number]> = {
	KeyW: [0, -1],
	KeyA: [-1, 0],
	KeyS: [0, 1],
	KeyD: [1, 0],
}

/** True while focus is in a text field or a dialog, which keep their letter keys. */
export function typingIn(target: EventTarget | null): boolean {
	return (
		(target instanceof Element && target.closest('dialog[open]') !== null) ||
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		(target instanceof HTMLElement && target.isContentEditable)
	)
}

/** Normalized box on the stage. */
export interface PlanBox {
	x0: number
	y0: number
	x1: number
	y1: number
}

/** Zoom and pan state of a stage, created by its owner so lists can focus objects. */
export interface StageZoom {
	scale: Accessor<number>
	/** Translation of the scaled stage in the viewport, px. */
	offset: Accessor<{ x: number; y: number }>
	/** Unscaled layout size of the stage, px. */
	size: Accessor<{ width: number; height: number }>
	/** Inner size of the viewport, px; the stage's size until measured. */
	view: Accessor<{ width: number; height: number }>
	/** Zooms by `factor` keeping viewport point (`px`, `py`) in place; the center without one. */
	zoomBy: (factor: number, px?: number, py?: number) => void
	panBy: (dx: number, dy: number) => void
	reset: () => void
	/** Zooms to fit `box` (at least `minScale`) and centers it. */
	focus: (box: PlanBox, minScale?: number) => void
	/** Normalized center of the visible part of the stage. */
	viewCenter: () => [number, number]
	/** Measures the stage; called by `ZoomViewport`. */
	setSize: (width: number, height: number) => void
	/** Measures the viewport; called by `ZoomViewport`. */
	setView: (width: number, height: number) => void
}

function clampZoom(value: number): number {
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

export function createStageZoom(): StageZoom {
	const [scale, setScale] = createSignal(1)
	const [offset, setOffset] = createSignal({ x: 0, y: 0 })
	const [size, setSizeSignal] = createSignal({ width: 0, height: 0 })
	const [measuredView, setMeasuredView] = createSignal({ width: 0, height: 0 })
	const view = (): { width: number; height: number } =>
		measuredView().width > 0 ? measuredView() : size()

	/**
	 * Per axis: a scaled stage smaller than the viewport is centered, a
	 * larger one keeps covering the viewport.
	 */
	function along(viewExtent: number, extent: number, at: number): number {
		return extent <= viewExtent
			? (viewExtent - extent) / 2
			: Math.min(0, Math.max(viewExtent - extent, at))
	}

	function place(nextScale: number, x: number, y: number): void {
		const { width, height } = size()
		const box = view()
		setScale(nextScale)
		setOffset({
			x: along(box.width, width * nextScale, x),
			y: along(box.height, height * nextScale, y),
		})
	}

	const zoom: StageZoom = {
		scale,
		offset,
		size,
		view,
		zoomBy(factor: number, px?: number, py?: number): void {
			const { width, height } = view()
			const [cx, cy] = [px ?? width / 2, py ?? height / 2]
			const next = clampZoom(scale() * factor)
			const ratio = next / scale()
			place(next, cx - (cx - offset().x) * ratio, cy - (cy - offset().y) * ratio)
		},
		panBy(dx: number, dy: number): void {
			place(scale(), offset().x + dx, offset().y + dy)
		},
		reset(): void {
			place(1, 0, 0)
		},
		focus(box: PlanBox, minScale = 1): void {
			const { width, height } = size()
			const shown = view()
			const fit = Math.min(
				0.6 / Math.max(box.x1 - box.x0, 1e-3),
				0.6 / Math.max(box.y1 - box.y0, 1e-3),
			)
			const next = clampZoom(Math.max(minScale, Math.min(fit, MAX_ZOOM)))
			const cx = ((box.x0 + box.x1) / 2) * width * next
			const cy = ((box.y0 + box.y1) / 2) * height * next
			place(next, shown.width / 2 - cx, shown.height / 2 - cy)
		},
		viewCenter(): [number, number] {
			const { width, height } = size()
			if (width === 0 || height === 0) {
				return [0.5, 0.5]
			}
			const shown = view()
			return [
				(shown.width / 2 - offset().x) / (width * scale()),
				(shown.height / 2 - offset().y) / (height * scale()),
			]
		},
		setSize(width: number, height: number): void {
			// A hidden stage still measures 0 × 0; keep the last size so zoom
			// and pan come back unchanged when it is shown again.
			if (width === 0 || height === 0) {
				return
			}
			const before = size()
			setSizeSignal({ width, height })
			if (before.width > 0 && before.width !== width) {
				// Keep the same part of the image in view when the layout resizes.
				const ratio = width / before.width
				place(scale(), offset().x * ratio, offset().y * ratio)
			} else {
				place(scale(), offset().x, offset().y)
			}
		},
		setView(width: number, height: number): void {
			if (width === 0 || height === 0) {
				return
			}
			setMeasuredView({ width, height })
			// Re-centers or re-clamps the stage in the new box.
			place(scale(), offset().x, offset().y)
		},
	}
	return zoom
}

/** Zoom in / out / fit buttons, below the stage or floating over it. */
function ZoomControls(props: {
	zoom: StageZoom
	keyPan?: boolean
	floating?: boolean
}): JSX.Element {
	return (
		<div
			class="zoom-controls"
			classList={{ 'zoom-controls-floating': props.floating }}
			title={t(props.keyPan ? 'zoom.hintKeys' : 'zoom.hint')}
		>
			<button
				type="button"
				class="zoom-button"
				aria-label={t('zoom.in')}
				title={t('zoom.in')}
				disabled={props.zoom.scale() >= MAX_ZOOM}
				onClick={() => props.zoom.zoomBy(ZOOM_STEP)}
			>
				<IconZoomIn size={16} />
			</button>
			<button
				type="button"
				class="zoom-button"
				aria-label={t('zoom.out')}
				title={t('zoom.out')}
				disabled={props.zoom.scale() <= MIN_ZOOM}
				onClick={() => props.zoom.zoomBy(1 / ZOOM_STEP)}
			>
				<IconZoomOut size={16} />
			</button>
			<button
				type="button"
				class="zoom-button"
				aria-label={t('zoom.reset')}
				title={t('zoom.reset')}
				disabled={props.zoom.scale() <= MIN_ZOOM}
				onClick={() => props.zoom.reset()}
			>
				<IconZoomReset size={16} />
			</button>
		</div>
	)
}

/**
 * The stage (`children`) in a viewport that zooms and pans, with the zoom
 * buttons (unless `floatControls`) and the owner's `bar` items below. The frame is as wide as the
 * stage; `class` on the frame sizes its image.
 */
export function ZoomViewport(props: {
	zoom: StageZoom
	children: JSX.Element
	/** Extra class of the frame. */
	class?: string
	/** Items of the bar below, after the zoom buttons. */
	bar?: JSX.Element
	/**
	 * Pieces floating over the viewport at screen size, not zoomed or panned
	 * with the stage; presses on them do not pan.
	 */
	overlay?: JSX.Element
	/** Stage element, to map pointer positions to stage coordinates. */
	ref?: (el: HTMLDivElement) => void
	/** Extra handlers of the stage. */
	handlers?: JSX.HTMLAttributes<HTMLDivElement>
	/** Pointer moves over the viewport, also while not pressed. */
	onPointerMove?: (e: PointerEvent) => void
	onPointerLeave?: () => void
	/** Natural image size: the viewport becomes a box the image is fitted into. */
	fill?: { width: number; height: number }
	/** W A S D pan the stage while it is shown and zoomed in. */
	keyPan?: boolean
	/** Zoom buttons float over the viewport's bottom right instead of the bar. */
	floatControls?: boolean
	/** Any press pans, like the middle button, instead of reaching the piece below. */
	panAll?: boolean
}): JSX.Element {
	let viewport!: HTMLDivElement
	let stage!: HTMLDivElement
	/** Inner size of the viewport, for the `fill` layout. */
	const [viewBox, setViewBox] = createSignal({ width: 0, height: 0 })
	/** As high as the image at the full width, never upscaled. */
	const fillViewportStyle = (fill: { width: number; height: number }): JSX.CSSProperties => {
		const width = viewBox().width
		const height =
			width > 0 ? Math.min(fill.height, (width * fill.height) / fill.width) : fill.height
		return { height: `${height}px` }
	}
	/** The image fitted into the viewport, never upscaled. */
	const fillStageStyle = (fill: { width: number; height: number }): JSX.CSSProperties => {
		const { width, height } = viewBox()
		if (width === 0 || height === 0) {
			return {}
		}
		const fitted = Math.min(width, (height * fill.width) / fill.height, fill.width)
		return { width: `${fitted}px`, height: `${(fitted * fill.height) / fill.width}px` }
	}
	/** Active pointers on the viewport, for pan and pinch. */
	const pointers = new Map<number, { x: number; y: number }>()
	let travelled = 0
	/** A middle-button pan is in progress. */
	const [forcedPan, setForcedPan] = createSignal(false)
	const zoomed = (): boolean => props.zoom.scale() > MIN_ZOOM

	const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
		const box = viewport.getBoundingClientRect()
		return { x: e.clientX - box.left, y: e.clientY - box.top }
	}

	/** Presses inside an open popover on the stage, or on the overlay, are their own. */
	const inPopover = (e: Event): boolean =>
		(e.target as Element).closest('.floorplan-popover, .zoom-overlay') !== null

	const onWheel = (e: WheelEvent): void => {
		// Popovers and the overlay scroll; Ctrl + wheel (trackpad pinch) zooms there too.
		if (inPopover(e) && !e.ctrlKey && !e.metaKey) {
			return
		}
		e.preventDefault()
		const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
		const at = local(e)
		props.zoom.zoomBy(Math.exp(-delta * 0.002), at.x, at.y)
	}

	const onPointerDown = (e: PointerEvent): void => {
		if (inPopover(e)) {
			return
		}
		if (e.pointerType === 'mouse' && e.button !== 0) {
			return
		}
		if (pointers.size === 0) {
			travelled = 0
		}
		pointers.set(e.pointerId, local(e))
		if (zoomed() || pointers.size > 1) {
			// No text selection or native link / image drag while panning.
			e.preventDefault()
		}
	}

	/**
	 * Capture phase, ahead of drag handlers on the stage: a middle-button
	 * press (with `panAll`, any primary press) pans instead of reaching the
	 * piece below.
	 */
	const onPointerDownCapture = (e: PointerEvent): void => {
		const middle = e.pointerType === 'mouse' && e.button === 1
		const primary = e.pointerType !== 'mouse' || e.button === 0
		if (inPopover(e) || !(middle || (props.panAll && primary))) {
			return
		}
		if (!zoomed()) {
			if (props.panAll) {
				// Nothing to pan, but the press still stays off the pieces below.
				e.preventDefault()
				e.stopPropagation()
			}
			return
		}
		e.preventDefault()
		e.stopPropagation()
		pointers.set(e.pointerId, local(e))
		// Pans from the first move; the click after release is swallowed.
		travelled = PAN_THRESHOLD
		setForcedPan(true)
	}

	const onWindowPointerMove = (e: PointerEvent): void => {
		const last = pointers.get(e.pointerId)
		if (!last) {
			return
		}
		const at = local(e)
		if (pointers.size === 2) {
			const [other] = [...pointers.entries()].filter(([id]) => id !== e.pointerId)
			const before = Math.hypot(last.x - other[1].x, last.y - other[1].y)
			const after = Math.hypot(at.x - other[1].x, at.y - other[1].y)
			if (before > 0) {
				props.zoom.zoomBy(after / before, (at.x + other[1].x) / 2, (at.y + other[1].y) / 2)
			}
			travelled += PAN_THRESHOLD
		} else if (zoomed()) {
			travelled += Math.hypot(at.x - last.x, at.y - last.y)
			if (travelled >= PAN_THRESHOLD) {
				props.zoom.panBy(at.x - last.x, at.y - last.y)
			}
		}
		pointers.set(e.pointerId, at)
	}

	const onPointerUp = (e: PointerEvent): void => {
		pointers.delete(e.pointerId)
		if (pointers.size === 0) {
			setForcedPan(false)
		}
	}

	// A press that panned does not also click the piece below.
	const onClickCapture = (e: MouseEvent): void => {
		if (travelled >= PAN_THRESHOLD) {
			e.preventDefault()
			e.stopPropagation()
			travelled = 0
		}
	}

	// --- W A S D pan -------------------------------------------------------

	/** Pan keys held down, by `KeyboardEvent.code` (the same keys on any layout). */
	const held = new Set<string>()
	let frame = 0
	/** Time of the last step, -1 before the first one. */
	let lastFrame = -1
	/** Current key pan velocity, px/s on screen (the stage moves the other way). */
	let velocity = { x: 0, y: 0 }
	/** Last real pointer move, replayed after a key pan step. */
	let lastPointer: PointerEventInit | null = null
	const modifiers = { altKey: false, shiftKey: false, ctrlKey: false, metaKey: false }

	const shown = (): boolean => viewport.getClientRects().length > 0

	const onAnyPointerMove = (e: PointerEvent): void => {
		if (!e.isTrusted) {
			return
		}
		lastPointer = {
			bubbles: true,
			cancelable: true,
			composed: true,
			clientX: e.clientX,
			clientY: e.clientY,
			screenX: e.screenX,
			screenY: e.screenY,
			pointerId: e.pointerId,
			pointerType: e.pointerType,
			isPrimary: e.isPrimary,
			buttons: e.buttons,
		}
	}

	/**
	 * The stage moved under a resting pointer: a move at the same screen
	 * point lets drags, hover and placement previews follow the new spot.
	 */
	const replayPointer = (): void => {
		if (!lastPointer) {
			return
		}
		const { clientX = 0, clientY = 0 } = lastPointer
		const target = document.elementFromPoint(clientX, clientY) ?? document.body
		target.dispatchEvent(new PointerEvent('pointermove', { ...lastPointer, ...modifiers }))
	}

	/** Eases the pan velocity toward the held keys' direction, so starts and stops glide. */
	const step = (now: number): void => {
		const seconds =
			lastFrame < 0 ? 1 / 60 : Math.min(0.05, Math.max(0, (now - lastFrame) / 1000))
		lastFrame = now
		let [x, y] = [0, 0]
		for (const code of held) {
			x += KEY_PAN[code][0]
			y += KEY_PAN[code][1]
		}
		const length = Math.hypot(x, y)
		const target =
			length > 0
				? { x: (x / length) * KEY_PAN_SPEED, y: (y / length) * KEY_PAN_SPEED }
				: { x: 0, y: 0 }
		const blend = 1 - Math.exp(-seconds / KEY_PAN_EASE)
		velocity = {
			x: velocity.x + (target.x - velocity.x) * blend,
			y: velocity.y + (target.y - velocity.y) * blend,
		}
		if (length === 0 && Math.hypot(velocity.x, velocity.y) < KEY_PAN_REST) {
			velocity = { x: 0, y: 0 }
		}
		if ((velocity.x !== 0 || velocity.y !== 0) && shown()) {
			const before = props.zoom.offset()
			props.zoom.panBy(-velocity.x * seconds, -velocity.y * seconds)
			const after = props.zoom.offset()
			// At an edge, drop the speed along that axis so it does not carry on.
			velocity = {
				x: after.x === before.x ? 0 : velocity.x,
				y: after.y === before.y ? 0 : velocity.y,
			}
			if (after.x !== before.x || after.y !== before.y) {
				replayPointer()
			}
		}
		const moving = held.size > 0 || velocity.x !== 0 || velocity.y !== 0
		frame = moving ? requestAnimationFrame(step) : 0
		if (!moving) {
			lastFrame = -1
		}
	}

	const stopKeyPan = (): void => {
		held.clear()
		velocity = { x: 0, y: 0 }
		cancelAnimationFrame(frame)
		frame = 0
		lastFrame = -1
	}

	const onKeyDown = (e: KeyboardEvent): void => {
		Object.assign(modifiers, {
			altKey: e.altKey,
			shiftKey: e.shiftKey,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
		})
		if (!(e.code in KEY_PAN) || e.ctrlKey || e.metaKey || typingIn(e.target)) {
			return
		}
		if (!zoomed() || !shown()) {
			return
		}
		e.preventDefault()
		held.add(e.code)
		if (frame === 0) {
			frame = requestAnimationFrame(step)
		}
	}

	const onKeyUp = (e: KeyboardEvent): void => {
		Object.assign(modifiers, {
			altKey: e.altKey,
			shiftKey: e.shiftKey,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
		})
		held.delete(e.code)
	}

	onMount(() => {
		if (props.keyPan) {
			window.addEventListener('pointermove', onAnyPointerMove, true)
			window.addEventListener('keydown', onKeyDown)
			window.addEventListener('keyup', onKeyUp)
			window.addEventListener('blur', stopKeyPan)
			onCleanup(() => {
				stopKeyPan()
				window.removeEventListener('pointermove', onAnyPointerMove, true)
				window.removeEventListener('keydown', onKeyDown)
				window.removeEventListener('keyup', onKeyUp)
				window.removeEventListener('blur', stopKeyPan)
			})
		}
	})

	onMount(() => {
		// Non-passive, so the wheel does not also scroll or zoom the page.
		viewport.addEventListener('wheel', onWheel, { passive: false })
		viewport.addEventListener('click', onClickCapture, true)
		viewport.addEventListener('pointerdown', onPointerDownCapture, true)
		window.addEventListener('pointermove', onWindowPointerMove)
		window.addEventListener('pointerup', onPointerUp)
		window.addEventListener('pointercancel', onPointerUp)
		const observer = new ResizeObserver(() => {
			const view = { width: viewport.clientWidth, height: viewport.clientHeight }
			setViewBox(view)
			props.zoom.setView(view.width, view.height)
			props.zoom.setSize(stage.offsetWidth, stage.offsetHeight)
		})
		observer.observe(viewport)
		observer.observe(stage)
		onCleanup(() => {
			observer.disconnect()
			viewport.removeEventListener('wheel', onWheel)
			viewport.removeEventListener('click', onClickCapture, true)
			viewport.removeEventListener('pointerdown', onPointerDownCapture, true)
			window.removeEventListener('pointermove', onWindowPointerMove)
			window.removeEventListener('pointerup', onPointerUp)
			window.removeEventListener('pointercancel', onPointerUp)
		})
	})

	return (
		<div
			class={props.class ? `zoom-frame ${props.class}` : 'zoom-frame'}
			classList={{ 'zoom-fill': props.fill !== undefined }}
		>
			<div
				class="zoom-viewport"
				classList={{ zoomed: zoomed() }}
				style={props.fill ? fillViewportStyle(props.fill) : undefined}
				ref={viewport}
				onPointerDown={onPointerDown}
				onPointerMove={(e: PointerEvent) => props.onPointerMove?.(e)}
				onPointerLeave={() => props.onPointerLeave?.()}
			>
				<div
					class="zoom-stage"
					ref={(el: HTMLDivElement) => {
						stage = el
						props.ref?.(el)
					}}
					style={{
						...(props.fill ? fillStageStyle(props.fill) : {}),
						transform: `translate(${props.zoom.offset().x}px, ${props.zoom.offset().y}px) scale(${props.zoom.scale()})`,
						'--inv-zoom': String(1 / props.zoom.scale()),
						'--line-zoom': String(lineZoom(props.zoom.scale())),
					}}
					{...props.handlers}
				>
					{props.children}
				</div>
				<Show when={forcedPan() || props.panAll}>
					<div class="zoom-pan-cover" classList={{ panning: forcedPan() }} />
				</Show>
				<div class="zoom-overlay">
					{props.overlay}
					<Show when={props.floatControls}>
						<ZoomControls zoom={props.zoom} keyPan={props.keyPan} floating />
					</Show>
				</div>
			</div>
			<Show when={!props.floatControls || props.bar}>
				<div class="zoom-bar">
					<Show when={!props.floatControls}>
						<ZoomControls zoom={props.zoom} keyPan={props.keyPan} />
					</Show>
					{props.bar}
				</div>
			</Show>
		</div>
	)
}
