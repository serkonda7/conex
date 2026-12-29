import { onCleanup, onMount } from 'solid-js'
import type { BulkEdit } from './bulk'
import { BUILD_TILES, type CatalogTile, catalogMode, DRAW_TOOLS, RAIL_TOOLS } from './catalog'
import type { PlanEdits } from './edits'
import type { ItemOps } from './items'
import { type DrawnPlanEditorProps, MAX_TYPED, typingIn } from './model'
import type { PlanSave } from './save'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'
import type { PlanTools } from './tools'

export function createPlanKeys(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	geometry: SelectionGeometry
	edits: PlanEdits
	itemOps: ItemOps
	tools: PlanTools
	saving: PlanSave
	bulk: BulkEdit
}): void {
	const { props } = deps
	const { redo, undo, setSelected, selection, multiple, selected, dragging } = deps.draft
	const {
		drawFrom,
		typed,
		setTyped,
		drawEnd,
		typedLength,
		roomDraft,
		stairDraft,
		chain,
		lineStart,
		spanStart,
		stairPress,
		calibration,
		sequence,
		setChain,
		setLineStart,
		setSpanStart,
		setStairDraft,
		setStairPress,
		setRoomDraft,
		setCalibration,
		setSequence,
		tool,
		setTool,
		setMode,
		marquee,
		dragged,
	} = deps.session
	const { canRotate } = deps.geometry
	const { finishRoom, finishStair } = deps.edits
	const {
		deleteSelected,
		duplicateItems,
		duplicateSelected,
		nudge,
		rotateItems,
		rotateSelected,
	} = deps.itemOps
	const { placePoint } = deps.tools
	const { onSave } = deps.saving

	// --- keys, leave guard ----------------------------------------------------

	/** A mouse button or finger is down: a drag may be under way. */
	let pressed = false
	const press = (): void => {
		pressed = true
	}
	const release = (): void => {
		pressed = false
	}
	const trackRelease = (e: PointerEvent): void => {
		// A release the window never saw, e.g. outside of it.
		if (e.buttons === 0) {
			pressed = false
		}
	}

	/** Picks the drawing tool with `key` like its catalog tile does; again drops it. */
	function pickToolByKey(key: string): boolean {
		const tile = BUILD_TILES.find(
			(entry: CatalogTile) => DRAW_TOOLS[entry.tool].key.toLowerCase() === key.toLowerCase(),
		)
		if (!tile) {
			return false
		}
		if (pressed || dragging() || marquee() || dragged() !== null) {
			return true
		}
		if (tool() === tile.tool) {
			setTool('select')
		} else {
			setMode(catalogMode(tile.tool) ?? 'build')
			setTool(tile.tool)
		}
		return true
	}

	const onKeyDown = (e: KeyboardEvent): void => {
		const mod = e.ctrlKey || e.metaKey
		if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
			e.preventDefault()
			// A field commits its value on blur: commit it before saving.
			if (typingIn(e.target) && e.target instanceof HTMLElement) {
				e.target.blur()
			}
			void onSave(false)
			return
		}
		// Dialogs and the bulk panels keep their keys.
		const inPanel = e.target instanceof Element && e.target.closest('[role="dialog"]') !== null
		if (
			typingIn(e.target) ||
			props.shortcuts ||
			inPanel ||
			document.querySelector('dialog[open]')
		) {
			return
		}
		if (e.key === '?' && !mod && !e.altKey) {
			e.preventDefault()
			props.on_shortcuts(true)
			return
		}
		if (mod && e.key.toLowerCase() === 'z') {
			e.preventDefault()
			if (e.shiftKey) {
				redo()
			} else {
				undo()
			}
			return
		}
		if (mod && e.key.toLowerCase() === 'y') {
			e.preventDefault()
			redo()
			return
		}
		// V drops like Escape, which a fullscreen browser keeps for itself.
		const drop = e.key === 'Escape' || (!mod && !e.altKey && e.key.toLowerCase() === 'v')
		if (drop && deps.bulk.panel()) {
			e.preventDefault()
			deps.bulk.close()
			return
		}
		if (drawFrom() && !mod && !e.altKey) {
			// While drawing, digits type the next line's length.
			const decimal = (e.key === '.' || e.key === ',') && !/[.,]/.test(typed())
			if (/^[0-9]$/.test(e.key) || decimal) {
				e.preventDefault()
				// A digit too many must not pick a tool either.
				if (typed().length < MAX_TYPED) {
					setTyped(typed() + e.key)
				}
				return
			}
			if (e.key === 'Backspace' && typed() !== '') {
				e.preventDefault()
				setTyped(typed().slice(0, -1))
				return
			}
			if (drop && typed() !== '') {
				e.preventDefault()
				setTyped('')
				return
			}
			const end = drawEnd()
			if (e.key === 'Enter' && typedLength() !== null && end) {
				e.preventDefault()
				placePoint(end)
				return
			}
		}
		if (e.key === 'Enter' && roomDraft()) {
			e.preventDefault()
			finishRoom()
			return
		}
		if (e.key === 'Enter' && stairDraft()) {
			e.preventDefault()
			finishStair()
			return
		}
		if (drop || e.key === 'Enter') {
			if (
				chain() ||
				lineStart() ||
				spanStart() ||
				stairDraft() ||
				stairPress() ||
				roomDraft() ||
				calibration() ||
				sequence() !== null
			) {
				e.preventDefault()
				setTyped('')
				setChain(null)
				setLineStart(null)
				setSpanStart(null)
				setStairDraft(null)
				setStairPress(null)
				setRoomDraft(null)
				setCalibration(null)
				setSequence(null)
				return
			}
			if (drop) {
				if (tool() !== 'select') {
					setTool('select')
				} else {
					setSelected(null)
				}
			}
			return
		}
		if ((e.key === 'Delete' || e.key === 'Backspace') && selection().length > 0) {
			e.preventDefault()
			deleteSelected()
			return
		}
		if (mod && e.key.toLowerCase() === 'd') {
			e.preventDefault()
			if (multiple()) {
				duplicateItems()
			} else {
				duplicateSelected()
			}
			return
		}
		if (nudge(e)) {
			e.preventDefault()
			return
		}
		if (!mod && !e.altKey && e.key.toLowerCase() === 'r') {
			const current = selected()
			if (multiple() || (current && canRotate(current))) {
				e.preventDefault()
				if (multiple()) {
					rotateItems()
				} else {
					rotateSelected()
				}
			}
			return
		}
		const rail = RAIL_TOOLS.find((entry) => entry.key.toLowerCase() === e.key.toLowerCase())
		// V already dropped the tool above, like Escape.
		if (rail && rail.tool !== 'select' && !mod && !e.altKey) {
			e.preventDefault()
			setTool(tool() === rail.tool ? 'select' : rail.tool)
			return
		}
		if (!mod && !e.altKey && !e.repeat && pickToolByKey(e.key)) {
			e.preventDefault()
		}
	}
	const listeners = [
		['keydown', onKeyDown],
		['pointerdown', press],
		['pointerup', release],
		['pointercancel', release],
		['pointermove', trackRelease],
		['blur', release],
	] as [string, EventListener][]
	onMount(() => {
		for (const [type, listener] of listeners) {
			window.addEventListener(type, listener, type !== 'keydown' && type !== 'blur')
		}
	})
	onCleanup(() => {
		for (const [type, listener] of listeners) {
			window.removeEventListener(type, listener, type !== 'keydown' && type !== 'blur')
		}
	})
}
