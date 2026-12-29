import { Result } from 'better-result'
import {
	and,
	asc,
	count,
	desc,
	eq,
	getTableColumns,
	type InferSelectModel,
	inArray,
	ne,
	or,
	type SQL,
	type SQLWrapper,
	sql,
} from 'drizzle-orm'
import { type PgColumn, type PgTable, QueryBuilder } from 'drizzle-orm/pg-core'
import type { Page } from 'shared/src/types'
import { tenants } from '../schema'
import { getDb } from './connection'
import { ConflictError, DuplicateError, isUniqueViolation, NotFoundError } from './errors'

export type { Page }

export interface ListParams {
	search: string
	page: number
	limit: number
}

export function pageOf<T>(items: T[], total: number, params: ListParams): Page<T> {
	return { items, total, page: params.page, limit: params.limit }
}

export function offsetOf(params: ListParams): number {
	return (params.page - 1) * params.limit
}

/** LIKE pattern with `%`, `_` and `\` escaped so the search stays literal. */
function searchPattern(raw: string): string {
	return `%${raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`
}

/** Case-insensitive substring match on any of `columns`; `undefined` for an empty search. */
export function searchCondition(search: string, columns: SQLWrapper[]): SQL | undefined {
	if (!search) {
		return undefined
	}
	const pattern = searchPattern(search)
	return or(...columns.map((column) => sql`${column} ILIKE ${pattern} ESCAPE '\\'`))
}

/**
 * Extra search arm for a MAC column: a query typed with other or no
 * separators (`AABB.CCDD`, `aabbcc`) matches the colon form, comparing
 * hex digits only. `undefined` unless the query reads as part of a MAC.
 */
export function macSearchCondition(search: string, column: SQLWrapper): SQL | undefined {
	const digits = search.replace(/[\s:.-]/g, '')
	if (digits.length < 2 || !/^[0-9a-f]+$/i.test(digits)) {
		return undefined
	}
	return sql`replace(${column}, ':', '') ILIKE ${searchPattern(digits)} ESCAPE '\\'`
}

/**
 * Extra search arm for a device ID column: a query typed with spaces as shown
 * (`123 456`) matches the stored digits. `undefined` unless it has spaces
 * between digits only.
 */
export function deviceIdSearchCondition(search: string, column: SQLWrapper): SQL | undefined {
	if (!/^\d[\d\s]*\d$/.test(search) || !/\s/.test(search)) {
		return undefined
	}
	return sql`${column} LIKE ${searchPattern(search.replace(/\s/g, ''))} ESCAPE '\\'`
}

/** Sort direction for a list `order` param. */
export function orderOf(column: SQLWrapper, order: 'asc' | 'desc'): SQL {
	return order === 'desc' ? desc(column) : asc(column)
}

/** Computed columns selected next to a table's own (correlated subqueries, joins). */
export type ExtraColumns = Record<string, SQL | SQL.Aliased>

/** Row shape of `ExtraColumns`. */
export type ExtraRow<X extends ExtraColumns> = {
	[K in keyof X]: X[K] extends SQL<infer U> | SQL.Aliased<infer U> ? U : never
}

/**
 * A boolean column read as the 0/1 number the API sends for it. Alias it
 * (`.as(name)`) inside subqueries and unions.
 */
export function wireFlag(column: PgColumn): SQL<number> {
	return sql<number>`${column}::int`.mapWith(Number)
}

/**
 * A to-one `LEFT JOIN` (on a unique column of the joined table), e.g. to sort
 * by a related row's name. Postgres drops the ones a statement does not use.
 */
export type ToOneJoin = [table: PgTable, on: SQL]

/**
 * One page of `table` rows plus the total match count. `extra` columns
 * (e.g. `countWhere` counts) are selected in the same statement, so a list
 * with related counts needs no follow-up query per page. `joins` are for
 * `orderBy` only: the total counts without them, so `where` must not use them.
 */
export async function pageRows<T extends PgTable, X extends ExtraColumns = Record<never, never>>(
	table: T,
	where: SQL | undefined,
	orderBy: SQL[],
	params: ListParams,
	extra?: X,
	joins: ToOneJoin[] = [],
): Promise<Page<InferSelectModel<T> & ExtraRow<X>>> {
	const db = getDb()
	let query = db
		.select({ ...getTableColumns(table as PgTable), ...extra })
		.from(table as PgTable)
		.$dynamic()
	for (const [joined, on] of joins) {
		query = query.leftJoin(joined, on)
	}
	const [items, total] = await Promise.all([
		query
			.where(where)
			.orderBy(...orderBy)
			.limit(params.limit)
			.offset(offsetOf(params)),
		db.$count(table, where),
	])
	return pageOf(items as (InferSelectModel<T> & ExtraRow<X>)[], total, params)
}

/** Builds subqueries without a connection (they run inside the outer statement). */
export const subquery: QueryBuilder = new QueryBuilder()

/**
 * `(SELECT count(*) FROM <column's table> WHERE column = outer AND where)`
 * for a select list or ORDER BY. Built as a nested query so its columns stay
 * qualified: drizzle renders top-level columns of a single-table select
 * unqualified, which would rebind `outer` inside the subquery.
 */
export function countWhere(column: PgColumn, outer: SQLWrapper, where?: SQL): SQL<number> {
	return sql<number>`(${subquery
		.select({ n: count() })
		.from(column.table)
		.where(and(eq(column, outer), where))})`.mapWith(Number)
}

/**
 * `(SELECT value FROM <value's table> WHERE id = outer)`: a related row's
 * column (e.g. the tenant name of a site) for a sort order. Nested like
 * {@link countWhere}, so `outer` stays bound to the outer row.
 */
export function relatedValue(value: PgColumn, id: PgColumn, outer: SQLWrapper): SQL {
	return sql`(${subquery.select({ value }).from(value.table).where(eq(id, outer))})`
}

/** True when a patch object carries no columns to write. */
export function isPatchEmpty(patch: object): boolean {
	return Object.keys(patch).length === 0
}

/** The `keys` of `input` that are set: the columns a PATCH body writes. */
export function pickDefined<T extends object, K extends keyof T>(
	input: T,
	keys: readonly K[],
): { [P in K]?: Exclude<T[P], undefined> } {
	const out: { [P in K]?: Exclude<T[P], undefined> } = {}
	for (const key of keys) {
		if (input[key] !== undefined) {
			out[key] = input[key] as Exclude<T[K], undefined>
		}
	}
	return out
}

/** Normalizes an unknown throw into an Error for `Result.err`. */
export function errOf(e: unknown): Error {
	return e instanceof Error ? e : new Error(String(e))
}

/**
 * Runs a write and returns its value as a `Result`. A unique violation maps
 * to `onUnique` (a message becomes a `DuplicateError`); anything else is
 * passed through as the error.
 */
export async function tryWrite<T>(
	write: () => Promise<T>,
	onUnique?: string | ((err: unknown) => Error),
): Promise<Result<T, Error>> {
	try {
		return Result.ok(await write())
	} catch (err) {
		if (onUnique !== undefined && isUniqueViolation(err)) {
			return Result.err(
				typeof onUnique === 'string' ? new DuplicateError(onUnique) : onUnique(err),
			)
		}
		return Result.err(errOf(err))
	}
}

/** Id of the row an `INSERT ... RETURNING id` produced; throws when there is none. */
export function insertedId(rows: { id: number }[]): number {
	const row = rows[0]
	if (!row) {
		throw new Error('Insert did not return an id')
	}
	return row.id
}

/** Row an `INSERT ... RETURNING` produced; throws when there is none. */
export function insertedRow<T>(rows: T[]): T {
	const row = rows[0]
	if (!row) {
		throw new Error('Insert did not return a row')
	}
	return row
}

/** Deletes the rows of `table` matching `where`; only their number leaves Postgres. */
export async function deleteCounted(table: PgTable, where: SQL): Promise<number> {
	const db = getDb()
	const deleted = db.$with('deleted').as(
		db
			.delete(table)
			.where(where)
			.returning({ one: sql`1`.as('one') }),
	)
	const [row] = await db.with(deleted).select({ n: count() }).from(deleted)
	return row?.n ?? 0
}

/** First row of `table` matching `where`. */
export async function findOne<T extends PgTable>(
	table: T,
	where: SQL | undefined,
): Promise<InferSelectModel<T> | undefined> {
	const rows = await getDb()
		.select()
		.from(table as PgTable)
		.where(where)
		.limit(1)
	return rows[0] as InferSelectModel<T> | undefined
}

type TableWithId = PgTable & { id: PgColumn }

/** Row of `table` by id, or a `NotFoundError` with `notFound` as message. */
export async function findById<T extends TableWithId>(
	table: T,
	id: number,
	notFound: string,
): Promise<Result<InferSelectModel<T>, Error>> {
	const row = await findOne(table, eq(table.id, id))
	return row ? Result.ok(row) : Result.err(new NotFoundError(notFound))
}

/** True when any row of `table` matches `where`. */
export async function exists(table: PgTable, where: SQL | undefined): Promise<boolean> {
	const rows = await getDb()
		.select({ one: sql`1` })
		.from(table)
		.where(where)
		.limit(1)
	return rows.length > 0
}

/**
 * Delete guard: the first dependent table that still references the row
 * answers 409 with its message.
 */
export async function checkNoDependents(
	dependents: [table: PgTable, where: SQL, message: string][],
): Promise<Result<undefined, Error>> {
	const found = await Promise.all(dependents.map(([table, where]) => exists(table, where)))
	const blocking = dependents.find((_, i) => found[i])
	return blocking ? Result.err(new ConflictError(blocking[2])) : Result.ok(undefined)
}

/** True when a row other than `excludeId` matches `where` (unique-value guards). */
export async function isTaken(
	table: TableWithId,
	where: SQL | undefined,
	excludeId?: number,
): Promise<boolean> {
	return exists(table, and(where, excludeId === undefined ? undefined : ne(table.id, excludeId)))
}

/** Optional FK guard: null/undefined passes, a missing id is a `NotFoundError`. */
export async function checkExists(
	table: TableWithId,
	id: number | null | undefined,
	notFound: string,
): Promise<Result<undefined, Error>> {
	if (id === null || id === undefined || (await exists(table, eq(table.id, id)))) {
		return Result.ok(undefined)
	}
	return Result.err(new NotFoundError(notFound))
}

/**
 * Every id in `ids` must name a row of `table` (duplicates count once); an
 * empty list passes. Otherwise a `NotFoundError` with `notFound`.
 */
export async function allIdsExist(
	table: PgTable,
	idColumn: PgColumn,
	ids: readonly number[],
	notFound: string,
): Promise<Result<undefined, Error>> {
	const unique = new Set(ids)
	if (unique.size === 0) {
		return Result.ok(undefined)
	}
	const found = await getDb().$count(table, inArray(idColumn, [...unique]))
	return found === unique.size ? Result.ok(undefined) : Result.err(new NotFoundError(notFound))
}

/** Shared tenant FK guard: null/undefined passes, missing id is 404. */
export function checkTenantExists(
	tenantId: number | null | undefined,
): Promise<Result<undefined, Error>> {
	return checkExists(tenants, tenantId, 'Tenant not found')
}

/**
 * Tenant filters shared by every tenant-bearing list. All present filters
 * intersect: an explicit `?tenant=`, a `?tenant_group=` resolved to its
 * member tenant ids, and the requester's scope (strict — shared `NULL`
 * rows are excluded).
 */
export interface TenantFilterParams {
	tenant?: number
	/** Member tenants of the requested tenant group; empty matches nothing. */
	tenantIds?: number[]
	/** Tenant scope of a scoped editor/viewer; `undefined` = unconstrained. */
	scopeTenantIds?: readonly number[]
}

/** `column` is one of `tenantIds` (`false` for none; `NULL` never matches). */
export function inTenants(column: SQLWrapper, tenantIds: readonly number[]): SQL {
	return tenantIds.length > 0 ? inArray(column, [...tenantIds]) : sql`false`
}

/** Scope condition: `undefined` (unconstrained) without scope, else `inTenants`. */
export function scopeCondition(
	column: SQLWrapper,
	scope: readonly number[] | undefined,
): SQL | undefined {
	return scope === undefined ? undefined : inTenants(column, scope)
}

/** JS twin of `scopeCondition` for a loaded row's tenant. */
export function inScope(tenant: number | null, scope: readonly number[] | undefined): boolean {
	return scope === undefined || (tenant !== null && scope.includes(tenant))
}

/** WHERE conditions for `TenantFilterParams` on a row's `tenant_id` column (or expression). */
export function tenantConditions(column: SQLWrapper, params: TenantFilterParams): SQL[] {
	const conditions: SQL[] = []
	if (params.tenant !== undefined) {
		conditions.push(eq(column, params.tenant))
	}
	if (params.tenantIds !== undefined) {
		conditions.push(inTenants(column, params.tenantIds))
	}
	if (params.scopeTenantIds !== undefined) {
		conditions.push(inTenants(column, params.scopeTenantIds))
	}
	return conditions
}
