/**
 * Shared building blocks for the entity add/edit forms: the page shell with
 * its error line and action row, and labelled field wrappers.
 *
 * Field ids stay page-specific (`#site-name`, `#site-edit-name`, …) because
 * the e2e tests and the detail-page deep links address them directly.
 */

import { Combobox, type ComboboxOption, MultiCombobox } from '@serkonda7/solid-components'
import type { InputEventAndTarget } from 'shared/src/types'
import { children, type JSX, onMount, Show } from 'solid-js'
import { t, tp } from '../i18n'
import type { FormState } from '../lib/form'
import { type Crumb, navigate, usePageMeta } from '../lib/router'
import { isScoped } from '../lib/session'
import { newObjectTenantId } from '../lib/tenant_context'
import { InlineError, Loading } from './feedback'

/** One `SelectField` entry. */
export type FormOption = ComboboxOption

/** Maps list rows (`{ id, name }`) to `SelectField` options. */
export function row_options(rows: readonly { id: number; name: string }[]): FormOption[] {
	return rows.map((row) => ({ value: row.id, label: row.name }))
}

/** Focuses `el` on mount when `autofocus` is set. */
export function useAutofocus(autofocus: () => boolean | undefined): (el: HTMLElement) => void {
	let target: HTMLElement | undefined
	onMount(() => {
		if (autofocus() === true) {
			target?.focus()
		}
	})
	return (el: HTMLElement): void => {
		target = el
	}
}

/** Muted helper text below a field control. */
export function Hint(props: { id?: string; children: JSX.Element }): JSX.Element {
	return (
		<p class="field-hint" id={props.id}>
			{props.children}
		</p>
	)
}

/** Label + control + hint wrapper, keeping the `for`/`id` pairing in one place.
 * Two-column layout: the label sits in the left column, the control and
 * hint stack in the right column via `.field-control`. */
export function Field(props: {
	label: string
	/** Id of the control; omitted for composite controls that name their own inputs. */
	for?: string
	required?: boolean
	hint?: JSX.Element
	children: JSX.Element
}): JSX.Element {
	return (
		<div class="field">
			<label for={props.for}>
				{props.label}{' '}
				<Show when={props.required}>
					<span class="required" aria-hidden="true">
						*
					</span>
				</Show>
			</label>
			<div class="field-control">
				{props.children}
				{props.hint}
			</div>
		</div>
	)
}

/** Single-line text input; `type` defaults to text. */
export function TextField(props: {
	id: string
	label: string
	value: string
	onInput: (value: string) => void
	/** Committed value (blur, Enter, spinner), e.g. to save on change. */
	onChange?: (value: string) => void
	placeholder?: string
	type?: 'text' | 'password' | 'number' | 'email' | 'tel' | 'date'
	class?: string
	maxLength?: number
	min?: number
	max?: number
	step?: number
	required?: boolean
	disabled?: boolean
	inputmode?: 'numeric' | 'text'
	autocomplete?: string
	autofocus?: boolean
	pattern?: string
	hint?: JSX.Element
}): JSX.Element {
	const ref = useAutofocus(() => props.autofocus)
	return (
		<Field label={props.label} for={props.id} required={props.required} hint={props.hint}>
			<input
				id={props.id}
				ref={ref}
				type={props.type}
				class={props.class}
				placeholder={props.placeholder}
				required={props.required}
				disabled={props.disabled}
				maxLength={props.maxLength}
				min={props.min}
				max={props.max}
				step={props.step}
				pattern={props.pattern}
				inputmode={props.inputmode}
				autocomplete={props.autocomplete}
				data-autofocus={props.autofocus || undefined}
				value={props.value}
				onInput={(e: InputEventAndTarget) => props.onInput(e.currentTarget.value)}
				onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
					props.onChange?.(e.currentTarget.value)
				}
			/>
		</Field>
	)
}

/** Free-text input offering `suggestions` while typing; any other text is fine. */
export function SuggestTextField(props: {
	id: string
	label: string
	value: string
	onInput: (value: string) => void
	suggestions: readonly string[]
	placeholder?: string
	hint?: JSX.Element
}): JSX.Element {
	return (
		<Field label={props.label} for={props.id} hint={props.hint}>
			<Combobox
				id={props.id}
				value={props.value}
				onChange={props.onInput}
				options={props.suggestions.map((value: string) => ({ value, label: value }))}
				placeholder={props.placeholder}
				freeText
			/>
		</Field>
	)
}

/** Multi-line text input. */
export function TextAreaField(props: {
	id: string
	label: string
	value: string
	onInput: (value: string) => void
	placeholder?: string
	rows?: number
	maxLength?: number
	disabled?: boolean
	hint?: JSX.Element
}): JSX.Element {
	return (
		<Field label={props.label} for={props.id} hint={props.hint}>
			<textarea
				id={props.id}
				placeholder={props.placeholder}
				rows={props.rows ?? 4}
				maxLength={props.maxLength}
				disabled={props.disabled}
				value={props.value}
				onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) =>
					props.onInput(e.currentTarget.value)
				}
			/>
		</Field>
	)
}

/** Checkbox in the control column, labelled by the text next to it. */
export function CheckboxField(props: {
	id: string
	label: string
	checked: boolean
	onChange: (checked: boolean) => void
	disabled?: boolean
	/** Shown on hover, e.g. why the box is disabled. */
	title?: string
}): JSX.Element {
	return (
		<div class="field">
			<div class="field-control">
				<label class="field-checkbox-label" title={props.title}>
					<input
						id={props.id}
						type="checkbox"
						checked={props.checked}
						disabled={props.disabled}
						onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
							props.onChange(e.currentTarget.checked)
						}
					/>
					{props.label}
				</label>
			</div>
		</div>
	)
}

/** Labelled on/off switch; the current state is spelled out next to it. */
export function ToggleField(props: {
	id: string
	label: string
	checked: boolean
	onChange: (checked: boolean) => void
	/** State text shown next to the switch when on / off. */
	on_text: string
	off_text: string
	disabled?: boolean
	/** Shown on hover, e.g. why the switch is disabled. */
	title?: string
	autofocus?: boolean
}): JSX.Element {
	const ref = useAutofocus(() => props.autofocus)
	return (
		<div class="field">
			<label for={props.id}>{props.label}</label>
			<div class="field-control">
				<span class="field-toggle" title={props.title}>
					<input
						id={props.id}
						ref={ref}
						type="checkbox"
						role="switch"
						data-autofocus={props.autofocus || undefined}
						aria-checked={props.checked}
						class="toggle"
						checked={props.checked}
						disabled={props.disabled}
						onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
							props.onChange(e.currentTarget.checked)
						}
					/>
					<span aria-hidden="true">{props.checked ? props.on_text : props.off_text}</span>
				</span>
			</div>
		</div>
	)
}

/** Disabled input showing a value the form cannot change, with the reason below. */
export function ReadOnlyField(props: {
	id: string
	label: string
	value: string
	hint?: string
}): JSX.Element {
	return (
		<Field
			label={props.label}
			for={props.id}
			hint={props.hint ? <Hint id={`${props.id}-hint`}>{props.hint}</Hint> : undefined}
		>
			<input
				id={props.id}
				value={props.value}
				disabled
				aria-describedby={props.hint ? `${props.id}-hint` : undefined}
			/>
		</Field>
	)
}

/** Titled group of related fields within a stacked form. */
export function FormSection(props: { title: string; children: JSX.Element }): JSX.Element {
	return (
		<fieldset class="field-fieldset form-section">
			<legend class="form-section-title">{props.title}</legend>
			{props.children}
		</fieldset>
	)
}

/** Required entity name input, optionally autofocused when the form mounts. */
export function NameField(props: {
	id: string
	placeholder?: string
	value: string
	onInput: (value: string) => void
	autofocus?: boolean
	disabled?: boolean
}): JSX.Element {
	return <TextField {...props} label={t('common.name')} required maxLength={100} />
}

/** The optional one-line description every entity form offers. */
export function DescriptionField(props: {
	id: string
	value: string
	onInput: (value: string) => void
	maxLength?: number
}): JSX.Element {
	return (
		<TextField {...props} label={t('common.description')} maxLength={props.maxLength ?? 500} />
	)
}

/** The optional free-text comments field. */
export function CommentsField(props: {
	id: string
	value: string
	onInput: (value: string) => void
}): JSX.Element {
	return (
		<TextAreaField
			{...props}
			label={t('common.comments')}
			placeholder={t('common.commentsPlaceholder')}
			maxLength={2000}
		/>
	)
}

/** Searchable dropdown of `options` (the solid-components `Combobox`), with
 * an optional leading empty choice. The numeric value sits in `data-value`
 * for e2e tests. `reload` refetches the options whenever the list opens, and
 * `add` pins an entry at the end of the list that opens the add form of the
 * option kind, passing the typed search as `?name=`. */
export function SelectField(props: {
	id: string
	label: string
	value: string
	/** Omitted on read-only selects (e.g. placeholders for unbuilt features). */
	onChange?: (value: string) => void
	options: FormOption[]
	/** Label of the empty (`''`) first entry; omit for no empty choice. */
	emptyLabel?: string
	required?: boolean
	disabled?: boolean
	autofocus?: boolean
	describedBy?: string
	hint?: JSX.Element
	/** Options carry a `preview`: floats the preview at the cursor. */
	info?: boolean
	reload?: () => unknown
	/** Entity label and add-form path of the pinned "Add …" entry. */
	add?: { label: string; href: string }
	/** Extra class of the combobox, e.g. `combobox-fit`. */
	class?: string
}): JSX.Element {
	onMount(() => {
		// The page shell also focuses `[data-autofocus]` when the route mounts.
		if (props.autofocus === true) {
			document.querySelector(`#${CSS.escape(props.id)}`)?.setAttribute('data-autofocus', '')
		}
	})

	function openAddForm(name: string): void {
		const href = props.add?.href
		if (href !== undefined) {
			// A nested add form opens in its own browser tab so the opener keeps
			// its typed input. No `noopener`: the popup closes itself on save or
			// cancel, and the opener refetches its options when the list reopens.
			window.open(name === '' ? href : `${href}?name=${encodeURIComponent(name)}`, '_blank')
		}
	}

	return (
		<Field label={props.label} for={props.id} required={props.required} hint={props.hint}>
			<Combobox
				id={props.id}
				class={props.class}
				value={props.value}
				onChange={props.onChange}
				options={props.options}
				emptyLabel={props.emptyLabel}
				required={props.required}
				disabled={props.disabled}
				autofocus={props.autofocus}
				describedBy={props.describedBy}
				onOpen={props.reload}
				onAdd={props.add ? openAddForm : undefined}
				addLabel={props.add ? t('app.navAdd', { label: props.add.label }) : undefined}
				searchLabel={t('common.search')}
				noMatchesLabel={t('common.noMatchingObjects')}
				previewAtCursor={props.info}
			/>
		</Field>
	)
}

/** Searchable multi-select; the picked options show as removable chips,
 * which `sortable` lets the user drag into a new order. */
export function MultiSelectField(props: {
	id: string
	label: string
	values: string[]
	onChange?: (values: string[]) => void
	options: FormOption[]
	required?: boolean
	disabled?: boolean
	hint?: JSX.Element
	reload?: () => unknown
	sortable?: boolean
	/** Rendered at the start of a chip, e.g. a marker on the first one. */
	chipStart?: (value: string, index: number) => JSX.Element
}): JSX.Element {
	return (
		<Field label={props.label} for={props.id} required={props.required} hint={props.hint}>
			<MultiCombobox
				id={props.id}
				values={props.values}
				onChange={props.onChange}
				options={props.options}
				required={props.required}
				disabled={props.disabled}
				onOpen={props.reload}
				searchLabel={t('common.search')}
				noMatchesLabel={t('common.noMatchingObjects')}
				removeLabel={(label: string): string => t('common.removeValue', { value: label })}
				sortable={props.sortable}
				chipStart={props.chipStart}
			/>
		</Field>
	)
}

/** Tenant picker of an edit form, with a "no tenant" choice unless
 * `required`. The page loads the `tenants` so the request starts with the
 * record's. */
export function TenantSelectField(props: {
	id: string
	value: string
	onChange: (value: string) => void
	tenants: readonly { id: number; name: string }[] | undefined
	required?: boolean
}): JSX.Element {
	return (
		<SelectField
			id={props.id}
			label={tp('entity.tenant', 1)}
			required={props.required}
			value={props.value}
			onChange={props.onChange}
			options={row_options(props.tenants ?? [])}
			emptyLabel={props.required ? t('common.selectPlaceholder') : t('common.noTenant')}
		/>
	)
}

/** Create actions. Cancel returns to the page that opened the form, keeping
 * its exact contents (`cancelTo` when there is none); `singleton` drops
 * "Create & Add Another" for one-of-a-kind objects. */
function CreateActions(props: {
	saving: boolean
	cancelTo: string
	singleton?: boolean
	/** Blocks creating (e.g. a required tenant is missing); cancel stays enabled. */
	blocked?: boolean
}): JSX.Element {
	const disabled = (): boolean => props.saving || props.blocked === true
	return (
		<div class="form-actions">
			<div class="btn-group">
				<button type="submit" name="action" value="create" disabled={disabled()}>
					{props.saving ? t('common.creating') : t('common.create')}
				</button>
				<Show when={props.singleton !== true}>
					<button
						type="submit"
						class="btn-outline"
						name="action"
						value="add-another"
						title={t('common.createAndAddAnotherHint')}
						disabled={disabled()}
					>
						{t('common.createAndAddAnother')}
					</button>
				</Show>
			</div>
			<button
				type="button"
				onClick={() => navigate(props.cancelTo, { back: true })}
				disabled={props.saving}
			>
				{t('common.cancel')}
			</button>
		</div>
	)
}

/** Edit actions: save lands on `cancelTo` refreshed, cancel returns as is. */
function EditActions(props: {
	saving: boolean
	cancelTo: string
	onDelete?: () => void
}): JSX.Element {
	return (
		<div class="form-actions">
			<button type="submit" disabled={props.saving}>
				{props.saving ? t('common.saving') : t('common.save')}
			</button>
			<button type="button" onClick={() => navigate(props.cancelTo)} disabled={props.saving}>
				{t('common.cancel')}
			</button>
			<Show when={props.onDelete}>
				<button
					type="button"
					class="btn-danger"
					onClick={() => props.onDelete?.()}
					disabled={props.saving}
				>
					{t('common.delete')}
				</button>
			</Show>
		</div>
	)
}

/**
 * Warning atop an add form whose new object takes its tenant from the top
 * bar (`newObjectTenantId`) while no single tenant is selected there.
 */
function NoTenantWarning(props: { required: boolean }): JSX.Element {
	return (
		<p class="form-warning" role="status">
			{props.required ? t('common.noTenantSelectedRequired') : t('common.noTenantSelected')}
		</p>
	)
}

/**
 * Add/edit page shell: heading, the stacked form with the error line and
 * the create or save actions. Create forms with `tenant` take the new
 * object's tenant from the top bar and warn while none is selected; a
 * `required` tenant also blocks creating. Edit forms (`form.editing`) wait for the
 * record and report its `name` for the document title and breadcrumb bar;
 * `crumbs` are the ancestors when the form belongs to another object (e.g.
 * the rack a shelf sits in).
 * An `aside` (e.g. a live preview of what the form edits) widens the page
 * and sits in a column beside the form, which then shows as a card; on
 * narrow screens it stacks below the form.
 */
export function FormPage(props: {
	form: FormState
	title?: string
	onSubmit: (e: SubmitEvent) => void
	cancelTo: string
	name?: string
	crumbs?: readonly Crumb[]
	loadingText?: string
	/** Create forms: no "Create & Add Another" (also Shift+Enter). */
	singleton?: boolean
	/** Create forms: the new object gets the top-bar tenant (see above). */
	tenant?: 'optional' | 'required'
	/** Create forms: blocks creating for a reason the page shows itself. */
	blocked?: boolean
	/** Edit forms: adds a delete button. */
	onDelete?: () => void
	/** Content of a column beside the form, outside the `<form>`. */
	aside?: JSX.Element
	/** `FormSection`s as flat groups split by rules, like a detail page's spec sheet. */
	flat?: boolean
	children: JSX.Element
}): JSX.Element {
	usePageMeta(() => ({ name: props.name, crumbs: props.crumbs }))
	const tenantMissing = (): boolean =>
		!props.form.editing && props.tenant !== undefined && newObjectTenantId() === null
	// Scoped users cannot create shared objects: they pick one of their tenants.
	const tenantRequired = (): boolean => props.tenant === 'required' || isScoped()
	// Resolved once: reading `props.aside` again would build it again.
	const aside = children(() => props.aside)
	const hasAside = (): boolean => aside() != null
	const form = (): JSX.Element => (
		<form
			class="form-stacked"
			classList={{ card: hasAside(), 'form-flat': props.flat === true }}
			onSubmit={props.onSubmit}
			onKeyDown={(e: KeyboardEvent & { currentTarget: HTMLFormElement }): void => {
				// Shift+Enter = Create & Add Another (newline in a textarea).
				if (
					e.key !== 'Enter' ||
					!e.shiftKey ||
					e.defaultPrevented ||
					e.target instanceof HTMLTextAreaElement
				) {
					return
				}
				const next = e.currentTarget.querySelector<HTMLButtonElement>(
					'button[value="add-another"]',
				)
				if (next && !next.disabled) {
					e.preventDefault()
					e.currentTarget.requestSubmit(next)
				}
			}}
		>
			{props.children}
			<InlineError message={props.form.error()} alert />
			<Show
				when={props.form.editing}
				fallback={
					<CreateActions
						saving={props.form.saving()}
						cancelTo={props.cancelTo}
						singleton={props.singleton}
						blocked={(tenantMissing() && tenantRequired()) || props.blocked === true}
					/>
				}
			>
				<EditActions
					saving={props.form.saving()}
					cancelTo={props.cancelTo}
					onDelete={props.onDelete}
				/>
			</Show>
		</form>
	)
	return (
		<div class="form-page" classList={{ 'form-page-wide': hasAside() }}>
			<Show when={props.title}>
				<h2>{props.title}</h2>
			</Show>
			<Show when={tenantMissing()}>
				<NoTenantWarning required={tenantRequired()} />
			</Show>
			<Show
				when={props.form.loaded()}
				fallback={<Loading message={props.loadingText ?? t('common.loading')} />}
			>
				<Show when={hasAside()} fallback={form()}>
					<div class="form-split">
						{form()}
						<aside class="form-split-aside card">{aside()}</aside>
					</div>
				</Show>
			</Show>
		</div>
	)
}
