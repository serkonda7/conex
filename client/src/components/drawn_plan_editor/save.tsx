import { IconArrowBackUp, IconArrowForwardUp, IconCheck } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	type Accessor,
	createEffect,
	createSignal,
	type JSX,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { Portal } from 'solid-js/web'
import {
	type FloorplanDrawingJson,
	type FloorplanDrawingPut,
	fetch_drawing,
	put_drawing,
	StaleDrawingError,
} from '../../api/floorplan_drawings'
import { t } from '../../i18n'
import { useAction } from '../../lib/resource'
import { useLeaveGuard } from '../../lib/router'
import { IconLabel } from '../icon_label'
import { createDraftSync, type DraftSync } from './draft_sync'
import { type DrawnPlanEditorProps, toPut } from './model'
import { SaveDialogs } from './save_dialogs'
import type { PlanDraft } from './state'

export interface PlanSave {
	save: {
		pending: Accessor<boolean>
		run: (action: () => Promise<Result<unknown, Error>>) => Promise<boolean>
	}
	justSaved: Accessor<boolean>
	canSave: () => boolean
	onSave: (close: boolean) => Promise<void>
	onCancel: () => void
	/** The refused save, while its dialog is open. */
	conflict: Accessor<Conflict | null>
	overwrite: () => Promise<void>
	loadTheirs: () => Promise<void>
	/** True while their version loads. */
	loading: Accessor<boolean>
	keepEditing: () => void
	drafts: DraftSync
	/** Leaves the editor without deciding on the stored draft. */
	later: () => void
	/** `updated_at` of the plan the editor opened with. */
	loadedAt: number
}

export interface Conflict {
	error: StaleDrawingError
	/** Whether the refused save was Save & close. */
	close: boolean
}

export function createPlanSave(deps: { props: DrawnPlanEditorProps; draft: PlanDraft }): PlanSave {
	const { props } = deps
	const { setError, dirty, dragging, snapshot, setBaseline } = deps.draft

	const save = useAction(setError)
	// Not reactive: `props.drawing` changes after a save.
	const loadedAt = props.drawing.updated_at
	/** `updated_at` the next save is based on. */
	let base = loadedAt
	const drafts = createDraftSync({
		props,
		draft: deps.draft,
		base: () => base,
		setBase: (next: number) => {
			base = next
		},
	})
	const [conflict, setConflict] = createSignal<Conflict | null>(null)
	const loading = useAction(setError)
	const dialogOpen = (): boolean => conflict() !== null || drafts.offer() !== null

	const warnUnload = (e: BeforeUnloadEvent): void => {
		if (dirty()) {
			e.preventDefault()
		}
	}
	// Keys must not edit or save the plan behind a dialog.
	const blockKeys = (e: KeyboardEvent): void => {
		if (dialogOpen() && e.key !== 'Escape') {
			e.stopPropagation()
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
				e.preventDefault()
			}
		}
	}
	onMount(() => {
		window.addEventListener('beforeunload', warnUnload)
		window.addEventListener('keydown', blockKeys, true)
	})
	onCleanup(() => {
		window.removeEventListener('beforeunload', warnUnload)
		window.removeEventListener('keydown', blockKeys, true)
	})
	useLeaveGuard(dirty, () => t('floorplan.confirmCancel'), drafts.discard)

	/** Briefly true after a save that kept the editor open: the button says so. */
	const [justSaved, setJustSaved] = createSignal(false)
	let savedTimer: ReturnType<typeof setTimeout> | undefined
	onCleanup(() => clearTimeout(savedTimer))
	createEffect(() => {
		if (dirty()) {
			setJustSaved(false)
		}
	})
	const canSave = (): boolean => !save.pending() && (dirty() || props.is_new === true)

	async function send(close: boolean, against: number): Promise<void> {
		const body: FloorplanDrawingPut = toPut(snapshot())
		let saved: FloorplanDrawingJson | undefined
		let refused: StaleDrawingError | undefined
		await save.run(async () => {
			const res = await put_drawing(props.drawing.id, { ...body, base_updated_at: against })
			if (Result.isOk(res)) {
				saved = res.value
			} else if (res.error instanceof StaleDrawingError) {
				// The dialog says so, not the inline error.
				refused = res.error
				return Result.ok(undefined)
			}
			return res
		})
		if (refused) {
			props.on_conflict()
			setConflict({ error: refused, close })
		} else if (saved) {
			base = saved.updated_at
			// Edits made while the request ran stay unsaved.
			setBaseline(JSON.stringify(body))
			drafts.saved(close)
			if (!close) {
				clearTimeout(savedTimer)
				setJustSaved(true)
				savedTimer = setTimeout(() => setJustSaved(false), 2000)
			}
			props.on_saved(saved, close)
		}
	}

	async function onSave(close: boolean): Promise<void> {
		if (canSave() && !dragging() && !dialogOpen()) {
			await send(close, base)
		}
	}

	async function overwrite(): Promise<void> {
		const refused = conflict()
		if (refused) {
			setConflict(null)
			// Based on their version: a third change conflicts again.
			await send(refused.close, refused.error.updated_at)
		}
	}

	async function loadTheirs(): Promise<void> {
		// Where the browser cannot keep the changes, losing them needs a yes.
		if (dirty() && !drafts.keep() && !window.confirm(t('floorplan.confirmCancel'))) {
			return
		}
		let fresh: FloorplanDrawingJson | undefined
		await loading.run(async () => {
			const res = await fetch_drawing(props.drawing.id)
			if (Result.isOk(res)) {
				fresh = res.value
			}
			return res
		})
		if (fresh) {
			props.on_reload(fresh)
		} else {
			setConflict(null)
		}
	}

	function onCancel(): void {
		if (!dirty() || window.confirm(t('floorplan.confirmCancel'))) {
			drafts.discard()
			props.on_cancel()
		}
	}

	return {
		save,
		justSaved,
		canSave,
		onSave,
		onCancel,
		conflict,
		overwrite,
		loadTheirs,
		loading: loading.pending,
		keepEditing: () => setConflict(null),
		drafts,
		later: props.on_later,
		loadedAt,
	}
}

/** Undo, redo, Save and Cancel in the page header. */
export function SaveActions(own: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	saving: PlanSave
}): JSX.Element {
	const { props } = own
	const { undoStack, undo, redoStack, redo } = own.draft
	const { justSaved, onSave, canSave, save, onCancel } = own.saving
	return (
		<>
			<SaveDialogs saving={own.saving} />
			<Show when={props.actions_mount}>
				{(mount: () => HTMLElement) => (
					<Portal mount={mount()}>
						<div class="modal-actions">
							<div class="floorplan-history">
								<button
									type="button"
									class="floorplan-history-button"
									aria-label={t('floorplan.undo')}
									title={t('floorplan.undoHint')}
									disabled={undoStack().length === 0}
									onClick={undo}
								>
									<IconArrowBackUp size={16} />
								</button>
								<button
									type="button"
									class="floorplan-history-button"
									aria-label={t('floorplan.redo')}
									title={t('floorplan.redoHint')}
									disabled={redoStack().length === 0}
									onClick={redo}
								>
									<IconArrowForwardUp size={16} />
								</button>
							</div>
							<button
								type="submit"
								class="floorplan-save"
								classList={{ 'floorplan-saved': justSaved() }}
								title={t('floorplan.saveHint')}
								aria-keyshortcuts="Control+S"
								onClick={() => void onSave(false)}
								disabled={!canSave()}
							>
								<Show
									when={justSaved()}
									fallback={
										save.pending() ? t('common.saving') : t('common.save')
									}
								>
									<IconLabel icon={IconCheck}>{t('common.saved')}</IconLabel>
								</Show>
							</button>
							<button
								type="button"
								onClick={() => void onSave(true)}
								disabled={!canSave()}
							>
								{t('floorplan.saveAndClose')}
							</button>
							<span class="visually-hidden" role="status">
								{justSaved() ? t('common.saved') : ''}
							</span>
							<button type="button" onClick={onCancel} disabled={save.pending()}>
								{t('common.cancel')}
							</button>
						</div>
					</Portal>
				)}
			</Show>
		</>
	)
}
