import { createSignal, type JSX } from 'solid-js'
import {
	fetch_notifications,
	type NotificationJson,
	type NotificationSort,
} from '../../api/notifications'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import { ListLoading, useQueryFilter, useSort } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { usePagedList } from '../../lib/paged_list'
import { parseId } from '../../lib/router'
import { tenantContextFilters } from '../../lib/tenant_context'
import { formatRelative, formatTime } from '../../lib/time'
import {
	NotificationStateBadge,
	NotificationStateButton,
	notificationMessage,
	notificationTenant,
} from './common'

/**
 * /notifications — the queue of background results to verify (e.g. objects a
 * sync linked on its own), open ones first by default and narrowed by the
 * tenant context. Each entry opens its details; marking it done settles it
 * for everyone who sees it.
 */
export function NotificationsPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [filterTenant] = useQueryFilter('tenant')

	const { sort, order, handleSort, clearSort } = useSort<NotificationSort>(
		'notifications',
		'state',
		'desc',
	)

	const notifications = usePagedList({
		query: () => ({
			...tenantContextFilters(parseId(filterTenant()) ?? undefined),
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

	return (
		<div>
			<div class="page-header">
				<h2>{tp('entity.notification', 2)}</h2>
			</div>

			<DataTable
				rows={notifications.rows}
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
				emptyContent={<Empty message={t('notifications.empty')} />}
			/>

			<InlineError message={error()} />
		</div>
	)
}
