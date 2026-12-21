/**
 * Modules (`shared/src/modules.ts`) on the device and VM detail pages: a
 * sheet with a section per attached module, a header dropdown that attaches
 * one, and the dialog that edits or removes one.
 */
import { IconPencil, IconPlus, IconPuzzle, IconX } from '@tabler/icons-solidjs'
import {
	type BackupReport,
	MAX_SOFTWARE_ENTRIES,
	MODULE_KEYS,
	MODULES,
	type ModuleData,
	type ModuleField,
	type ModuleKey,
	type ModuleTarget,
	type ModuleValue,
	moduleAppliesTo,
	type ObjectModules,
	type SoftwareEntry,
} from 'shared/src/schemas'
import { type Accessor, createSignal, For, Index, type JSX, Show } from 'solid-js'
import { remove_object_module, set_object_module } from '../../api/modules'
import { BackupJobs } from '../../components/backup_jobs'
import type { DetailDropdown } from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { TextAreaField, TextField } from '../../components/form'
import type { RowMenuAction } from '../../components/list_page'
import { Modal, ModalFormActions } from '../../components/modal'
import { locale, t, tp } from '../../i18n'
import { moduleFieldLabel, moduleLabel } from '../../i18n/labels'
import { useAction } from '../../lib/resource'
import { can } from '../../lib/session'
import { formatDate } from '../../lib/time'

/** The device or VM whose modules a page shows. */
export interface ModuleObject {
	target: ModuleTarget
	id: number
	name: string
	modules: ObjectModules
}

/** Modules attached to the object, in `MODULE_KEYS` order. */
function attachedOf(object: ModuleObject): ModuleKey[] {
	return MODULE_KEYS.filter((key) => object.modules[key] !== undefined)
}

/**
 * Detail header dropdown that attaches a module the object does not have
 * yet (edit permission only; hidden without actions).
 */
export function moduleDropdown(
	object: ModuleObject | null | undefined,
	onAdd: (key: ModuleKey) => void,
): DetailDropdown {
	const actions: RowMenuAction[] =
		object && can('edit')
			? MODULE_KEYS.filter(
					(key) =>
						moduleAppliesTo(key, object.target) && object.modules[key] === undefined,
				).map((key) => ({
					label: t('module.addAction', { module: moduleLabel(key) }),
					icon: IconPuzzle,
					onSelect: () => onAdd(key),
				}))
			: []
	return { key: 'modules', label: t('module.sheet'), icon: IconPuzzle, actions }
}

export function softwareSummary(value: ModuleValue | undefined, separator = ', '): string {
	return Array.isArray(value) ? value.map(({ name }) => name).join(separator) : '—'
}

/** A stored value as shown in the sheet and the device list; `—` when empty. */
export function displayValue(field: ModuleField, value: ModuleValue | undefined): string {
	if (value === null || value === undefined || value === '') {
		return '—'
	}
	switch (field.kind) {
		case 'software_list':
			return softwareSummary(value, '\n')
		case 'date':
			return formatDate(String(value))
		case 'number': {
			// Imported GB amounts retain precision down to a byte.
			const n = Number(value)
			const digits = Number.isInteger(n) ? 0 : 2
			return new Intl.NumberFormat(locale(), {
				minimumFractionDigits: digits,
				maximumFractionDigits: field.key === 'size_gb' ? 9 : 2,
			}).format(n)
		}
		default:
			return String(value)
	}
}

/** Rental term with the end it gives: "36 months, until 01.12.2029". */
function rentalTerm(data: ModuleData): string {
	if (typeof data.term_months !== 'number') {
		return '—'
	}
	return typeof data.end_date === 'string'
		? tp('module.rental.termUntil', data.term_months, { end: formatDate(data.end_date) })
		: tp('module.rental.termOnly', data.term_months)
}

/**
 * Sheet rows that show more than their own field, with their label; the
 * derived fields they include get no row of their own.
 */
const SHEET_ROWS: Partial<
	Record<ModuleKey, Record<string, { label: () => string; value: (data: ModuleData) => string }>>
> = {
	rental: {
		term_months: { label: () => t('module.rental.term'), value: rentalTerm },
	},
}

/** One attached module: its fields, with an edit button. */
function ModuleSection(props: {
	module: ModuleKey
	data: ModuleData
	onEdit: () => void
}): JSX.Element {
	const label = (): string => moduleLabel(props.module)
	return (
		<section aria-label={label()}>
			<h4>
				{label()}
				<Show when={can('edit')}>
					<button
						type="button"
						class="icon-btn"
						title={t('module.edit', { module: label() })}
						aria-label={t('module.edit', { module: label() })}
						onClick={() => props.onEdit()}
					>
						<IconPencil size={16} />
					</button>
				</Show>
			</h4>
			<dl>
				<For each={MODULES[props.module].fields.filter((f) => !f.derived)}>
					{(field: ModuleField) => {
						if (field.kind === 'backup_report') {
							const report = (): BackupReport | null => {
								const value = props.data[field.key]
								return typeof value === 'object' && !Array.isArray(value)
									? value
									: null
							}
							return (
								<Show when={report()} keyed>
									{(snapshot: BackupReport) => (
										<>
											<dt>{t('terra.jobs')}</dt>
											<dd>
												<BackupJobs report={snapshot} />
											</dd>
										</>
									)}
								</Show>
							)
						}
						const row = SHEET_ROWS[props.module]?.[field.key]
						return (
							<>
								<dt>
									{row ? row.label() : moduleFieldLabel(props.module, field.key)}
								</dt>
								<dd
									classList={{
										'module-multiline':
											field.kind === 'multiline' ||
											field.kind === 'software_list',
									}}
								>
									{row
										? row.value(props.data)
										: displayValue(field, props.data[field.key])}
								</dd>
							</>
						)
					}}
				</For>
			</dl>
		</section>
	)
}

/**
 * Sheet of the object's attached modules (nothing without any), plus the
 * dialog for `editing`: the module being attached or changed.
 */
export function ModuleSheet(props: {
	object: ModuleObject | null | undefined
	editing: ModuleKey | null
	onEdit: (key: ModuleKey | null) => void
}): JSX.Element {
	const attached = (): ModuleKey[] => (props.object ? attachedOf(props.object) : [])
	return (
		<>
			<Show when={attached().length > 0}>
				<section class="spec-sheet module-sheet" aria-label={t('module.sheet')}>
					<For each={attached()}>
						{(key: ModuleKey) => (
							<ModuleSection
								module={key}
								data={props.object?.modules[key] ?? {}}
								onEdit={() => props.onEdit(key)}
							/>
						)}
					</For>
				</section>
			</Show>
			<Show when={props.object && props.editing} keyed>
				{(key: ModuleKey) => (
					<Show when={props.object}>
						{(object: Accessor<ModuleObject>) => (
							<ModuleDialog
								object={object()}
								module={key}
								on_close={() => props.onEdit(null)}
							/>
						)}
					</Show>
				)}
			</Show>
		</>
	)
}

/** Form text of a stored value. */
function inputValue(value: ModuleValue | undefined): string {
	return value === null || value === undefined ? '' : String(value)
}

/** Stored value of a form text: empty is null, number fields hold numbers. */
function storedValue(field: ModuleField, text: string): ModuleValue {
	const value = text.trim()
	if (value === '') {
		return null
	}
	return field.kind === 'number' || field.kind === 'integer' ? Number(value) : value
}

/** Form control of one field, by its kind. */
function FieldInput(props: {
	id: string
	module: ModuleKey
	field: ModuleField
	value: string
	onInput: (value: string) => void
	autofocus: boolean
}): JSX.Element {
	const label = (): string => moduleFieldLabel(props.module, props.field.key)
	return (
		<Show
			when={props.field.kind !== 'multiline'}
			fallback={
				<TextAreaField
					id={props.id}
					label={label()}
					value={props.value}
					onInput={props.onInput}
					rows={3}
					maxLength={4000}
				/>
			}
		>
			<TextField
				id={props.id}
				label={label()}
				value={props.value}
				onInput={props.onInput}
				autofocus={props.autofocus}
				{...(props.field.kind === 'date'
					? { type: 'date' as const }
					: props.field.kind === 'number'
						? {
								type: 'number' as const,
								min: 0,
								step: props.field.key === 'size_gb' ? 1e-9 : 0.01,
							}
						: props.field.kind === 'integer'
							? { type: 'number' as const, min: 0, step: 1 }
							: { maxLength: 200 })}
			/>
		</Show>
	)
}

/**
 * Attaches `module` to the object (when it has none yet) or edits its data;
 * an attached module can be removed with its data.
 */
function ModuleDialog(props: {
	object: ModuleObject
	module: ModuleKey
	on_close: () => void
}): JSX.Element {
	const stored = props.object.modules[props.module]
	// Derived fields are set by the server on save.
	const fields = MODULES[props.module].fields.filter(
		(f) => !f.derived && f.kind !== 'backup_report' && f.kind !== 'software_list',
	)
	const blank = (): SoftwareEntry => ({ name: '', version: '' })
	const applications = stored?.applications
	const original = Array.isArray(applications) ? applications : [blank()]
	const [entries, setEntries] = createSignal(original)
	function focusEntry(index: number): void {
		document.querySelector<HTMLInputElement>(`#software-name-${index}`)?.focus()
	}
	function change(index: number, patch: Partial<SoftwareEntry>): void {
		setEntries((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
	}
	const initial = Object.fromEntries(fields.map((f) => [f.key, inputValue(stored?.[f.key])]))
	const [values, setValues] = createSignal<Record<string, string>>(initial)
	const [error, setError] = createSignal<string | null>(null)
	const action = useAction(setError)
	const label = moduleLabel(props.module)
	const dirty = (): boolean =>
		entries() !== original || fields.some((f) => values()[f.key] !== initial[f.key])

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const data: ModuleData = Object.fromEntries(
			fields.map((f) => [f.key, storedValue(f, values()[f.key] ?? '')]),
		)
		if (props.module === 'software') {
			data.applications = entries()
		}
		const saved = await action.run(() =>
			set_object_module(props.object.target, props.object.id, props.module, {
				...stored,
				...data,
			}),
		)
		if (saved) {
			props.on_close()
		}
	}

	async function handleRemove(): Promise<void> {
		if (
			!window.confirm(t('module.confirmRemove', { module: label, name: props.object.name }))
		) {
			return
		}
		const removed = await action.run(() =>
			remove_object_module(props.object.target, props.object.id, props.module),
		)
		if (removed) {
			props.on_close()
		}
	}

	return (
		<Modal
			title={t(stored ? 'module.editTitle' : 'module.addTitle', {
				module: label,
				name: props.object.name,
			})}
			dirty={dirty()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={(e: SubmitEvent) => void handleSave(e)}>
				<Show when={props.module === 'software'}>
					<div class="software-list">
						<strong>{t('module.software.applications')}</strong>
						<Index each={entries()}>
							{(entry: Accessor<SoftwareEntry>, index: number) => (
								<div class="software-entry">
									<input
										id={`software-name-${index}`}
										aria-label={`${t('module.software.name')} ${index + 1}`}
										placeholder={t('module.software.name')}
										required
										pattern=".*\S.*"
										autofocus={index === 0}
										maxLength={200}
										value={entry().name}
										onInput={(
											event: InputEvent & { currentTarget: HTMLInputElement },
										) => change(index, { name: event.currentTarget.value })}
									/>
									<Show when={entries().length > 1}>
										<button
											type="button"
											class="icon-btn"
											aria-label={t('common.removeValue', {
												value:
													entry().name ||
													`${t('module.software.name')} ${index + 1}`,
											})}
											onClick={() => {
												setEntries((rows) =>
													rows.filter((_, i) => i !== index),
												)
												focusEntry(Math.min(index, entries().length - 1))
											}}
										>
											<IconX size={18} />
										</button>
									</Show>
								</div>
							)}
						</Index>
						<button
							type="button"
							class="btn-outline"
							disabled={entries().length >= MAX_SOFTWARE_ENTRIES}
							onClick={() => {
								setEntries((rows) => [...rows, blank()])
								focusEntry(entries().length - 1)
							}}
						>
							<IconPlus size={16} />
							{t('module.software.add')}
						</button>
					</div>
				</Show>
				<For each={fields}>
					{(field: ModuleField, index: Accessor<number>) => (
						<FieldInput
							id={`module-${props.module}-${field.key}`}
							module={props.module}
							field={field}
							value={values()[field.key] ?? ''}
							onInput={(value: string) =>
								setValues((prev) => ({ ...prev, [field.key]: value }))
							}
							autofocus={index() === 0}
						/>
					)}
				</For>
				<ModalFormActions
					disabled={action.pending()}
					submitLabel={action.pending() ? t('common.saving') : t('common.save')}
					on_close={props.on_close}
					deleteAction={
						<Show when={stored}>
							<button
								type="button"
								class="btn-danger"
								disabled={action.pending()}
								onClick={() => void handleRemove()}
							>
								{t('common.remove')}
							</button>
						</Show>
					}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
