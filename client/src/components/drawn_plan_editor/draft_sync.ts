/** Keeps the editor's draft (`drafts`) up to date and offers a stored one. */
import { Result } from 'better-result'
import { type Accessor, createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { t, tp } from '../../i18n'
import { draftKey } from '../../lib/floorplan_draft'
import { removeStored } from '../../lib/storage'
import { draftDiffers, readDraft, resolveDraft, type StoredDraft, writeDraft } from './drafts'
import { type DrawnPlanEditorProps, toPut } from './model'
import type { PlanDraft } from './state'

/** Quiet time after the last change before the draft is written, ms. */
const DEBOUNCE_MS = 1500

export interface DraftSync {
	/** A stored draft awaiting the user's choice; nothing is written meanwhile. */
	offer: Accessor<StoredDraft | null>
	restoring: Accessor<boolean>
	restoreError: Accessor<string | null>
	restore: () => Promise<void>
	drop: () => void
	/** After a save; `close` when the editor closes. */
	saved: (close: boolean) => void
	/** The user discards the changes and leaves. */
	discard: () => void
	/** Stores the changes now; false when not stored. */
	keep: () => boolean
}

export function createDraftSync(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	/** `updated_at` the changes are based on. */
	base: Accessor<number>
	setBase: (base: number) => void
}): DraftSync {
	const { props } = deps
	const { snapshot, dirty, dragging, checkpoint, restore, freshId, setError } = deps.draft
	const key = draftKey(props.drawing.id)

	const stored = key === null ? null : readDraft(key)
	const differs = stored !== null && draftDiffers(stored, JSON.stringify(toPut(snapshot())))
	if (stored && !differs && key !== null) {
		removeStored(key)
	}
	const [offer, setOffer] = createSignal<StoredDraft | null>(differs ? stored : null)
	const [restoring, setRestoring] = createSignal(false)
	const [restoreError, setRestoreError] = createSignal<string | null>(null)

	let timer: ReturnType<typeof setTimeout> | undefined
	/** Set once the editor wrote or restored the stored draft. */
	let owns = false
	/** Set when the editor is on its way out: the stored draft stays as it is. */
	let stopped = false

	function write(): boolean {
		clearTimeout(timer)
		if (key === null || stopped || offer() || !dirty()) {
			return false
		}
		const ok = writeDraft(key, deps.base(), toPut(snapshot()))
		owns ||= ok
		return ok
	}

	function remove(): void {
		clearTimeout(timer)
		if (key !== null) {
			removeStored(key)
		}
		owns = false
	}

	createEffect(() => {
		snapshot()
		clearTimeout(timer)
		if (stopped || offer() || dragging()) {
			return
		}
		if (dirty()) {
			timer = setTimeout(write, DEBOUNCE_MS)
		} else if (owns) {
			// Undone back to the saved plan.
			remove()
		}
	})

	const onHide = (): void => {
		if (document.visibilityState === 'hidden') {
			write()
		}
	}
	onMount(() => {
		window.addEventListener('pagehide', write)
		document.addEventListener('visibilitychange', onHide)
	})
	onCleanup(() => {
		window.removeEventListener('pagehide', write)
		document.removeEventListener('visibilitychange', onHide)
		// E.g. the session timed out: the changes are still wanted.
		write()
		clearTimeout(timer)
	})

	return {
		offer,
		restoring,
		restoreError,
		restore: async (): Promise<void> => {
			const found = offer()
			if (!found || restoring()) {
				return
			}
			setRestoring(true)
			setRestoreError(null)
			const res = await resolveDraft(props.drawing, found, freshId)
			setRestoring(false)
			if (Result.isError(res)) {
				setRestoreError(res.error.message)
				return
			}
			const { state, left_out, reference_gone } = res.value
			// The draft's base: a save conflicts if the plan moved on since.
			deps.setBase(found.base)
			owns = true
			checkpoint()
			restore(state)
			setOffer(null)
			const notes = [
				left_out > 0 ? tp('floorplan.draftDropped', left_out) : null,
				reference_gone ? t('floorplan.draftImageGone') : null,
			].filter((note) => note !== null)
			setError(notes.length > 0 ? notes.join(' ') : null)
		},
		drop: (): void => {
			remove()
			setOffer(null)
		},
		saved: (close: boolean): void => {
			remove()
			if (close) {
				stopped = true
			} else if (dirty()) {
				// Edits made while the request ran.
				timer = setTimeout(write, DEBOUNCE_MS)
			}
		},
		discard: (): void => {
			remove()
			stopped = true
		},
		keep: write,
	}
}
