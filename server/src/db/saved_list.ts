import { Result } from 'better-result'
import { asc, eq } from 'drizzle-orm'
import type { SavedListEntryBase, SavedListPageJson } from 'shared/src/schemas'
import type { savedListTable } from '../schema'
import { nowSeconds } from '../util/time'
import { type DbHandle, getDb, withTransaction } from './connection'
import { ConflictError, NotFoundError } from './errors'
import { type ListParams, offsetOf, pageOf, tryWrite } from './list'

// ---------------------------------------------------------------------------
// Saved lists: named per-table lists shared by all users (saved filters,
// saved layouts). Each table has one row whose `items` column holds the whole
// ordered list. A table's own save replaces its whole list; the overview
// edits or deletes single entries by position, guarded by the name the
// client saw there.
// ---------------------------------------------------------------------------

interface SavedListParams extends ListParams {
	table?: string[]
}

export interface SavedListStore<T extends { name: string }, E extends SavedListEntryBase> {
	/** Saved items of `table` in stored order; `[]` when none were saved yet. */
	get(table: string): Promise<Result<T[], Error>>
	/** Replaces the saved items of `table`; returns the stored list. */
	put(table: string, items: T[]): Promise<Result<T[], Error>>
	/**
	 * One page of the saved items of all (or the given) tables, ordered by
	 * table key and then stored order. `search` matches the item name. The
	 * lists are small (at most 100 per table), so they are flattened here
	 * instead of in SQL.
	 */
	list(params: SavedListParams): Promise<Result<SavedListPageJson<E>, Error>>
	/** Replaces the item at `position` of `table`. */
	update(
		table: string,
		position: number,
		currentName: string,
		item: T,
	): Promise<Result<T[], Error>>
	/** Removes the item at `position` of `table`. */
	delete(table: string, position: number, currentName: string): Promise<Result<T[], Error>>
}

/**
 * The store of one saved-list table. `noun` names the item in error messages
 * and `toEntry` copies an item's payload into its overview entry. `renamed`
 * runs in the transaction of an `update` that renamed an item, e.g. to follow
 * references to it by name.
 */
export function savedListStore<T extends { name: string }, E extends SavedListEntryBase>(opts: {
	table: ReturnType<typeof savedListTable<T>>
	noun: string
	toEntry: (item: T) => Omit<E, keyof SavedListEntryBase>
	renamed?: (tx: DbHandle, key: string, from: string, to: string) => Promise<void>
}): SavedListStore<T, E> {
	const { table } = opts

	async function get(key: string): Promise<Result<T[], Error>> {
		const [row] = await getDb()
			.select({ items: table.items })
			.from(table)
			.where(eq(table.table_key, key))
		return Result.ok(row?.items ?? [])
	}

	async function put(key: string, items: T[]): Promise<Result<T[], Error>> {
		const updated_at = nowSeconds()
		return tryWrite(async () => {
			await getDb()
				.insert(table)
				.values({ table_key: key, items, updated_at })
				.onConflictDoUpdate({
					target: table.table_key,
					set: { items, updated_at },
				})
			return items
		})
	}

	async function list(params: SavedListParams): Promise<Result<SavedListPageJson<E>, Error>> {
		const rows = await getDb().select().from(table).orderBy(asc(table.table_key))
		const tables = rows.filter((row) => row.items.length > 0).map((row) => row.table_key)
		const wanted = params.table ? new Set(params.table) : null
		const needle = params.search.toLocaleLowerCase()
		const entries = rows.flatMap((row) =>
			wanted && !wanted.has(row.table_key)
				? []
				: row.items.flatMap((item, position): E[] =>
						item.name.toLocaleLowerCase().includes(needle)
							? [
									{
										...opts.toEntry(item),
										table: row.table_key,
										position,
										name: item.name,
										updated_at: row.updated_at,
									} as E,
								]
							: [],
					),
		)
		const start = offsetOf(params)
		const page = pageOf(entries.slice(start, start + params.limit), entries.length, params)
		return Result.ok({ ...page, tables })
	}

	/**
	 * Applies `change` to the item at `position` of `key` in one transaction
	 * (row locked). `expectedName` guards against a list that changed since
	 * the client loaded it: a mismatch is a `ConflictError`. `after` runs
	 * last in the same transaction.
	 */
	async function change(
		key: string,
		position: number,
		expectedName: string,
		apply: (items: T[]) => T[],
		after?: (tx: DbHandle) => Promise<void>,
	): Promise<Result<T[], Error>> {
		const result = await tryWrite(() =>
			withTransaction(async (): Promise<Result<T[], Error>> => {
				const db = getDb()
				const [row] = await db
					.select({ items: table.items })
					.from(table)
					.where(eq(table.table_key, key))
					.for('update')
				const items = row?.items
				const current = items?.[position]
				if (!items || !current) {
					return Result.err(new NotFoundError(`Saved ${opts.noun} not found`))
				}
				if (current.name !== expectedName) {
					return Result.err(
						new ConflictError(
							`The saved ${opts.noun}s changed meanwhile; reload and try again`,
						),
					)
				}
				const next = apply(items)
				await db
					.update(table)
					.set({ items: next, updated_at: nowSeconds() })
					.where(eq(table.table_key, key))
				// `db` is the surrounding transaction handle, so `after` keeps its API.
				await after?.(db)
				return Result.ok(next)
			}),
		)
		return Result.isError(result) ? result : result.value
	}

	function update(
		key: string,
		position: number,
		currentName: string,
		item: T,
	): Promise<Result<T[], Error>> {
		const renamed = opts.renamed
		return change(
			key,
			position,
			currentName,
			(items) => items.map((old, i) => (i === position ? item : old)),
			renamed && item.name !== currentName
				? (tx: DbHandle): Promise<void> => renamed(tx, key, currentName, item.name)
				: undefined,
		)
	}

	function remove(
		key: string,
		position: number,
		currentName: string,
	): Promise<Result<T[], Error>> {
		return change(key, position, currentName, (items) => items.filter((_, i) => i !== position))
	}

	return { get, put, list, update, delete: remove }
}
