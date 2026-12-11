/**
 * Modules: optional feature sets (backup tracking, rentals, …) attached to
 * single devices or VMs, each with its own data. Every module is always
 * available; an object without it simply has none attached.
 *
 * A module is defined here in code: the kinds of objects it applies to and
 * its fields. The fields give both the Valibot schema its data is validated
 * with (`moduleDataSchema`) and the form and detail rows the client renders.
 * The data lives in one table (`object_modules`) as jsonb, so adding a module
 * needs no migration: add it to `MODULE_KEYS` and `MODULES`, plus its labels
 * in the client (`client/src/i18n`, `MODULE_FIELD_KEYS` in `labels.ts`).
 */
import * as v from 'valibot'
import { CalendarDateSchema } from './device_type/schema'

export const MODULE_KEYS = ['backup', 'rental'] as const

export type ModuleKey = (typeof MODULE_KEYS)[number]

export const ModuleKeySchema = v.picklist(MODULE_KEYS)

/** Kinds of objects a module can be attached to (as in the device list). */
export const MODULE_TARGETS = ['device', 'vm'] as const

export type ModuleTarget = (typeof MODULE_TARGETS)[number]

/**
 * Field kinds: single-line text, multi-line text, a calendar date
 * (`YYYY-MM-DD`), a decimal number or a whole number (both not negative).
 */
export const MODULE_FIELD_KINDS = ['text', 'multiline', 'date', 'number', 'integer'] as const

export type ModuleFieldKind = (typeof MODULE_FIELD_KINDS)[number]

export interface ModuleField {
	key: string
	kind: ModuleFieldKind
}

/** A field value; every field is optional and stored as null when empty. */
export type ModuleValue = string | number | null

/** Stored data of one attached module: a value per field of its definition. */
export type ModuleData = Record<string, ModuleValue>

/** Modules attached to one device or VM, with their data. */
export type ObjectModules = Partial<Record<ModuleKey, ModuleData>>

export interface ModuleDefinition {
	/** Objects the module can be attached to. */
	targets: readonly ModuleTarget[]
	/** In display order. */
	fields: readonly ModuleField[]
	/** Rule across fields; returns an error message, or null when the data is fine. */
	check?: (data: ModuleData) => string | null
}

export const MODULES: Record<ModuleKey, ModuleDefinition> = {
	// Attached = the object is backed up (bundle rule condition `backed_up`).
	backup: {
		targets: ['device', 'vm'],
		fields: [
			{ key: 'software', kind: 'text' },
			{ key: 'target', kind: 'text' },
			{ key: 'schedule', kind: 'text' },
			{ key: 'retention_days', kind: 'integer' },
			{ key: 'last_restore_test', kind: 'date' },
			{ key: 'notes', kind: 'multiline' },
		],
	},
	// Hardware rented from a vendor, with the term of the contract.
	rental: {
		targets: ['device'],
		fields: [
			{ key: 'vendor', kind: 'text' },
			{ key: 'contract_number', kind: 'text' },
			{ key: 'start_date', kind: 'date' },
			{ key: 'end_date', kind: 'date' },
			{ key: 'monthly_cost', kind: 'number' },
			{ key: 'notes', kind: 'multiline' },
		],
		check: (data: ModuleData): string | null =>
			typeof data.start_date === 'string' &&
			typeof data.end_date === 'string' &&
			data.end_date < data.start_date
				? 'The rental cannot end before it starts'
				: null,
	},
}

/** Whether `key` can be attached to an object of kind `target`. */
export function moduleAppliesTo(key: ModuleKey, target: ModuleTarget): boolean {
	return MODULES[key].targets.includes(target)
}

const TEXT_MAX = 200
const MULTILINE_MAX = 4000

/** Schema of one field value; an empty string is stored as null. */
function fieldSchema(kind: ModuleFieldKind): v.GenericSchema<unknown, ModuleValue> {
	const text = (max: number): v.GenericSchema<unknown, ModuleValue> =>
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(max),
			v.transform((s: string) => (s === '' ? null : s)),
		)
	switch (kind) {
		case 'text':
			return text(TEXT_MAX)
		case 'multiline':
			return text(MULTILINE_MAX)
		case 'date':
			return CalendarDateSchema
		case 'number':
			return v.pipe(v.number(), v.finite(), v.minValue(0))
		case 'integer':
			return v.pipe(v.number(), v.integer(), v.minValue(0))
	}
}

const dataSchemas = new Map<ModuleKey, v.GenericSchema<unknown, ModuleData>>()

/**
 * Schema of a module's data: every field optional (missing or null = empty),
 * unknown keys rejected, then the module's own `check`. The output holds
 * every field; data stored before a field was added lacks it (read as null).
 */
export function moduleDataSchema(key: ModuleKey): v.GenericSchema<unknown, ModuleData> {
	const known = dataSchemas.get(key)
	if (known) {
		return known
	}
	const definition = MODULES[key]
	const entries = Object.fromEntries(
		definition.fields.map((field) => [
			field.key,
			v.optional(v.nullable(fieldSchema(field.kind)), null),
		]),
	)
	const check = definition.check
	const schema = v.pipe(
		v.strictObject(entries),
		v.transform((data) => data as ModuleData),
		v.rawCheck(({ dataset, addIssue }) => {
			const message = dataset.typed && check ? check(dataset.value) : null
			if (message) {
				addIssue({ message })
			}
		}),
	)
	dataSchemas.set(key, schema)
	return schema
}
