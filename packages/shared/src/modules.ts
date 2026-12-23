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

export const MODULE_KEYS = ['backup', 'rental', 'restore', 'software'] as const

export type ModuleKey = (typeof MODULE_KEYS)[number]

export const ModuleKeySchema = v.picklist(MODULE_KEYS)

/** Kinds of objects a module can be attached to (as in the device list). */
export const MODULE_TARGETS = ['device', 'vm'] as const

export type ModuleTarget = (typeof MODULE_TARGETS)[number]

export const MAX_SOFTWARE_ENTRIES = 200
const SoftwareEntrySchema = v.strictObject({
	name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(200)),
	version: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100)), ''),
})
export type SoftwareEntry = v.InferOutput<typeof SoftwareEntrySchema>

const reportText = v.pipe(v.string(), v.maxLength(500))
const reportTime = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(253402300799))
export const BackupReportSchema = v.object({
	uploaded_at: reportTime,
	/** Modification time of the uploaded CSV (seconds); absent in older reports. */
	file_modified: v.optional(reportTime),
	computer: reportText,
	site: reportText,
	parent: reportText,
	jobs: v.pipe(
		v.array(
			v.object({
				name: reportText,
				type: reportText,
				date: reportText,
				status: reportText,
				skipped: reportText,
				completed: reportText,
				size: reportText,
				agent: reportText,
			}),
		),
		v.minLength(1),
		v.maxLength(500),
	),
})
export type BackupReport = v.InferOutput<typeof BackupReportSchema>

/**
 * Field kinds: single-line text, multi-line text, a calendar date
 * (`YYYY-MM-DD`), a nonnegative decimal or integer, or an imported backup report.
 */
export const MODULE_FIELD_KINDS = [
	'text',
	'multiline',
	'date',
	'number',
	'integer',
	'backup_report',
	'software_list',
] as const

export type ModuleFieldKind = (typeof MODULE_FIELD_KINDS)[number]

export interface ModuleField {
	key: string
	kind: ModuleFieldKind
	/**
	 * Set by the module's `derive` from its other fields on every save:
	 * shown, but not in the form.
	 */
	derived?: true
	/** Number fields only: bundle rules can bill the sum of it (`sum`). */
	summable?: true
}

/** A field value; scalar fields are optional and stored as null when empty. */
export type ModuleValue = string | number | BackupReport | SoftwareEntry[] | null

/** Stored data of one attached module: a value per field of its definition. */
export type ModuleData = Record<string, ModuleValue>

/** Modules attached to one device or VM, with their data. */
export type ObjectModules = Partial<Record<ModuleKey, ModuleData>>

export interface ModuleDefinition {
	/** Objects the module can be attached to. */
	targets: readonly ModuleTarget[]
	/** In display order. */
	fields: readonly ModuleField[]
	/** Fills the `derived` fields from the others (called with valid data). */
	derive?: (data: ModuleData) => ModuleData
}

export const MODULES: Record<ModuleKey, ModuleDefinition> = {
	// Terra Cloud Backup: attached = the object is backed up with it; bundle
	// rules can bill the sum of its sizes.
	backup: {
		targets: ['device', 'vm'],
		fields: [
			{ key: 'size_gb', kind: 'number', summable: true },
			{ key: 'report', kind: 'backup_report' },
		],
	},
	software: {
		targets: ['device', 'vm'],
		fields: [{ key: 'applications', kind: 'software_list' }],
	},
	// Rented hardware: start and term; the end is its planned replacement.
	rental: {
		targets: ['device'],
		fields: [
			{ key: 'start_date', kind: 'date' },
			{ key: 'term_months', kind: 'integer' },
			{ key: 'end_date', kind: 'date', derived: true },
		],
		derive: (data: ModuleData): ModuleData => ({
			...data,
			end_date:
				typeof data.start_date === 'string' && typeof data.term_months === 'number'
					? addMonths(data.start_date, data.term_months)
					: null,
		}),
	},
	// Backup and restore plan: the system's restore order, RTO and RPO
	// (minutes), who to call.
	restore: {
		targets: ['device', 'vm'],
		fields: [
			{ key: 'restore_order', kind: 'integer' },
			{ key: 'rto_minutes', kind: 'integer' },
			{ key: 'rpo_minutes', kind: 'integer' },
			{ key: 'contact', kind: 'text' },
			{ key: 'notes', kind: 'multiline' },
		],
	},
}

/**
 * `YYYY-MM-DD` plus whole months; a day the target month lacks becomes its
 * last day (2026-01-31 + 1 month = 2026-02-28).
 */
export function addMonths(date: string, months: number): string {
	const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
	const index = year * 12 + (month - 1) + months
	const targetYear = Math.floor(index / 12)
	const targetMonth = (index % 12) + 1
	const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate()
	const pad = (n: number, width: number): string => String(n).padStart(width, '0')
	return `${pad(targetYear, 4)}-${pad(targetMonth, 2)}-${pad(Math.min(day, lastDay), 2)}`
}

/**
 * `module.field` references of the summable fields (`ModuleField.summable`),
 * in definition order: what a bundle rule's `sum` can add up.
 */
export const SUMMABLE_FIELD_REFS: readonly string[] = MODULE_KEYS.flatMap((key) =>
	MODULES[key].fields.filter((f) => f.summable).map((f) => `${key}.${f.key}`),
)

/**
 * `module.field` references of the fields the device list can show and sort
 * by as columns, in column order.
 */
export const LIST_FIELD_REFS: readonly string[] = ['backup.size_gb', 'rental.end_date']

/** Module and field of a `module.field` reference; null when it names none. */
export function parseFieldRef(ref: string): { module: ModuleKey; field: string } | null {
	const dot = ref.indexOf('.')
	const module = ref.slice(0, dot) as ModuleKey
	const field = ref.slice(dot + 1)
	return dot > 0 &&
		Object.hasOwn(MODULES, module) &&
		MODULES[module].fields.some((f) => f.key === field)
		? { module, field }
		: null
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
		case 'software_list':
			return v.pipe(
				v.array(SoftwareEntrySchema),
				v.minLength(1),
				v.maxLength(MAX_SOFTWARE_ENTRIES),
			)
		case 'backup_report':
			return BackupReportSchema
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
 * Schema of a module's data: scalar fields optional (missing or null = empty),
 * unknown keys rejected, then the module's `derive` fills its derived fields
 * (any value sent for them is replaced). The output holds every field; data
 * stored before a field was added lacks it (read as null).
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
			field.kind === 'software_list'
				? fieldSchema(field.kind)
				: v.optional(v.nullable(fieldSchema(field.kind)), null),
		]),
	)
	const derive = definition.derive ?? ((data: ModuleData): ModuleData => data)
	const schema = v.pipe(
		v.strictObject(entries),
		v.transform((data) => derive(data as ModuleData)),
	)
	dataSchemas.set(key, schema)
	return schema
}
