/**
 * Shell of the popovers on a floor plan: placed beside its anchor in a layer
 * over the plan at screen size, with a title row and close button. Takes the
 * focus when it opens; Escape and the close button close it and give the
 * focus back to `trigger`.
 */
import { IconX } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { createEffect, createSignal, type JSX, onCleanup, onMount } from 'solid-js'
import { failed } from '../api/client'
import { t } from '../i18n'

/** Distance (px) of the popover from its anchor. */
const ANCHOR_GAP = 16

/** Least distance (px) of the popover from the layer's edges. */
const EDGE_GAP = 8

/** Size of the popover and of the layer it is placed in, px. */
interface Measured {
	width: number
	layerWidth: number
	layerHeight: number
}

/**
 * Placement in the layer: below or above the anchor, whichever side has
 * more room, as high as that room allows (the body scrolls), and shifted
 * sideways to stay inside the layer.
 */
function popoverStyle(x: number, y: number, box: Measured): JSX.CSSProperties {
	// An anchor panned out of view keeps its popover at the layer's edge.
	const ax = Math.max(0, Math.min(x, 1)) * box.layerWidth
	const ay = Math.max(0, Math.min(y, 1)) * box.layerHeight
	const roomBelow = box.layerHeight - ay - ANCHOR_GAP - EDGE_GAP
	const roomAbove = ay - ANCHOR_GAP - EDGE_GAP
	const below = roomBelow >= roomAbove
	const left = Math.max(
		EDGE_GAP,
		Math.min(ax - box.width / 2, box.layerWidth - EDGE_GAP - box.width),
	)
	return {
		left: `${left}px`,
		...(below
			? { top: `${ay + ANCHOR_GAP}px` }
			: { bottom: `${box.layerHeight - ay + ANCHOR_GAP}px` }),
		'max-height': `${Math.max(below ? roomBelow : roomAbove, 120)}px`,
		visibility: box.width > 0 ? 'visible' : 'hidden',
	}
}

/** `load()`, with a failed request (a rejection) as an error too. */
export async function settled<T>(load: () => Promise<Result<T, Error>>): Promise<Result<T, Error>> {
	try {
		return await load()
	} catch {
		return Result.err(new Error(failed.load('noun.floorplan')))
	}
}

/** Where a popover is anchored and how it closes. */
export interface PopoverAnchor {
	/** Position of the anchor in fractions (0..1) of the layer. */
	x: number
	y: number
	/** What opened the popover; focused again when the user closes it. */
	trigger?: HTMLElement
	on_close: () => void
}

export function FloorplanPopover(
	props: PopoverAnchor & {
		/** Accessible name of the popover. */
		label: string
		title: JSX.Element
		children: JSX.Element
		/** Keeps Escape from closing, e.g. while a dialog of its own is open. */
		escape_blocked?: boolean
	},
): JSX.Element {
	const [measured, setMeasured] = createSignal<Measured>({
		width: 0,
		layerWidth: 0,
		layerHeight: 0,
	})
	let layer!: HTMLDivElement
	let popover!: HTMLDivElement

	const close = (): void => {
		const trigger = props.trigger
		props.on_close()
		if (trigger?.isConnected) {
			trigger.focus({ preventScroll: true })
		}
	}

	onMount(() => {
		const measure = (): void => {
			setMeasured({
				width: popover.offsetWidth,
				layerWidth: layer.clientWidth,
				layerHeight: layer.clientHeight,
			})
		}
		const observer = new ResizeObserver(measure)
		observer.observe(layer)
		observer.observe(popover)
		measure()
		const onKeyDown = (e: KeyboardEvent): void => {
			const inDialog = e.target instanceof Element && e.target.closest('dialog[open]')
			if (e.key === 'Escape' && !e.defaultPrevented && !props.escape_blocked && !inDialog) {
				close()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		onCleanup(() => {
			observer.disconnect()
			window.removeEventListener('keydown', onKeyDown)
		})
	})

	// Once measured: a hidden element cannot take the focus.
	let focused = false
	createEffect(() => {
		if (!focused && measured().width > 0) {
			focused = true
			// After the visibility update of this same batch.
			queueMicrotask(() => popover.focus({ preventScroll: true }))
		}
	})

	return (
		<div class="floorplan-popover-layer" ref={layer}>
			<div
				ref={popover}
				class="floorplan-popover"
				style={popoverStyle(props.x, props.y, measured())}
				role="dialog"
				aria-label={props.label}
				tabIndex={-1}
			>
				<div class="floorplan-popover-header">
					<div class="floorplan-popover-title">{props.title}</div>
					<button
						type="button"
						class="icon-btn"
						aria-label={t('common.close')}
						title={t('common.close')}
						onClick={close}
					>
						<IconX size={14} />
					</button>
				</div>
				<div class="floorplan-popover-body">{props.children}</div>
			</div>
		</div>
	)
}
