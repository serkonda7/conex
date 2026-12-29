/** The dialogs of a refused save and of a stored draft. */
import { type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import { formatTime } from '../../lib/time'
import { InlineError } from '../feedback'
import { Modal } from '../modal'
import type { StoredDraft } from './drafts'
import type { Conflict, PlanSave } from './save'

export function SaveDialogs(props: { saving: PlanSave }): JSX.Element {
	const { conflict, overwrite, loadTheirs, loading, keepEditing, drafts, later } = props.saving
	return (
		<>
			<Show when={conflict()}>
				{(refused: () => Conflict) => (
					<Modal title={t('floorplan.conflictTitle')} on_close={keepEditing}>
						<p>{refused().error.message}</p>
						<p class="text-muted">{t('floorplan.conflictHint')}</p>
						<div class="modal-actions">
							<button
								type="button"
								disabled={loading()}
								onClick={() => void loadTheirs()}
							>
								{t('floorplan.loadTheirs')}
							</button>
							<button type="button" autofocus onClick={keepEditing}>
								{t('common.cancel')}
							</button>
							<button
								type="button"
								class="btn-danger text-danger"
								disabled={loading()}
								onClick={() => void overwrite()}
							>
								{t('floorplan.overwrite')}
							</button>
						</div>
					</Modal>
				)}
			</Show>
			<Show when={drafts.offer()}>
				{(found: () => StoredDraft) => (
					<Modal title={t('floorplan.draftTitle')} on_close={later}>
						<p>
							{t('floorplan.draftFound', {
								time: formatTime(Math.floor(found().saved_at / 1000)),
							})}
						</p>
						<Show when={found().base !== props.saving.loadedAt}>
							<p class="text-warning">{t('floorplan.draftStale')}</p>
						</Show>
						<InlineError message={drafts.restoreError()} alert />
						<div class="modal-actions">
							<button
								type="button"
								autofocus
								disabled={drafts.restoring()}
								onClick={() => void drafts.restore()}
							>
								{t('floorplan.draftRestore')}
							</button>
							<button type="button" onClick={later}>
								{t('floorplan.draftLater')}
							</button>
							<button
								type="button"
								class="btn-danger text-danger"
								onClick={drafts.drop}
							>
								{t('floorplan.draftDiscard')}
							</button>
						</div>
					</Modal>
				)}
			</Show>
		</>
	)
}
