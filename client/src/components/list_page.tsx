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

import type { ComboboxOption } from '@serkonda7/solid-components'
import { IconCopy, IconPencil, IconTrash } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { Page, Permission } from 'shared/src/types'
import {
	type Accessor,
	type Component,
	createMemo,
	createSignal,
	For,
	type JSX,
	onCleanup,
	onMount,
	type Setter,
	Show,
} from 'solid-js'
import { Portal } from 'solid-js/web'
import { type PluralKey, t, tp } from '../i18n'
import { use_visible_columns } from '../lib/column_visibility'
import { useDismiss } from '../lib/dismiss'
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
import { MoreActionsButton } from './more_actions_button'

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

/** Extra row-menu item beside Clone and Delete. */
export interface RowMenuAction {
	label: string
	icon: Component<{ size?: number }>
	onSelect: () => void
}

/**
 * Anchor for the row menu, rendered in a Portal so the table's scroll
 * container can never clip it. `edge` is a viewport `top` offset when
 * opening downward, a `bottom` offset when flipped upward.
 */
export interface RowMenuAnchor {
	/** Row key (`getRowId`), unique within the list. */
	key: string | number
	name: string
	edge: number
	right: number
	up: boolean
}

/** Three-item menu height estimate; only the upward flip depends on it. */
const ROW_MENU_HEIGHT = 140
const ROW_MENU_GAP = 4

/**
 * Anchors the row menu to its toggle button in viewport coordinates,
 * flipped upward when there is no room below (e.g. the last table row).
 */
function anchorBelow(button: HTMLElement, key: string | number, name: string): RowMenuAnchor {
	const rect = button.getBoundingClientRect()
	const spaceBelow = window.innerHeight - rect.bottom - ROW_MENU_GAP
	const spaceAbove = rect.top - ROW_MENU_GAP
	const up = spaceBelow < ROW_MENU_HEIGHT && spaceAbove >= ROW_MENU_HEIGHT
	return {
		key,
		name,
		edge: up ? window.innerHeight - rect.top + ROW_MENU_GAP : rect.bottom + ROW_MENU_GAP,
		right: Math.max(0, window.innerWidth - rect.right),
		up,
	}
}

/** Viewport-anchored row menu with outside/scroll/resize dismiss. */
export function useRowMenu(): {
	openMenu: Accessor<RowMenuAnchor | null>
	closeMenu: () => void
	toggleMenu: (
		e: MouseEvent & { currentTarget: HTMLButtonElement },
		key: string | number,
		name: string,
	) => void
} {
	const [openMenu, setOpenMenu] = createSignal<RowMenuAnchor | null>(null)
	function closeMenu(): void {
		setOpenMenu(null)
	}

	// The portaled menu sits outside its toggle's wrapper, so both count as inside.
	useDismiss('.row-menu-wrap, .row-menu', closeMenu)
	onMount(() => {
		// The menu is viewport-anchored, so any scroll or resize dismisses it
		// too instead of leaving it adrift.
		window.addEventListener('scroll', closeMenu, true)
		window.addEventListener('resize', closeMenu)
		onCleanup(() => {
			window.removeEventListener('scroll', closeMenu, true)
			window.removeEventListener('resize', closeMenu)
		})
	})

	function toggleMenu(
		e: MouseEvent & { currentTarget: HTMLButtonElement },
		key: string | number,
		name: string,
	): void {
		setOpenMenu(openMenu()?.key === key ? null : anchorBelow(e.currentTarget, key, name))
	}

	return { openMenu, closeMenu, toggleMenu }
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
	menuActions?: (row: Row) => readonly RowMenuAction[]
	/** Rows that can never be deleted (e.g. built-in records). */
	deletable?: (row: Row) => boolean
	/** Adds checkboxes for a bulk action in `headerActions`. */
	selection?: RowSelection
	emptyText: string
}): JSX.Element {
	const list = props.list
	const nouns = (): string => tp(list.noun, 2)
	const { openMenu, closeMenu, toggleMenu } = useRowMenu()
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

	const cloneable = (): boolean => list.canEdit() && props.cloneHref !== undefined
	const actionsOf = (row: Row): readonly RowMenuAction[] => props.menuActions?.(row) ?? []
	const deletableRow = (row: Row): boolean => list.canDelete() && props.deletable?.(row) !== false
	const keyOf = (row: Row): string | number => props.rowKey?.(row) ?? row.id
	const menuRow = (menu: RowMenuAnchor): Row | undefined =>
		list.rows().find((r) => keyOf(r) === menu.key)

	function rowActions(row: Row): JSX.Element {
		const name = props.rowName(row)
		return (
			<ListRowActions
				edit_href={list.canEdit() ? props.editHref?.(row) : undefined}
				has_menu={cloneable() || actionsOf(row).length > 0 || deletableRow(row)}
				name={name}
				menu_open={openMenu()?.key === keyOf(row)}
				onToggleMenu={(e: MouseEvent & { currentTarget: HTMLButtonElement }): void =>
					toggleMenu(e, keyOf(row), name)
				}
				onCloseMenu={closeMenu}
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

			<RowMenu
				menu={openMenu}
				onClose={closeMenu}
				cloneHref={(menu: RowMenuAnchor): string | undefined => {
					const row = menuRow(menu)
					return cloneable() && row ? props.cloneHref?.(row) : undefined
				}}
				actions={(menu: RowMenuAnchor): readonly RowMenuAction[] => {
					const row = menuRow(menu)
					return row ? actionsOf(row) : []
				}}
				deletable={(menu: RowMenuAnchor): boolean => {
					const row = menuRow(menu)
					return row !== undefined && deletableRow(row)
				}}
				onDelete={(menu: RowMenuAnchor): void => {
					const row = menuRow(menu)
					if (row) {
						void list.handleDelete(row, menu.name)
					}
				}}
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
 * Per-row edit button plus the row-menu toggle. `edit_href` is optional:
 * lists without an edit page render the menu toggle only.
 * `has_menu: false` drops the menu toggle (no menu item to offer).
 * `name` is the row's display name used in the button labels.
 */
function ListRowActions(props: {
	edit_href?: string
	has_menu: boolean
	name: string
	menu_open: boolean
	onToggleMenu: (e: MouseEvent & { currentTarget: HTMLButtonElement }) => void
	onCloseMenu: () => void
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
			<Show when={props.has_menu}>
				<MoreActionsButton
					name={props.name}
					open={props.menu_open}
					onToggle={props.onToggleMenu}
					onClose={props.onCloseMenu}
				/>
			</Show>
		</div>
	)
}

/** Portal row menu with the Clone, extra action and Delete items a row offers. */
export function RowMenu(props: {
	menu: Accessor<RowMenuAnchor | null>
	onClose: () => void
	/** Clone target of the menu's row; undefined hides "Clone". */
	cloneHref: (menu: RowMenuAnchor) => string | undefined
	actions: (menu: RowMenuAnchor) => readonly RowMenuAction[]
	deletable: (menu: RowMenuAnchor) => boolean
	onDelete: (menu: RowMenuAnchor) => void
}): JSX.Element {
	const closeOnEscape = (e: KeyboardEvent): void => {
		if (e.key === 'Escape') {
			props.onClose()
		}
	}
	return (
		<Show when={props.menu()}>
			{(menu: () => RowMenuAnchor) => (
				<Portal>
					<div
						class="row-menu"
						role="menu"
						aria-label={t('common.actionsFor', { name: menu().name })}
						style={{
							top: menu().up ? undefined : `${menu().edge}px`,
							bottom: menu().up ? `${menu().edge}px` : undefined,
							right: `${menu().right}px`,
						}}
					>
						<Show when={props.cloneHref(menu())}>
							{(href: () => string) => (
								<button
									type="button"
									role="menuitem"
									class="row-menu-item"
									onClick={() => {
										props.onClose()
										navigate(href())
									}}
									onKeyDown={closeOnEscape}
								>
									<IconCopy size={16} />
									{t('common.clone')}
								</button>
							)}
						</Show>
						<For each={props.actions(menu())}>
							{(action: RowMenuAction): JSX.Element => (
								<button
									type="button"
									role="menuitem"
									class="row-menu-item"
									onClick={() => {
										props.onClose()
										action.onSelect()
									}}
									onKeyDown={closeOnEscape}
								>
									<action.icon size={16} />
									{action.label}
								</button>
							)}
						</For>
						<Show when={props.deletable(menu())}>
							<button
								type="button"
								role="menuitem"
								class="row-menu-item row-menu-danger"
								onClick={() => {
									const current = menu()
									props.onClose()
									props.onDelete(current)
								}}
								onKeyDown={closeOnEscape}
							>
								<IconTrash size={16} />
								{t('common.delete')}
							</button>
						</Show>
					</div>
				</Portal>
			)}
		</Show>
	)
}
