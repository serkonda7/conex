/**
 * Server-side paging for a list page: the fetched page plus the `pagination`
 * state of its table. The page belongs to the query it was chosen for, so
 * changing the search, a filter or the sort shows page 1 without an extra
 * fetch.
 */
import type { Result } from 'better-result'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from 'shared/src/schemas'
import type { Page } from 'shared/src/types'
import { type Accessor, batch, createEffect, createMemo, createSignal } from 'solid-js'
import type { DataTablePagination } from '../components/data_table'
import { createRecord, type QueryResource } from './resource'
import { historyEntryKey, useRoutePath } from './router'
import { readStored, writeStored } from './storage'

const STORAGE_KEY = 'conex:page-size'

function load_page_size(): number {
	const stored = Number(readStored(STORAGE_KEY))
	return PAGE_SIZES.includes(stored) ? stored : DEFAULT_PAGE_SIZE
}

function save_page_size(size: number): void {
	writeStored(STORAGE_KEY, String(size))
}

/** A page of a list together with the query it was chosen for. */
interface ListPosition {
	query: string
	page: number
}

/**
 * Last position per history entry. Lists remount when their page is shown
 * again, and going back must land on the page the user left.
 */
const positions = new Map<string, ListPosition>()

export interface PagedList<Row, P extends Page<Row> = Page<Row>> {
	page: QueryResource<P | null>
	rows: Accessor<Row[]>
	pagination: Accessor<DataTablePagination>
	onPaginationChange: (next: { page: number; pageSize: number }) => void
}

export function usePagedList<Query extends object, P extends Page<unknown>>(opts: {
	/** Everything but the page; a new value goes back to page 1. */
	query: Accessor<Query>
	fetch: (query: Query & { page: number; limit: number }) => Promise<Result<P, Error>>
	setError: (message: string | null) => void
}): PagedList<P['items'][number], P> {
	const entry = historyEntryKey(useRoutePath())
	const query = createMemo(opts.query, undefined, {
		equals: (a: Query, b: Query): boolean => JSON.stringify(a) === JSON.stringify(b),
	})
	const queryKey = (): string => JSON.stringify(query())

	const [position, setPosition] = createSignal<ListPosition>(
		(entry !== null ? positions.get(entry) : undefined) ?? { query: queryKey(), page: 1 },
	)
	const pageNumber = (): number => (position().query === queryKey() ? position().page : 1)
	const [pageSize, setPageSize] = createSignal(load_page_size())

	function goToPage(target: number): void {
		const next = { query: queryKey(), page: target }
		setPosition(next)
		if (entry !== null) {
			positions.set(entry, next)
		}
	}

	const source = createMemo(() => ({ ...query(), page: pageNumber(), limit: pageSize() }))
	// `fetch` goes in unwrapped: its identity keys the cache, so a revisited list
	// shows its rows at once.
	const [page] = createRecord(source, opts.fetch, opts.setError, {
		keepPrevious: true,
		onFetch: () => opts.setError(null),
	})

	// Deleting the last row of the last page, or rows gone since the list was
	// left, can leave the current page past the end.
	createEffect(() => {
		const current = page()
		if (current && current.items.length === 0 && current.total > 0 && current.page > 1) {
			goToPage(Math.ceil(current.total / current.limit))
		}
	})

	return {
		page,
		rows: () => page()?.items ?? [],
		pagination: () => ({
			page: pageNumber(),
			pageSize: pageSize(),
			rowCount: page()?.total ?? 0,
			pageSizeOptions: PAGE_SIZES,
		}),
		onPaginationChange: (next: { page: number; pageSize: number }): void => {
			if (next.pageSize !== pageSize()) {
				save_page_size(next.pageSize)
			}
			batch(() => {
				setPageSize(next.pageSize)
				goToPage(next.page)
			})
		},
	}
}
