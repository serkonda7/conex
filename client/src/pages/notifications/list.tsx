import { createSignal, type JSX } from 'solid-js'
import {
	fetch_notifications,
	type NotificationJson,
	type NotificationSort,
} from '../../api/notifications'
import { type DataTableColumn, FilterTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import {
	emptyListText,
	idOptions,
	idsOf,
	ListLoading,
	useListFilters,
	useQueryFilterList,
	useSort,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import { usePagedList } from '../../lib/paged_list'
import { contextTenantRows } from '../../lib/tenant_context'
import { formatRelative, formatTime } from '../../lib/time'
import {
	NotificationStateBadge,
	NotificationStateButton,
	notificationMessage,
	notificationTenant,
} from './common'

/**
 * /notifications — the queue of background results to verify (e.g. objects a
 * sync linked on its own), open ones first by default. Ignores the tenant
 * context, like the bell's count, so nothing to verify is missed; the tenant
 * filter (or `?tenant=<id>`) narrows it. Each entry opens its details; marking
 * it done settles it for everyone who sees it.
 */
export function NotificationsPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [search, setSearch] = createSignal('')
	const [tenant, setTenant] = useQueryFilterList('tenant')
	const filters = useListFilters<NotificationJson>({
		search,
		setSearch,
		filters: () => [
			{
				key: 'tenant',
				label: t('entity.tenant.one'),
				options: idOptions(contextTenantRows()),
				value: tenant,
				onChange: setTenant,
			},
		],
	})

	const { sort, order, handleSort, clearSort } = useSort<NotificationSort>(
		'notifications',
		'state',
		'desc',
	)

	const notifications = usePagedList({
		query: () => ({
			search: search(),
			tenant: idsOf(tenant()),
			sort: sort(),
			order: order(),
		}),
		fetch: fetch_notifications,
		setError,
	})

	const columns: DataTableColumn<NotificationJson>[] = [
		{
			key: 'created_at',
			label: t('changelog.time'),
			class: 'cell-nowrap',
			sortable: true,
			getValue: (n: NotificationJson): JSX.Element => (
				<span title={formatTime(n.created_at)}>{formatRelative(n.created_at)}</span>
			),
		},
		{
			key: 'kind',
			label: t('notifications.message'),
			sortable: true,
			getValue: (n: NotificationJson): JSX.Element => (
				<a href={`/notifications/${n.id}`}>{notificationMessage(n)}</a>
			),
		},
		{
			key: 'tenant',
			label: t('entity.tenant.one'),
			getValue: (n: NotificationJson): string => notificationTenant(n),
		},
		{
			key: 'state',
			label: t('common.status'),
			sortable: true,
			getValue: (n: NotificationJson): JSX.Element => (
				<span title={n.resolved_by ?? undefined}>
					<NotificationStateBadge state={n.state} />
				</span>
			),
		},
		{
			key: 'actions',
			label: '',
			class: 'cell-nowrap',
			getValue: (n: NotificationJson): JSX.Element => (
				<NotificationStateButton notification={n} setError={setError} />
			),
		},
	]

	const emptyText = (): string =>
		emptyListText({
			noun: tp('noun.notification', 2),
			search: search(),
			filtered: filters.filtered(),
			empty: t('notifications.empty'),
		})

	return (
		<div>
			<div class="page-header">
				<h2>{tp('entity.notification', 2)}</h2>
			</div>

			<FilterTable
				rows={notifications.rows}
				filters={filters.filters()}
				filterValues={filters.filterValues}
				onFilterValuesChange={filters.onFilterValuesChange}
				manualFiltering
				quickSearchLabel={t('list.searchLabel', { noun: tp('noun.notification', 2) })}
				getRowId={(n: NotificationJson): number => n.id}
				columns={columns}
				sortKey={sort}
				sortDirection={order}
				onSort={handleSort}
				onSortClear={clearSort}
				pagination={notifications.pagination}
				onPaginationChange={notifications.onPaginationChange}
				loading={() => notifications.page.loading}
				loadingContent={
					<ListLoading rows={notifications.rows()} noun={tp('noun.notification', 2)} />
				}
				emptyContent={<Empty message={emptyText()} />}
			/>

			<InlineError message={error()} />
		</div>
	)
}
