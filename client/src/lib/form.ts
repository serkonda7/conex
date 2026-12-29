/**
 * Shared logic behind the entity add/edit forms: the error/saving/loaded
 * state, loading the record of an edit form, value conversion for the API
 * bodies, and the trim → validate → save → navigate flow.
 *
 * The matching markup lives in `../components/form`.
 */
import { Result } from 'better-result'
import { createResource, createSignal, type Resource, type Setter } from 'solid-js'
import { t } from '../i18n'
import { navigate } from './router'

/** Whether a form was submitted with the Create & Add Another action. */
export function is_add_another_submit(e: SubmitEvent): boolean {
	return (e.submitter as HTMLButtonElement | null)?.value === 'add-another'
}

/** Trimmed text, or `undefined` when blank (create bodies omit the field). */
export function text(value: string): string | undefined {
	const trimmed = value.trim()
	return trimmed === '' ? undefined : trimmed
}

/** A nullable id as a `<select>` value (`''` = none). */
export function id_value(id: number | null | undefined): string {
	return id === null || id === undefined ? '' : String(id)
}

/** Rack position from the field: null when blank, NaN when malformed. */
export function parsePosition(value: string): number | null {
	return value.trim() === '' ? null : Number(value)
}

/** Whether a parsed position is empty or a whole unit number. */
export function validPosition(position: number | null): boolean {
	return position === null || (Number.isInteger(position) && position >= 1)
}

/** Update patch of a create body `T`; see {@link cleared}. */
export type Cleared<T> = {
	[K in keyof T]: undefined extends T[K] ? Exclude<T[K], undefined> | null : T[K]
}

/**
 * Turns a create body into an update patch: omitted (blank) fields become
 * `null`, so saving an edit form clears them on the server.
 */
export function cleared<T extends object>(body: T): Cleared<T> {
	const out: Record<string, unknown> = {}
	for (const [key, value] of Object.entries(body)) {
		out[key] = value === undefined ? null : value
	}
	return out as Cleared<T>
}

/** Error / saving / loaded signals shared by every entity form. */
export interface FormState {
	/** True on edit forms (an `id` was given). */
	editing: boolean
	error: () => string | null
	setError: Setter<string | null>
	saving: () => boolean
	setSaving: Setter<boolean>
	/** Create forms start loaded; edit forms once the record is filled in. */
	loaded: () => boolean
}

/** Creates the state of a create form (no record to load). */
export function useFormState(): FormState {
	const [error, setError] = createSignal<string | null>(null)
	const [saving, setSaving] = createSignal(false)
	return { editing: false, error, setError, saving, setSaving, loaded: () => true }
}

/** {@link FormState} of a form that edits the record `id`, or creates one when omitted. */
export interface EntityFormState<T> extends FormState {
	/** The edited record's id; undefined on create forms. */
	id: number | undefined
	/** The loaded record; stays undefined on create forms. */
	record: Resource<T | null>
}

/**
 * State of a combined add/edit form. With an `id`, the record is loaded
 * once, handed to `fill` to seed the field signals, and the form counts as
 * loaded; a failed load lands in the form's error slot.
 */
export function useEntityForm<T>(opts: {
	id: number | undefined
	load: (id: number) => Promise<Result<T, Error>>
	fill: (row: T) => void
}): EntityFormState<T> {
	const base = useFormState()
	const [loaded, setLoaded] = createSignal(opts.id === undefined)
	const [record] = createResource(
		() => opts.id,
		async (id: number): Promise<T | null> => {
			const res = await opts.load(id)
			if (Result.isError(res)) {
				base.setError(res.error.message)
				return null
			}
			opts.fill(res.value)
			setLoaded(true)
			return res.value
		},
	)
	return { ...base, id: opts.id, editing: opts.id !== undefined, loaded, record }
}

/** Trimmed name handed to `SubmitFormOptions.save`. */
export interface FormValues {
	name: string
}

/** Options for {@link submit_form}. */
export interface SubmitFormOptions<T> {
	form: FormState
	/** Raw name value; trimmed and required. */
	name: string
	/** Allow an empty name for entities that have a display fallback. */
	optionalName?: boolean
	/** Overrides the default "Name is required." message. */
	nameError?: string
	/** Form-specific checks; return a message to abort the submit. */
	validate?: () => string | null
	/** Persists the entity using the trimmed name. */
	save: (values: FormValues) => Promise<Result<T, Error>>
	/** Route opened after a successful save. */
	navigateTo: string
	/** Called with the saved entity instead of navigation for Create & Add Another. */
	onSuccess?: (saved: T) => void
}

/** The first failed check, or null when the name and form checks pass. */
function invalid<T>(opts: SubmitFormOptions<T>, values: FormValues): string | null {
	if (!values.name && opts.optionalName !== true) {
		return opts.nameError ?? t('form.nameRequired')
	}
	return opts.validate?.() ?? null
}

/**
 * Shared create/save flow: trims and requires the name, runs the
 * form-specific checks, flips the saving flag, and routes an API failure
 * into the form's error slot or navigates away.
 */
export async function submit_form<T>(opts: SubmitFormOptions<T>): Promise<void> {
	const { form } = opts
	form.setError(null)
	const values = { name: opts.name.trim() }
	const problem = invalid(opts, values)
	if (problem !== null) {
		form.setError(problem)
		return
	}
	form.setSaving(true)
	const res = await opts.save(values)
	form.setSaving(false)
	if (Result.isError(res)) {
		form.setError(res.error.message)
		return
	}
	if (opts.onSuccess) {
		opts.onSuccess(res.value)
		return
	}
	navigate(opts.navigateTo)
}

/** Options for {@link submit_entity_form}. */
export interface EntitySubmitOptions<B extends object> extends Omit<
	SubmitFormOptions<unknown>,
	'form' | 'save' | 'onSuccess'
> {
	form: EntityFormState<unknown>
	/** The create body; an edit saves it {@link cleared}. */
	body: (values: FormValues) => B
	create: (body: NoInfer<B>) => Promise<Result<unknown, Error>>
	update: (id: number, patch: Cleared<NoInfer<B>>) => Promise<Result<unknown, Error>>
	/** Clears the fields after Create & Add Another. */
	reset?: () => void
}

/**
 * Submit handler body of a combined add/edit form: {@link submit_form} that
 * creates the `body` on a create form and saves it {@link cleared} on an
 * edit form; Create & Add Another stays on the form and calls `reset`.
 */
export async function submit_entity_form<B extends object>(
	e: SubmitEvent,
	opts: EntitySubmitOptions<B>,
): Promise<void> {
	e.preventDefault()
	const { body, create, update, reset, ...rest } = opts
	const id = opts.form.id
	await submit_form({
		...rest,
		save: (values: FormValues) =>
			id === undefined ? create(body(values)) : update(id, cleared(body(values))),
		onSuccess: reset !== undefined && is_add_another_submit(e) ? reset : undefined,
	})
}
