import { IconInfoCircle } from '@tabler/icons-solidjs'
import { CHANGE_ACTIONS, CHANGE_OBJECT_TYPES } from 'shared/src/schemas'
import { type Accessor, createSignal, type JSX, Show } from 'solid-js'
import { type ChangelogSort, fetch_changelog, type ObjectChangeListItem } from '../../api/changelog'
import { type DataTableColumn, FilterTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import {
	emptyListText,
	ListLoading,
	selectedValues,
	useListFilters,
	useQueryFilter,
	useQueryFilterList,
	useSort,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { changeActionOptions, changeObjectLabel, changeObjectOptions } from '../../i18n/labels'
import { usePagedList } from '../../lib/paged_list'
import { parseId } from '../../lib/router'
import {
	contextGroups,
	contextTenantRows,
	tenantContext,
	tenantContextFilters,
} from '../../lib/tenant_context'
import { formatRelative, formatTime } from '../../lib/time'
import { ChangeActionBadge, ChangedObjectLink, changeUser } from './common'

/**
 * /changelog — NetBox-style history of inventory changes, newest first by
 * default and narrowed by the tenant context (or `?tenant=<id>`). Sortable by
 * every column; searchable by object name or user and filterable by action and
 * object type. Each entry links to its diff.
 */
export function ChangelogPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [filterTenant] = useQueryFilter('tenant')
	const [search, setSearch] = createSignal('')
	const [action, setAction] = useQueryFilterList('action')
	const [objectType, setObjectType] = useQueryFilterList('object_type')
	const filters = useListFilters<ObjectChangeListItem>({
		search,
		setSearch,
		filters: () => [
			{
				key: 'action',
				label: t('changelog.action'),
				options: changeActionOptions(),
				value: action,
				onChange: setAction,
			},
			{
				key: 'object_type',
				label: t('common.type'),
				options: changeObjectOptions(),
				value: objectType,
				onChange: setObjectType,
			},
		],
	})

	// Names the tenant (or group) the list is narrowed to, if any.
	const scopeHint = (): string | undefined => {
		const scope = tenantContextFilters(parseId(filterTenant()) ?? undefined)
		if (scope.tenant !== undefined) {
			const name = contextTenantRows().find((row) => row.id === scope.tenant)?.name
			return name === undefined ? undefined : t('changelog.scopeTenant', { tenant: name })
		}
		if (scope.tenant_group !== undefined) {
			const name = contextGroups().find((g) => g.id === scope.tenant_group)?.name
			return name === undefined ? undefined : t('changelog.scopeGroup', { group: name })
		}
		return undefined
	}

	const { sort, order, handleSort, clearSort } = useSort<ChangelogSort>(
		'changelog',
		'created_at',
		'desc',
	)

	const changes = usePagedList({
		query: () => ({
			search: search(),
			action: selectedValues(CHANGE_ACTIONS, action()),
			object_type: selectedValues(CHANGE_OBJECT_TYPES, objectType()),
			...tenantContextFilters(parseId(filterTenant()) ?? undefined),
			sort: sort(),
			order: order(),
		}),
		fetch: fetch_changelog,
		setError,
	})

	const columns: DataTableColumn<ObjectChangeListItem>[] = [
		{
			key: 'created_at',
			label: t('changelog.time'),
			class: 'cell-nowrap',
			sortable: true,
			getValue: (c: ObjectChangeListItem): JSX.Element => (
				<a href={`/changelog/${c.id}`} title={formatTime(c.created_at)}>
					{formatRelative(c.created_at)}
				</a>
			),
		},
		{
			key: 'username',
			label: t('entity.user.one'),
			sortable: true,
			getValue: (c: ObjectChangeListItem): string => changeUser(c),
		},
		{
			key: 'action',
			label: t('changelog.action'),
			sortable: true,
			getValue: (c: ObjectChangeListItem): JSX.Element => (
				<ChangeActionBadge action={c.action} />
			),
		},
		{
			key: 'object_type',
			label: t('common.type'),
			sortable: true,
			getValue: (c: ObjectChangeListItem): string => changeObjectLabel(c.object_type),
		},
		{
			key: 'object_repr',
			label: t('changelog.object'),
			sortable: true,
			getValue: (c: ObjectChangeListItem): JSX.Element => <ChangedObjectLink change={c} />,
		},
	]

	const emptyText = (): string =>
		emptyListText({
			noun: tp('noun.change', 2),
			search: search(),
			filtered:
				action().length > 0 ||
				objectType().length > 0 ||
				filterTenant() !== '' ||
				tenantContext().kind !== 'all',
			empty: t('changelog.empty'),
		})

	return (
		<div>
			<div class="page-header">
				<div class="page-header-title">
					<h2>{t('entity.changelog')}</h2>
					<Show when={scopeHint()}>
						{(hint: Accessor<string>): JSX.Element => (
							<span class="page-header-hint">
								<IconLabel icon={IconInfoCircle}>{hint()}</IconLabel>
							</span>
						)}
					</Show>
				</div>
			</div>

			<FilterTable
				rows={changes.rows}
				filters={filters.filters()}
				filterValues={filters.filterValues}
				onFilterValuesChange={filters.onFilterValuesChange}
				savedFiltersKey="changelog"
				manualFiltering
				quickSearchLabel={t('list.searchLabel', { noun: tp('noun.change', 2) })}
				getRowId={(c: ObjectChangeListItem): number => c.id}
				columns={columns}
				sortKey={sort}
				sortDirection={order}
				onSort={handleSort}
				onSortClear={clearSort}
				pagination={changes.pagination}
				onPaginationChange={changes.onPaginationChange}
				loading={() => changes.page.loading}
				loadingContent={<ListLoading rows={changes.rows()} noun={tp('noun.change', 2)} />}
				emptyContent={<Empty message={emptyText()} />}
			/>

			<InlineError message={error()} />
		</div>
	)
}
