/**
 * Restore plan on the device and VM detail pages: the per-system fields of
 * the backup and restore plan (restore order, RTO and RPO, who to call, notes).
 * A sheet that shows the record, and a dialog that replaces it as a whole.
 */
import { IconPencil } from '@tabler/icons-solidjs'
import type { RestoreTarget } from 'server/src/db/restore_plans'
import type { RestorePlanInput } from 'shared/src/schemas'
import { createSignal, type JSX, Show } from 'solid-js'
import {
	clear_restore_plan,
	fetch_restore_plan,
	type RestorePlanRow,
	save_restore_plan,
} from '../../api/restore_plans'
import { InlineError } from '../../components/feedback'
import { TextAreaField, TextField } from '../../components/form'
import { Modal } from '../../components/modal'
import { t } from '../../i18n'
import { createRecord, useAction } from '../../lib/resource'
import { can } from '../../lib/session'

/** A stored value as the sheet shows it; `—` when empty. */
function shown(value: string | number | null | undefined): string {
	return value === null || value === undefined || value === '' ? '—' : String(value)
}

/** Form text of a stored value. */
function inputOf(value: number | null | undefined): string {
	return value === null || value === undefined ? '' : String(value)
}

/** A form number, or null when empty. */
function numberOf(text: string): number | null {
	const value = text.trim()
	return value === '' ? null : Number(value)
}

/** A form text, or null when empty. */
function textOf(text: string): string | null {
	const value = text.trim()
	return value === '' ? null : value
}

/** The restore plan of a device or VM: its sheet and the dialog that edits it. */
export function RestorePlanSheet(props: {
	target: RestoreTarget
	id: number
	name: string
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [editing, setEditing] = createSignal(false)
	const [plan, { refetch }] = createRecord(
		() => props.id,
		(id: number) => fetch_restore_plan(props.target, id),
		setError,
	)
	return (
		<>
			<Show when={can('edit') || plan()}>
				<section class="spec-sheet restore-sheet" aria-label={t('restore.section')}>
					<section>
						<h4>
							{t('restore.section')}
							<Show when={can('edit')}>
								<button
									type="button"
									class="icon-btn"
									title={t('restore.edit')}
									aria-label={t('restore.edit')}
									onClick={() => {
										setError(null)
										setEditing(true)
									}}
								>
									<IconPencil size={16} />
								</button>
							</Show>
						</h4>
						<dl>
							<dt>{t('restore.order')}</dt>
							<dd>{shown(plan()?.restore_order)}</dd>
							<dt>{t('restore.rto')}</dt>
							<dd>{shown(plan()?.rto_minutes)}</dd>
							<dt>{t('restore.rpo')}</dt>
							<dd>{shown(plan()?.rpo_minutes)}</dd>
							<dt>{t('restore.contact')}</dt>
							<dd>{shown(plan()?.contact)}</dd>
							<dt>{t('restore.notes')}</dt>
							<dd class="module-multiline">{shown(plan()?.notes)}</dd>
						</dl>
					</section>
				</section>
			</Show>
			<Show when={editing()}>
				<RestoreDialog
					target={props.target}
					id={props.id}
					name={props.name}
					current={plan() ?? null}
					on_changed={async () => {
						setEditing(false)
						await refetch()
					}}
					on_close={() => setEditing(false)}
				/>
			</Show>
			<InlineError message={error()} />
		</>
	)
}

/** Form values of the dialog: text as typed. */
interface RestoreForm {
	order: string
	rto: string
	rpo: string
	contact: string
	notes: string
}

/** Edits the restore plan as a whole; saving an empty form or clearing removes it. */
function RestoreDialog(props: {
	target: RestoreTarget
	id: number
	name: string
	current: RestorePlanRow | null
	on_changed: () => Promise<void>
	on_close: () => void
}): JSX.Element {
	const initial: RestoreForm = {
		order: inputOf(props.current?.restore_order),
		rto: inputOf(props.current?.rto_minutes),
		rpo: inputOf(props.current?.rpo_minutes),
		contact: props.current?.contact ?? '',
		notes: props.current?.notes ?? '',
	}
	const [values, setValues] = createSignal<RestoreForm>(initial)
	const [error, setError] = createSignal<string | null>(null)
	const action = useAction(setError)
	const dirty = (): boolean => JSON.stringify(values()) !== JSON.stringify(initial)
	const set =
		(key: keyof RestoreForm) =>
		(value: string): void => {
			setValues((prev: RestoreForm) => ({ ...prev, [key]: value }))
		}

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const form = values()
		const input: RestorePlanInput = {
			restore_order: numberOf(form.order),
			rto_minutes: numberOf(form.rto),
			rpo_minutes: numberOf(form.rpo),
			contact: textOf(form.contact),
			notes: textOf(form.notes),
		}
		const saved = await action.run(() => save_restore_plan(props.target, props.id, input))
		if (saved) {
			await props.on_changed()
		}
	}

	async function handleClear(): Promise<void> {
		if (!window.confirm(t('restore.confirmClear', { name: props.name }))) {
			return
		}
		const cleared = await action.run(() => clear_restore_plan(props.target, props.id))
		if (cleared) {
			await props.on_changed()
		}
	}

	return (
		<Modal
			title={t('restore.dialogTitle', { name: props.name })}
			dirty={dirty()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={(e: SubmitEvent) => void handleSave(e)}>
				<TextField
					id="restore-order"
					label={t('restore.order')}
					type="number"
					min={1}
					step={1}
					value={values().order}
					onInput={set('order')}
					autofocus
				/>
				<TextField
					id="restore-rto"
					label={t('restore.rto')}
					type="number"
					min={0}
					step={1}
					value={values().rto}
					onInput={set('rto')}
					hint={t('restore.rtoHint')}
				/>
				<TextField
					id="restore-rpo"
					label={t('restore.rpo')}
					type="number"
					min={0}
					step={1}
					value={values().rpo}
					onInput={set('rpo')}
					hint={t('restore.rpoHint')}
				/>
				<TextField
					id="restore-contact"
					label={t('restore.contact')}
					maxLength={200}
					value={values().contact}
					onInput={set('contact')}
				/>
				<TextAreaField
					id="restore-notes"
					label={t('restore.notes')}
					rows={3}
					maxLength={2000}
					value={values().notes}
					onInput={set('notes')}
				/>
				<div class="modal-actions">
					<button type="submit" disabled={action.pending()}>
						{action.pending() ? t('common.saving') : t('common.save')}
					</button>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
					<Show when={props.current}>
						<button
							type="button"
							class="btn-danger"
							disabled={action.pending()}
							onClick={() => void handleClear()}
						>
							{t('restore.clear')}
						</button>
					</Show>
				</div>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
