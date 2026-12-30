/**
 * `DataTable` and `FilterTable` from solid-components with their built-in
 * English labels (actions header, column customizer, pager, filter tabs and
 * form) replaced by localized defaults. Pages import them from here instead
 * of the package. Both enable column resizing by default (opt out with
 * `resizableColumns={false}`). Both persist their saved column layouts globally
 * when given a `savedLayoutsKey`; `FilterTable` also persists its saved filters
 * globally and the applied filters per browser when given a `savedFiltersKey`.
 * With both keys, a saved filter may name one of the table's saved layouts,
 * which picking the filter applies too.
 */
import {
	DataTable as BaseDataTable,
	FilterTable as BaseFilterTable,
	type DataTableColumn,
	type DataTableLayout,
	type DataTablePagination,
	type DataTableProps,
	type DataTableSavedLayout,
	type FilterTableFilter,
	type FilterTableProps,
	type FilterTableValue,
	type FilterTableValues,
} from '@serkonda7/solid-components'
import {
	createEffect,
	createSignal,
	type JSX,
	mergeProps,
	Show,
	splitProps,
	untrack,
} from 'solid-js'
import type { SavedFilterJson } from '../api/saved_filters'
import { t, tp } from '../i18n'
import { queryParam, replaceQuery, useRoutePath } from '../lib/router'
import { use_saved_filters } from '../lib/saved_filters'
import { use_saved_layouts } from '../lib/saved_layouts'
import { InlineError } from './feedback'

export type {
	DataTableColumn,
	DataTablePagination,
	DataTableProps,
	FilterTableFilter,
	FilterTableProps,
	FilterTableValues,
}

function tableLabels(): Pick<
	DataTableProps<never>,
	| 'actionsLabel'
	| 'columnCustomizerLabel'
	| 'columnCustomizerTitle'
	| 'columnCustomizerShowAllLabel'
	| 'columnCustomizerResetLabel'
	| 'savedLayoutsLabel'
	| 'saveLayoutLabel'
	| 'layoutNameLabel'
	| 'cancelLabel'
	| 'paginationLabels'
> {
	return {
		actionsLabel: t('table.actions'),
		columnCustomizerLabel: t('table.columns'),
		columnCustomizerTitle: t('table.shownColumns'),
		columnCustomizerShowAllLabel: t('table.showAll'),
		columnCustomizerResetLabel: t('table.reset'),
		savedLayoutsLabel: t('table.savedLayouts'),
		saveLayoutLabel: t('table.saveLayout'),
		layoutNameLabel: t('table.layoutName'),
		cancelLabel: t('common.cancel'),
		paginationLabels: {
			navigation: t('table.pagination'),
			previous: t('table.previousPage'),
			next: t('table.nextPage'),
			pageSize: t('table.rowsPerPage'),
			range: (first: number, last: number, total: number): string =>
				t('list.range', { from: first, to: last, total }),
		},
	}
}

/** Saved layouts under `key` as DataTable props, or none without a key. */
function savedLayoutProps(
	saved: ReturnType<typeof use_saved_layouts> | undefined,
): Pick<DataTableProps<never>, 'savedLayouts' | 'onSavedLayoutsChange'> {
	return saved
		? { savedLayouts: saved.savedLayouts, onSavedLayoutsChange: saved.onSavedLayoutsChange }
		: {}
}

/** Pixel width of a fixed first column. */
const FIXED_COLUMN_WIDTH = 48

/**
 * Keeps column `key` first and out of the saved layouts. The table has no
 * pinned columns, so its order and width are put back on the way into the
 * table and taken out on the way to storage. Layouts saved without the column
 * (or by users who do not see it) therefore still apply and match.
 */
function fixedColumnProps(
	key: string,
	saved: ReturnType<typeof use_saved_layouts> | undefined,
): Pick<
	DataTableProps<never>,
	| 'columnOrder'
	| 'onColumnOrderChange'
	| 'columnWidths'
	| 'onColumnWidthsChange'
	| 'savedLayouts'
	| 'onSavedLayoutsChange'
> {
	const [order, setOrder] = createSignal<string[]>([])
	const [widths, setWidths] = createSignal<Record<string, number>>({})
	const others = (keys: string[]): string[] => keys.filter((k) => k !== key)
	const sized = (all: Record<string, number>): Record<string, number> =>
		Object.keys(all).length > 0 ? { ...all, [key]: FIXED_COLUMN_WIDTH } : all
	const pin = (layout: DataTableLayout): DataTableLayout => ({
		...layout,
		columnOrder: [key, ...others(layout.columnOrder)],
		columnWidths: sized(layout.columnWidths ?? {}),
	})
	const unpin = (layout: DataTableLayout): DataTableLayout => {
		const { [key]: _, ...columnWidths } = layout.columnWidths ?? {}
		return { ...layout, columnOrder: others(layout.columnOrder), columnWidths }
	}
	return {
		columnOrder: () => [key, ...others(order())],
		onColumnOrderChange: setOrder,
		columnWidths: widths,
		onColumnWidthsChange: (next: Record<string, number>) => setWidths(sized(next)),
		...(saved
			? {
					savedLayouts: () =>
						saved
							.savedLayouts()
							.map((entry) => ({ ...entry, layout: pin(entry.layout) })),
					onSavedLayoutsChange: (next: DataTableSavedLayout[]) =>
						saved.onSavedLayoutsChange(
							next.map((entry) => ({ ...entry, layout: unpin(entry.layout) })),
						),
				}
			: {}),
	}
}

/**
 * `savedLayoutsKey` turns on saved column layouts (needs `showColumnCustomizer`),
 * stored on the server under that table key and shared by all users; a failed
 * load or save shows below the table.
 */
export function DataTable<TRow>(
	props: DataTableProps<TRow> & { savedLayoutsKey?: string },
): JSX.Element {
	const [local, tableProps] = splitProps(props, ['savedLayoutsKey'])
	const layouts = local.savedLayoutsKey ? use_saved_layouts(local.savedLayoutsKey) : undefined
	const merged = mergeProps(
		{ resizableColumns: true },
		tableLabels(),
		savedLayoutProps(layouts),
		tableProps,
	)
	return (
		<>
			<BaseDataTable {...merged} />
			{layouts && <InlineError message={layouts.error()} />}
		</>
	)
}

/**
 * The filter form deletes without asking, but saved filters are shared by all
 * users: false when `next` lacks a filter the user wants to keep.
 */
function confirmFilterDelete(saved: SavedFilterJson[], next: SavedFilterJson[]): boolean {
	const deleted = saved.find((s) => !next.some((n) => n.name === s.name))
	return (
		deleted === undefined ||
		window.confirm(
			t('list.confirmDelete', { noun: tp('noun.savedFilter', 1), name: deleted.name }),
		)
	)
}

/** Query param naming a saved filter to apply (`/devices?filter=PCs`). */
export const SAVED_FILTER_PARAM = 'filter'

/** A filter value as one query value: list items joined by `,`. */
function queryValue(value: FilterTableValue | undefined): string {
	return Array.isArray(value) ? value.join(',') : (value ?? '').trim()
}

/** Whether two filter sets apply the same filters (list order and blanks ignored). */
function sameFilterValues(a: FilterTableValues, b: FilterTableValues): boolean {
	const set = (v: FilterTableValue | undefined): Set<string> =>
		new Set((Array.isArray(v) ? v : [v ?? '']).map((x) => x.trim()).filter(Boolean))
	const keys = new Set([...Object.keys(a), ...Object.keys(b)])
	return [...keys].every((key) => {
		const x = set(a[key])
		const y = set(b[key])
		return x.size === y.size && [...x].every((v) => y.has(v))
	})
}

/**
 * `savedFiltersKey` turns on saved filters, stored on the server under that
 * table key and shared by all users; a failed load or save shows below the table.
 * It also keeps the applied filters in localStorage under
 * `conex:filters:<key>`, restored on the next visit unless the page was opened
 * with a query (a deep link such as `/sites?tenant=<id>` sets its own filters),
 * and mirrors them into the URL query, one param per filter key (lists joined
 * by `,`), so the page must seed its filters from those params. A saved filter
 * the applied filters match is named by `?filter=<name>`; opening such a link
 * applies that saved filter (and its layout) once the saved filters loaded.
 * `savedLayoutsKey` works as on {@link DataTable}. `fixedColumn` names a column
 * that stays first whatever the layout; it must also lead `columns`.
 */
export function FilterTable<TRow>(
	props: FilterTableProps<TRow> & {
		savedFiltersKey?: string
		savedLayoutsKey?: string
		fixedColumn?: string
	},
): JSX.Element {
	const [local, tableProps] = splitProps(props, [
		'savedFiltersKey',
		'savedLayoutsKey',
		'fixedColumn',
	])
	const saved = local.savedFiltersKey ? use_saved_filters(local.savedFiltersKey) : undefined
	const layouts = local.savedLayoutsKey ? use_saved_layouts(local.savedLayoutsKey) : undefined
	const routePath = useRoutePath()
	const deepLink = routePath.split('#')[0]?.includes('?') ?? false
	const [linkedLayout, setLinkedLayout] = createSignal<DataTableLayout>()
	const merged = mergeProps(
		{ resizableColumns: true },
		tableLabels(),
		{
			quickSearchLabel: t('common.quickSearch'),
			resultsLabel: t('table.results'),
			filtersLabel: t('table.filters'),
			applyLabel: t('table.applyFilters'),
			resetLabel: t('table.reset'),
			clearAllLabel: t('table.clearAll'),
			anyLabel: t('table.any'),
			yesLabel: t('common.yes'),
			noLabel: t('common.no'),
			savedFiltersLabel: t('table.savedFilters'),
			saveLabel: t('common.save'),
			saveNameLabel: t('table.filterName'),
			saveLayoutChoiceLabel: t('table.filterLayout'),
			noLayoutLabel: t('table.noLayout'),
			clearSavedFilterLabel: t('table.clearSavedFilter'),
			deleteSavedFilterLabel: t('table.deleteSavedFilter'),
			removeLabel: t('common.remove'),
			isLabel: t('table.is'),
			isNotLabel: t('table.isNot'),
			conditionLabel: t('table.condition'),
			noneLabel: t('table.none'),
			customLabel: t('table.customRange'),
		},
		saved
			? {
					savedFilters: saved.savedFilters,
					onSavedFiltersChange: (next: SavedFilterJson[]) => {
						if (confirmFilterDelete(saved.savedFilters(), next)) {
							saved.onSavedFiltersChange(next)
						}
					},
					filterStorageKey: `conex:filters:${local.savedFiltersKey}`,
					restoreFilters: !deepLink,
					layout: linkedLayout,
				}
			: {},
		savedLayoutProps(layouts),
		local.fixedColumn ? fixedColumnProps(local.fixedColumn, layouts) : {},
		tableProps,
	)
	if (saved) {
		useFilterUrl(
			merged,
			saved,
			layouts,
			queryParam(SAVED_FILTER_PARAM, routePath),
			setLinkedLayout,
		)
	}
	return (
		<>
			<BaseFilterTable {...merged} />
			{saved && <InlineError message={saved.error()} />}
			{layouts && <InlineError message={layouts.error()} />}
		</>
	)
}

/**
 * Applies the saved filter `linked` names once the saved filters (and
 * layouts) loaded, then keeps the URL query in step with the applied filters.
 */
function useFilterUrl<TRow>(
	table: FilterTableProps<TRow>,
	saved: ReturnType<typeof use_saved_filters>,
	layouts: ReturnType<typeof use_saved_layouts> | undefined,
	linked: string,
	setLayout: (layout: DataTableLayout) => void,
): void {
	const [pending, setPending] = createSignal(linked !== '')
	const values = (): FilterTableValues => {
		const v = table.filterValues
		return (typeof v === 'function' ? v() : v) ?? {}
	}

	createEffect(() => {
		if (!pending() || !saved.loaded() || (layouts !== undefined && !layouts.loaded())) {
			return
		}
		setPending(false)
		const filter = untrack(saved.savedFilters).find((f) => f.name === linked)
		if (!filter) {
			return
		}
		untrack(() => table.onFilterValuesChange?.(filter.values))
		const all = untrack(() => {
			const l = table.savedLayouts
			return (typeof l === 'function' ? l() : l) ?? []
		})
		const layout = all.find((l) => l.name === filter.layout)?.layout
		if (layout) {
			setLayout({ ...layout })
		}
	})

	createEffect(() => {
		const current = values()
		const params: Record<string, string> = {}
		for (const f of table.filters) {
			params[f.key] = queryValue(current[f.key])
		}
		// A link keeps its name until its saved filter is applied.
		const matching = Object.values(params).some(Boolean)
			? saved.savedFilters().filter((f) => sameFilterValues(f.values, current))
			: []
		params[SAVED_FILTER_PARAM] = pending()
			? linked
			: ((matching.find((f) => f.name === linked) ?? matching[0])?.name ?? '')
		replaceQuery(params)
	})
}

/**
 * Column linking each row to its detail page (`<base>/<id>`). In-app links
 * need no click handler: the shell routes every plain `<a href="/…">`.
 */
export function nameColumn<TRow extends { id: number; name: string }>(
	label: string,
	base: string,
	opts?: { sortable?: boolean; rowLabel?: (row: TRow) => string },
): DataTableColumn<TRow> {
	return {
		key: 'name',
		label,
		sortable: opts?.sortable,
		getValue: (row: TRow): JSX.Element => (
			<a href={`${base}/${row.id}`}>{opts?.rowLabel ? opts.rowLabel(row) : row.name}</a>
		),
	}
}

/** Count cell linking to the related list; zero has nothing to show there. */
export function CountLink(props: { count: number; href: string }): JSX.Element {
	return (
		<Show when={props.count > 0} fallback="0">
			<a href={props.href}>{props.count}</a>
		</Show>
	)
}

/** Truncated description column with the full text as tooltip. */
export function descriptionColumn<TRow extends { description: string | null }>(opts?: {
	sortable?: boolean
}): DataTableColumn<TRow> {
	return {
		key: 'description',
		label: t('common.description'),
		sortable: opts?.sortable,
		class: 'cell-truncate',
		getValue: (row: TRow): JSX.Element => (
			<span title={row.description ?? ''}>{row.description || '—'}</span>
		),
	}
}
