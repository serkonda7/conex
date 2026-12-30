/**
 * Shared building blocks for the entity list pages (tenants, sites,
 * devices, …). `useEntityList` owns the list state (search, sort, the
 * fetched page, row delete) and
 * `EntityListPage` renders the standard page around it: header with
 * "+ Add", filter table (quick search, filters, pager) with row actions and
 * row menu, and error line.
 *
 * Write actions (add, edit, delete) render only when the
 * session can write. `noun` options take a `noun.<entity>` plural key used
 * to build localized confirm/aria/status text.
 */

import type {
	ComboboxOption,
	DropdownMenuEntry,
	DropdownMenuItem,
} from '@serkonda7/solid-components'
import { IconPencil } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { Page, Permission } from 'shared/src/types'
import { type Accessor, createMemo, createSignal, For, type JSX, type Setter, Show } from 'solid-js'
import { type PluralKey, t, tp } from '../i18n'
import { use_visible_columns } from '../lib/column_visibility'
import { type RemoveFn, removeConfirmingFloorplan } from '../lib/floorplan_delete'
import { usePagedList } from '../lib/paged_list'
import type { QueryResource } from '../lib/resource'
import { navigate, parseId, queryParam } from '../lib/router'
import { can } from '../lib/session'
import { readStoredJson, removeStored, writeStoredJson } from '../lib/storage'
import {
	type DataTableColumn,
	type DataTablePagination,
	FilterTable,
	type FilterTableFilter,
	type FilterTableValues,
} from './data_table'
import { Empty, InlineError, Loading } from './feedback'
import { cloneItem, deleteItem, MoreActionsButton } from './more_actions_button'

/** Empty-list text: a search or filter miss, else the page's own empty text. */
export function emptyListText(opts: {
	noun: string
	search: string
	filtered: boolean
	empty: string
}): string {
	if (opts.search) {
		return t('list.noMatch', { noun: opts.noun, search: opts.search })
	}
	if (opts.filtered) {
		return t('list.noMatchFilters', { noun: opts.noun })
	}
	return opts.empty
}

/** Sort column and direction as kept in `localStorage`. */
interface StoredSort {
	sort: string
	order: 'asc' | 'desc'
}

function readStoredSort(key: string): StoredSort | null {
	const stored = readStoredJson<Partial<StoredSort> | null>(`conex:sort:${key}`, null)
	if (typeof stored?.sort !== 'string' || (stored.order !== 'asc' && stored.order !== 'desc')) {
		return null
	}
	return { sort: stored.sort, order: stored.order }
}

/**
 * Sortable-column state for a DataTable: toggle on repeat, restore the initial
 * order on clear. The chosen sort is kept in `localStorage` under `key`, so a
 * list shows it again after an edit page or a reload; clearing forgets it.
 */
export function useSort<T extends string>(
	key: string,
	initial: T | undefined,
	initialOrder: 'asc' | 'desc' = 'asc',
): {
	sort: Accessor<T | undefined>
	order: Accessor<'asc' | 'desc'>
	handleSort: (key: string) => void
	clearSort: () => void
} {
	const storageKey = `conex:sort:${key}`
	const stored = readStoredSort(key)
	const [sort, setSort] = createSignal<T | undefined>(stored ? (stored.sort as T) : initial)
	const [order, setOrder] = createSignal<'asc' | 'desc'>(stored?.order ?? initialOrder)

	function handleSort(column: string): void {
		const col = column as T
		if (sort() === col) {
			setOrder(order() === 'asc' ? 'desc' : 'asc')
		} else {
			setSort(() => col)
			setOrder('asc')
		}
		writeStoredJson(storageKey, { sort: col, order: order() } satisfies StoredSort)
	}

	function clearSort(): void {
		setSort(undefined)
		setOrder(initialOrder)
		removeStored(storageKey)
	}

	return { sort, order, handleSort, clearSort }
}

/**
 * Filter value seeded from the route's `?<key>=` query (deep links such as
 * `/sites?tenant=<id>` from detail pages); the toolbar changes it from there.
 */
export function useQueryFilter(key: string): [Accessor<string>, Setter<string>] {
	return createSignal(queryParam(key))
}

/**
 * Multi-value counterpart of {@link useQueryFilter}: seeded from a
 * `?<key>=1,2` query, empty when absent.
 */
export function useQueryFilterList(key: string): [Accessor<string[]>, Setter<string[]>] {
	return createSignal(queryParam(key).split(',').filter(Boolean))
}

/** Chosen option values as ids for a server filter; `undefined` when none is set. */
export function idsOf(values: readonly string[]): number[] | undefined {
	const ids = values.flatMap((v) => parseId(v) ?? [])
	return ids.length > 0 ? ids : undefined
}

/** Values of an enum filter for a server query: unknown ones (e.g. from a URL) dropped, `undefined` when none is set. */
export function selectedValues<T extends string>(
	options: readonly T[],
	values: readonly string[],
): T[] | undefined {
	const selected = options.filter((option) => values.includes(option))
	return selected.length ? selected : undefined
}

/**
 * Multi-choice server-side filter shown in the FilterTable's Filters tab.
 * `value` holds the chosen option values as strings (`[]` = any). Lists with
 * saved filters also need theirs in `pages/saved_filters/fields.tsx`.
 */
export interface ListFilter {
	key: string
	label: string
	options: ComboboxOption[]
	value: Accessor<string[]>
	onChange: (value: string[]) => void
	/** Offers "is not": excluded values come `!`-prefixed (`parseFilterTableSelect`). */
	exclude?: boolean
}

/**
 * Binds the search signal (FilterTable's quick search, `q`) and the
 * multi-value `filters` to a server-filtered FilterTable.
 */
export function useListFilters<Row>(opts: {
	search: Accessor<string>
	setSearch: (value: string) => void
	filters?: () => readonly ListFilter[] | undefined
}): {
	filters: () => FilterTableFilter<Row>[]
	filterValues: () => FilterTableValues
	onFilterValuesChange: (values: FilterTableValues) => void
	/** Whether any filter (not the search) is set. */
	filtered: () => boolean
} {
	const list = (): readonly ListFilter[] => opts.filters?.() ?? []
	return {
		filters: () =>
			list().map((f: ListFilter): FilterTableFilter<Row> => ({
				key: f.key,
				label: f.label,
				type: 'select',
				options: f.options,
				// Most server filters only match ids/values, not `!`-prefixed exclusions.
				exclude: f.exclude ?? false,
			})),
		filterValues: () => {
			const values: FilterTableValues = { q: opts.search() }
			for (const f of list()) {
				if (f.value().length > 0) {
					values[f.key] = [...f.value()]
				}
			}
			return values
		},
		onFilterValuesChange: (values: FilterTableValues): void => {
			const q = values.q
			opts.setSearch(typeof q === 'string' ? q : '')
			// Diff against a snapshot first: a handler may reset a dependent
			// filter (site → location), which must not be undone here.
			const changed = list().flatMap((f: ListFilter) => {
				const v = values[f.key]
				const next = Array.isArray(v) ? v : v ? [v] : []
				const prev = f.value()
				return next.length === prev.length && next.every((x, i) => x === prev[i])
					? []
					: [{ f, next }]
			})
			for (const { f, next } of changed) {
				f.onChange(next)
			}
		},
		filtered: () => list().some((f: ListFilter) => f.value().length > 0),
	}
}

/** `{ id, name }` rows as filter options keyed by the stringified id. */
export function idOptions(
	rows: readonly { id: number; name: string }[] | undefined,
): ComboboxOption[] {
	return (rows ?? []).map((r) => ({ value: String(r.id), label: r.name }))
}

/** Persisted visible-column state for a DataTable column customizer. */
export function useTableColumns(
	storage_key: string,
	all_keys: string[],
	default_keys?: string[],
): [Accessor<string[]>, (visible: string[]) => void] {
	return use_visible_columns(storage_key, all_keys, default_keys ?? all_keys)
}

/** Rows picked for a bulk action; kept across pages, searches and filters. */
export interface RowSelection {
	/** Whether the checkboxes show at all. */
	active: () => boolean
	has: (id: number) => boolean
	toggle: (id: number, name: string, selected: boolean) => void
}

const SELECTION_COLUMN = 'select'

/** Leading checkbox column; the column customizer cannot hide it. */
function selectionColumn<Row extends { id: number }>(
	selection: RowSelection,
	rowName: (row: Row) => string,
): DataTableColumn<Row> {
	return {
		key: SELECTION_COLUMN,
		label: '',
		ariaLabel: t('bulkAi.select'),
		toggleable: false,
		width: '3rem',
		getValue: (row: Row): JSX.Element => (
			<input
				type="checkbox"
				aria-label={t('bulkAi.selectNamed', { name: rowName(row) })}
				checked={selection.has(row.id)}
				// Tab from the quick search goes to the row's link, so Enter opens it.
				onFocus={(e: FocusEvent & { currentTarget: HTMLInputElement }) => {
					const from = e.relatedTarget
					if (from instanceof HTMLInputElement && from.type !== 'checkbox') {
						e.currentTarget
							.closest('tr')
							?.querySelector<HTMLElement>('a[href]')
							?.focus()
					}
				}}
				onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
					selection.toggle(row.id, rowName(row), e.currentTarget.checked)
				}
			/>
		),
	}
}

/** Everything `EntityListPage` needs from {@link useEntityList}. */
export interface EntityList<Row> {
	noun: PluralKey
	search: Accessor<string>
	setSearch: Setter<string>
	sort: Accessor<string | undefined>
	order: Accessor<'asc' | 'desc'>
	handleSort: (key: string) => void
	clearSort: () => void
	page: QueryResource<Page<Row> | null>
	rows: Accessor<Row[]>
	pagination: Accessor<DataTablePagination>
	onPaginationChange: (next: { page: number; pageSize: number }) => void
	error: Accessor<string | null>
	setError: Setter<string | null>
	/** Whether the session may add/edit rows (`manage`, else `edit`). */
	canEdit: () => boolean
	/** Whether the session may delete rows (`manage`, else `delete`). */
	canDelete: () => boolean
	handleDelete: (row: Row, name: string) => Promise<void>
}

/**
 * State of a standard list page: search, sort and the page-specific
 * `filters` form the query for `fetch`. The search is seeded from the route's
 * `?q=` query (deep links such as the command palette's filtered lists).
 * Deletes confirm first and report through `error`. Omit `sort` for endpoints without sorting; `manage` replaces the
 * `edit`/`delete` permissions for admin lists (users, roles). `removeOf`
 * picks the delete call per row for lists mixing kinds (devices and VMs).
 */
export function useEntityList<
	Row extends { id: number },
	Sort extends string,
	F extends object,
>(opts: {
	noun: PluralKey
	sort?: Sort
	manage?: Permission
	filters?: () => F
	fetch: (
		query: {
			search: string
			sort?: Sort
			order: 'asc' | 'desc'
			page: number
			limit: number
		} & F,
	) => Promise<Result<Page<Row>, Error>>
	remove: RemoveFn
	removeOf?: (row: Row) => RemoveFn
}): EntityList<Row> {
	const canEdit = (): boolean => can(opts.manage ?? 'edit')
	const canDelete = (): boolean => can(opts.manage ?? 'delete')
	const [error, setError] = createSignal<string | null>(null)
	const [search, setSearch] = createSignal(queryParam('q'))
	const { sort, order, handleSort, clearSort } = useSort<Sort>(opts.noun, opts.sort)

	const paged = usePagedList({
		query: () => ({
			search: search(),
			sort: sort() ?? opts.sort,
			order: order(),
			...(opts.filters?.() ?? ({} as F)),
		}),
		fetch: opts.fetch,
		setError,
	})

	async function handleDelete(row: Row, name: string): Promise<void> {
		if (!window.confirm(t('list.confirmDelete', { noun: tp(opts.noun, 1), name }))) {
			return
		}
		setError(null)
		const remove = opts.removeOf?.(row) ?? opts.remove
		const res = await removeConfirmingFloorplan(remove, row.id, name)
		if (Result.isError(res)) {
			setError(res.error.message)
		}
	}

	return {
		noun: opts.noun,
		search,
		setSearch,
		sort,
		order,
		handleSort,
		clearSort,
		page: paged.page,
		rows: paged.rows,
		pagination: paged.pagination,
		onPaginationChange: paged.onPaginationChange,
		error,
		setError,
		canEdit,
		canDelete,
		handleDelete,
	}
}

/**
 * Loading line of a paged table. Rows of the previous page stay until the next
 * one arrives, so the line only shows without rows and the pager never jumps.
 */
export function ListLoading(props: { rows: readonly unknown[]; noun: string }): JSX.Element {
	return (
		<Show when={props.rows.length === 0}>
			<Loading message={t('list.loading', { noun: props.noun })} />
		</Show>
	)
}

/** One entry of {@link ListTabs}. */
export interface ListTab {
	label: string
	href: string
	active: boolean
}

/**
 * Sibling-list navigation (tenants ↔ tenant groups, sites ↔ site groups)
 * rendered in place of the list title, so switching costs no extra row.
 * Anchors keep the tabs deep-linkable; the active one gets
 * `aria-current="page"`.
 */
export function ListTabs(props: { title: string; tabs: readonly ListTab[] }): JSX.Element {
	return (
		<nav class="list-tabs" aria-label={props.title}>
			<h2 class="visually-hidden">{props.title}</h2>
			<For each={props.tabs}>
				{(tab: ListTab): JSX.Element => (
					<a href={tab.href} aria-current={tab.active ? 'page' : undefined}>
						{tab.label}
					</a>
				)}
			</For>
		</nav>
	)
}

/**
 * Standard list page around {@link useEntityList}. `filters` populate the
 * table's Filters tab; `filtered` tells the empty message whether something
 * beyond them (e.g. the tenant context) narrows the list. Without `editHref`
 * the rows only get the menu toggle.
 */
export function EntityListPage<Row extends { id: number }>(props: {
	list: EntityList<Row>
	title: string
	/** Sibling-list tabs shown instead of the title. */
	tabs?: readonly ListTab[]
	addHref: string
	/** Extra header buttons beside "+ Add" (e.g. Import). */
	headerActions?: JSX.Element
	filters?: readonly ListFilter[]
	filtered?: boolean
	columns: DataTableColumn<Row>[]
	/** Storage key of the persisted column choice, the saved filters and layouts. */
	columnsKey: string
	defaultColumns?: string[]
	rowName: (row: Row) => string
	/** Row key when ids are not unique within the list (mixed kinds); defaults to `id`. */
	rowKey?: (row: Row) => string | number
	editHref?: (row: Row) => string
	/** Add form pre-filled from a row; omitted leaves "Clone" out of the row menu. */
	cloneHref?: (row: Row) => string
	/** Further row-menu items between Clone and Delete; empty hides the item. */
	menuActions?: (row: Row) => readonly DropdownMenuItem[]
	/** Rows that can never be deleted (e.g. built-in records). */
	deletable?: (row: Row) => boolean
	/** Adds checkboxes for a bulk action in `headerActions`. */
	selection?: RowSelection
	emptyText: string
}): JSX.Element {
	const list = props.list
	const nouns = (): string => tp(list.noun, 2)
	const [visibleColumns, setVisibleColumns] = useTableColumns(
		props.columnsKey,
		props.columns.map((c) => c.key),
		props.defaultColumns,
	)
	const filters = useListFilters<Row>({
		search: list.search,
		setSearch: list.setSearch,
		filters: () => props.filters,
	})
	const columns = createMemo((): DataTableColumn<Row>[] =>
		props.selection?.active()
			? [selectionColumn(props.selection, props.rowName), ...props.columns]
			: props.columns,
	)
	// A remembered sort whose column is gone (or no longer sortable) falls back to the default.
	const storedSort = list.sort()
	if (
		storedSort !== undefined &&
		!props.columns.some((c) => c.key === storedSort && c.sortable === true)
	) {
		list.clearSort()
	}

	function emptyMessage(): string {
		// A filtered list reports the filter message even with a search set.
		const filtered = props.filtered === true || filters.filtered()
		return emptyListText({
			noun: nouns(),
			search: filtered ? '' : list.search(),
			filtered,
			empty: props.emptyText,
		})
	}

	const deletableRow = (row: Row): boolean => list.canDelete() && props.deletable?.(row) !== false
	const keyOf = (row: Row): string | number => props.rowKey?.(row) ?? row.id
	const menuItems = (row: Row): DropdownMenuEntry[] => [
		list.canEdit() && props.cloneHref && cloneItem(props.cloneHref(row)),
		...(props.menuActions?.(row) ?? []),
		deletableRow(row) && deleteItem(() => void list.handleDelete(row, props.rowName(row))),
	]

	function rowActions(row: Row): JSX.Element {
		return (
			<ListRowActions
				edit_href={list.canEdit() ? props.editHref?.(row) : undefined}
				name={props.rowName(row)}
				menu_items={menuItems(row)}
			/>
		)
	}

	return (
		<div>
			<ListPageHeader
				title={props.title}
				tabs={props.tabs}
				add_href={props.addHref}
				actions={props.headerActions}
				can_add={list.canEdit()}
			/>

			<FilterTable
				rows={list.rows}
				filters={filters.filters()}
				filterValues={filters.filterValues}
				onFilterValuesChange={filters.onFilterValuesChange}
				savedFiltersKey={props.columnsKey}
				savedLayoutsKey={props.columnsKey}
				manualFiltering
				quickSearchLabel={t('list.searchLabel', { noun: nouns() })}
				getRowId={keyOf}
				columns={columns()}
				fixedColumn={props.selection ? SELECTION_COLUMN : undefined}
				sortKey={list.sort}
				sortDirection={list.order}
				onSort={list.handleSort}
				onSortClear={list.clearSort}
				showColumnCustomizer
				visibleColumns={visibleColumns}
				onVisibleColumnsChange={setVisibleColumns}
				rowActions={list.canEdit() || list.canDelete() ? rowActions : undefined}
				pagination={list.pagination}
				onPaginationChange={list.onPaginationChange}
				loading={() => list.page.loading}
				loadingContent={<ListLoading rows={list.rows()} noun={nouns()} />}
				emptyContent={<Empty message={emptyMessage()} />}
			/>

			<InlineError message={list.error()} />
		</div>
	)
}

/**
 * List title (or sibling-list `tabs`) plus the "+ Add" button. `actions` renders extra header buttons
 * (e.g. the device-type Import button) beside "+ Add" inside a
 * `page-header-actions` wrapper. Both are write actions, hidden unless
 * `can_add`.
 */
function ListPageHeader(props: {
	title: string
	tabs?: readonly ListTab[]
	add_href: string
	actions?: JSX.Element
	can_add: boolean
}): JSX.Element {
	const addButton = (
		<button
			type="button"
			class="btn-add"
			onClick={(): void => {
				navigate(props.add_href)
			}}
		>
			{t('common.add')}
		</button>
	)
	return (
		<div class="page-header">
			<Show when={props.tabs} fallback={<h2>{props.title}</h2>}>
				{(tabs: () => readonly ListTab[]): JSX.Element => (
					<ListTabs title={props.title} tabs={tabs()} />
				)}
			</Show>
			<Show when={props.can_add}>
				<Show when={props.actions !== undefined} fallback={addButton}>
					<div class="page-header-actions">
						{addButton}
						{props.actions}
					</div>
				</Show>
			</Show>
		</div>
	)
}

/**
 * Per-row edit button plus the row menu. `edit_href` is optional:
 * lists without an edit page render the menu only.
 * `name` is the row's display name used in the button labels.
 */
function ListRowActions(props: {
	edit_href?: string
	name: string
	menu_items: readonly DropdownMenuEntry[]
}): JSX.Element {
	return (
		<div class="row-actions">
			<Show when={props.edit_href}>
				{(href: () => string) => (
					<button
						type="button"
						class="icon-btn"
						title={t('common.editNamed', { name: props.name })}
						aria-label={t('common.editNamed', { name: props.name })}
						onClick={() => navigate(href())}
					>
						<IconPencil size={16} />
					</button>
				)}
			</Show>
			<MoreActionsButton name={props.name} items={props.menu_items} />
		</div>
	)
}
