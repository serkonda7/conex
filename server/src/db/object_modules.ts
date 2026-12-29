/**
 * Modules attached to devices and VMs (`object_modules`, definitions in
 * `shared/src/modules.ts`): the columns that read them along with their
 * object, and attaching, changing and detaching one. A module write is an
 * update of its object, so the object's change log shows it (the object's
 * row carries its `modules`).
 *
 * The device and VM services wire their loaders in (`setDeviceModule`, …),
 * so this file imports neither of them.
 */
import { Result } from 'better-result'
import { and, eq, inArray, type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import {
	type ChangeObjectType,
	formatValibotIssues,
	MODULE_KEYS,
	MODULES,
	type ModuleFieldKind,
	type ModuleKey,
	type ModuleTarget,
	moduleAppliesTo,
	moduleDataSchema,
	type ObjectModules,
	parseFieldRef,
} from 'shared/src/schemas'
import * as v from 'valibot'
import { object_modules } from '../schema'
import { logUpdate } from './changelog'
import { getDb } from './connection'
import { NotFoundError, ValidationError } from './errors'
import { searchCondition, tryWrite } from './list'

/** Column of `object_modules` that points at an object of each kind. */
type OwnerColumn = 'device_id' | 'virtual_machine_id'

const OWNER_COLUMNS: Record<ModuleTarget, OwnerColumn> = {
	device: 'device_id',
	vm: 'virtual_machine_id',
}

/**
 * Modules of the object whose id is `ownerId` (an outer column such as
 * `${devices}."id"`), as `{ module: data }`; `{}` without any.
 */
export function modulesOf(target: ModuleTarget, ownerId: SQL): SQL<ObjectModules> {
	return sql<ObjectModules>`coalesce((
		select jsonb_object_agg("om"."module", "om"."data")
		from ${object_modules} as "om"
		where "om".${sql.identifier(OWNER_COLUMNS[target])} = ${ownerId}
	), '{}'::jsonb)`
}

/**
 * One field of a `modules` column (as `modulesOf` gives it) for sorting:
 * `ref` is a `module.field` reference, cast so numbers and dates order by
 * value; null when the module is not attached or the field is empty. Null
 * for a reference that names no field.
 */
export function moduleFieldValue(modules: SQLWrapper, ref: string): SQL | null {
	const parsed = parseFieldRef(ref)
	if (!parsed) {
		return null
	}
	const kind = MODULES[parsed.module].fields.find((f) => f.key === parsed.field)?.kind
	const cast =
		kind === 'number' || kind === 'integer' ? 'numeric' : kind === 'date' ? 'date' : 'text'
	return sql`((${modules} -> ${parsed.module}::text ->> ${parsed.field}::text)::${sql.raw(cast)})`
}

export function matchesSoftware(
	target: ModuleTarget,
	ownerId: SQL,
	search: string,
): SQL | undefined {
	if (!search) {
		return undefined
	}
	const owner = sql.identifier(OWNER_COLUMNS[target])
	return sql`${ownerId} = ANY(ARRAY(
		select om.${owner} from ${object_modules} as om
		cross join lateral jsonb_array_elements(om.data->'applications') as app
		where om.module = 'software' and om.${owner} is not null
		and ${searchCondition(search, [sql`concat_ws(' ', app->>'name', app->>'version')`])}
	))`
}

/** `value` if it is an array, else an empty one: stored data may lack fields. */
function arrayOrEmpty(value: SQL): SQL {
	return sql`case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end`
}

/** Selects of `("n", "value")` rows: the searchable texts of one field, by kind. */
function searchedTexts(kind: ModuleFieldKind, value: SQL): SQL[] {
	switch (kind) {
		case 'text':
		case 'multiline':
			// One row per line, so a match is the line it is on.
			return [
				sql`select "t"."n", "t"."value"
				from regexp_split_to_table(${value} #>> '{}', '[\\r\\n]+')
				with ordinality as "t"("value", "n")`,
			]
		case 'software_list':
			return [
				sql`select "e"."n",
					trim(concat_ws(' ', "e"."app" ->> 'name', "e"."app" ->> 'version')) as "value"
				from jsonb_array_elements(${arrayOrEmpty(value)}) with ordinality as "e"("app", "n")`,
			]
		case 'backup_report':
			return [
				sql`select 0::bigint as "n", ${value} ->> 'computer' as "value"`,
				sql`select "j"."n", "j"."job" ->> 'name' as "value"
				from jsonb_array_elements(${arrayOrEmpty(sql`(${value} -> 'jobs')`)})
				with ordinality as "j"("job", "n")`,
			]
		case 'date':
		case 'number':
		case 'integer':
			return []
	}
}

/**
 * `union all` of the rows `select` builds for each field of each module, for
 * the `object_modules` row aliased `"om"`.
 */
function unionOfFields(select: (kind: ModuleFieldKind, value: SQL) => SQL[]): SQL {
	const selects = MODULE_KEYS.flatMap((key) =>
		MODULES[key].fields.flatMap((field, f) =>
			select(field.kind, sql`("om"."data" -> ${field.key}::text)`).map(
				(rows) =>
					sql`select ${sql.raw(String(f))} as "f", "r".* from (${rows}) as "r" where "om"."module" = ${key}`,
			),
		),
	)
	return sql.join(selects, sql` union all `)
}

/**
 * Lateral subquery for the `object_modules` row aliased `"om"`: the first text
 * of its data containing `search` as `"value"` (field order, then entry or
 * line), no row without one. Dates and numbers are not searched.
 */
export function moduleTextMatch(search: string): SQL {
	return sql`lateral (
		select "c"."value" from (${unionOfFields(searchedTexts)}) as "c"
		where ${searchCondition(search, [sql`"c"."value"`])}
		order by "c"."f", "c"."n"
		limit 1
	)`
}

/**
 * Lateral subquery for the `object_modules` row aliased `"om"`: the trimmed
 * `"name"` of each installed application.
 */
export function installedSoftware(): SQL {
	return sql`lateral (${unionOfFields((kind, value) =>
		kind === 'software_list'
			? [
					sql`select trim("e"."app" ->> 'name') as "name"
					from jsonb_array_elements(${arrayOrEmpty(value)}) as "e"("app")`,
				]
			: [],
	)})`
}

/** The object whose id is `ownerId` has one of the `keys` modules attached. */
export function hasModule(
	target: ModuleTarget,
	ownerId: SQL,
	keys: readonly ModuleKey[],
): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${object_modules} as "om"
		where "om".${sql.identifier(OWNER_COLUMNS[target])} = ${ownerId}
		and ${inArray(sql`"om"."module"`, [...keys])}
	)`
}

/** How the device or VM service reads its rows and logs their changes. */
export interface ModuleOwner<T extends { id: number }> {
	target: ModuleTarget
	objectType: ChangeObjectType
	load: (id: number) => Promise<Result<T, Error>>
}

const TARGET_NAMES: Record<ModuleTarget, string> = {
	device: 'devices',
	vm: 'virtual machines',
}

/**
 * Attaches `key` to the object, or replaces the data of the attached one.
 * The module must apply to the object's kind; `data` is validated by the
 * module's schema. Returns the object with its modules.
 */
export async function setObjectModule<T extends { id: number }>(
	owner: ModuleOwner<T>,
	id: number,
	key: ModuleKey,
	data: unknown,
): Promise<Result<T, Error>> {
	if (!moduleAppliesTo(key, owner.target)) {
		return Result.err(
			new ValidationError(
				`The ${key} module cannot be attached to ${TARGET_NAMES[owner.target]}`,
			),
		)
	}
	const parsed = v.safeParse(moduleDataSchema(key), data)
	if (!parsed.success) {
		return Result.err(new ValidationError(formatValibotIssues(parsed.issues)))
	}
	const before = await owner.load(id)
	if (Result.isError(before)) {
		return before
	}
	const column = OWNER_COLUMNS[owner.target]
	const written = await tryWrite(() =>
		getDb()
			.insert(object_modules)
			.values({ module: key, [column]: id, data: parsed.output })
			.onConflictDoUpdate({
				target: [object_modules[column], object_modules.module],
				set: { data: parsed.output },
			}),
	)
	if (Result.isError(written)) {
		return written
	}
	return await logUpdate(owner.objectType, before.value, await owner.load(id))
}

/** Detaches `key` from the object, dropping its data. Returns the object. */
export async function removeObjectModule<T extends { id: number }>(
	owner: ModuleOwner<T>,
	id: number,
	key: ModuleKey,
): Promise<Result<T, Error>> {
	const before = await owner.load(id)
	if (Result.isError(before)) {
		return before
	}
	const column = OWNER_COLUMNS[owner.target]
	const removed = await tryWrite(() =>
		getDb()
			.delete(object_modules)
			.where(and(eq(object_modules[column], id), eq(object_modules.module, key)))
			.returning({ id: object_modules.id }),
	)
	if (Result.isError(removed)) {
		return removed
	}
	if (removed.value.length === 0) {
		return Result.err(new NotFoundError(`The ${key} module is not attached`))
	}
	return await logUpdate(owner.objectType, before.value, await owner.load(id))
}
