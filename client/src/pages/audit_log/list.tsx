import {
	AUDIT_EVENTS,
	type AuditApiTokenDetail,
	type AuditDetail,
	type AuditDeviceDetail,
	type AuditEvent,
	type AuditRoleDetail,
	type AuditTicketDetail,
	type AuditUserDetail,
	type Permission,
} from 'shared/src/schemas'
import { createSignal, type JSX, Show } from 'solid-js'
import { type AuditLogEntryJson, type AuditLogSort, fetch_audit_log } from '../../api/audit_log'
import { type DataTableColumn, FilterTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import {
	emptyListText,
	ListLoading,
	selectedValues,
	useListFilters,
	useQueryFilterList,
	useSort,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import {
	auditEventLabel,
	auditEventOptions,
	compareFieldLabel,
	compareValueLabel,
	permissionLabel,
	providerLabel,
} from '../../i18n/labels'
import { usePagedList } from '../../lib/paged_list'
import { formatDay, formatRelative, formatTime } from '../../lib/time'
import { shortUserAgent } from '../../lib/user_agent'

const AUDIT_EVENT_BADGE: Record<AuditEvent, string> = {
	'login.success': 'badge-active',
	'login.failure': 'badge-decommissioned',
	'password.change': 'badge-planned',
	'password.reset': 'badge-planned',
	'passkey.create': 'badge-planned',
	'passkey.delete': 'badge-decommissioned',
	'user.role_change': 'badge-planned',
	'role.create': 'badge-planned',
	'role.update': 'badge-planned',
	'role.delete': 'badge-decommissioned',
	'api_token.create': 'badge-planned',
	'api_token.delete': 'badge-decommissioned',
	'integration.device_create': 'badge-planned',
	'integration.device_update': 'badge-planned',
	'integration.ticket_create': 'badge-planned',
	'integration.ticket_comment': 'badge-planned',
}

/** Device a `integration.*` event wrote, with what changed externally. */
function DeviceDetail(props: { detail: AuditDeviceDetail }): JSX.Element {
	const d = (): AuditDeviceDetail => props.detail
	const value = (v: string | null | undefined): string => v || t('audit.emptyValue')
	return (
		<span>
			<Show when={d().device_id} fallback={d().device_name}>
				{(id: () => number): JSX.Element => (
					<a href={`/devices/${id()}`}>{d().device_name}</a>
				)}
			</Show>{' '}
			<span class="text-muted">
				{d().field
					? t('audit.deviceUpdated', {
							field: compareFieldLabel(d().field ?? '', d().port_number),
							provider: providerLabel(d().provider),
							from: value(compareValueLabel(d().field ?? null, d().from ?? null)),
							to: value(compareValueLabel(d().field ?? null, d().to ?? null)),
						})
					: t('audit.deviceCreated', { provider: providerLabel(d().provider) })}
			</span>
		</span>
	)
}

/** Ticket opened or commented on externally: its title, external id, tenant and device. */
function TicketDetail(props: { detail: AuditTicketDetail }): JSX.Element {
	const d = (): AuditTicketDetail => props.detail
	return (
		<span>
			{d().title}{' '}
			<span class="text-muted">
				{t('audit.ticketCreated', {
					id: d().ticket_id,
					provider: providerLabel(d().provider),
					tenant: d().tenant_name,
				})}
			</span>
			<Show when={d().device_id}>
				{(id: () => number): JSX.Element => (
					<>
						{' · '}
						<a href={`/devices/${id()}`}>{d().device_name}</a>
					</>
				)}
			</Show>
		</span>
	)
}

/** Account a reset or role change hit, with the role it moved between. */
function UserDetail(props: { detail: AuditUserDetail }): JSX.Element {
	const d = (): AuditUserDetail => props.detail
	return (
		<span>
			{t('audit.targetUser', { username: d().target_username })}
			<Show when={d().to_role}>
				{(to: () => string): JSX.Element => (
					<>
						{' '}
						<span class="text-muted">
							{d().from_role
								? t('audit.roleChanged', { from: d().from_role ?? '', to: to() })
								: t('audit.roleAssigned', { role: to() })}
						</span>
					</>
				)}
			</Show>
		</span>
	)
}

/** Role a `role.*` event changed: its rename and permissions gained or lost. */
function RoleDetail(props: { detail: AuditRoleDetail }): JSX.Element {
	const d = (): AuditRoleDetail => props.detail
	const list = (permissions: Permission[]): string => permissions.map(permissionLabel).join(', ')
	const changes = (): string[] => [
		...(d().renamed_from ? [t('audit.renamedFrom', { name: d().renamed_from ?? '' })] : []),
		...(d().added?.length
			? [t('audit.permissionsAdded', { permissions: list(d().added ?? []) })]
			: []),
		...(d().removed?.length
			? [t('audit.permissionsRemoved', { permissions: list(d().removed ?? []) })]
			: []),
	]
	return (
		<span>
			{d().role_name} <span class="text-muted">{changes().join('; ')}</span>
		</span>
	)
}

/** API token an `api_token.*` event created or deleted: its prefix and tenant. */
function ApiTokenDetail(props: { detail: AuditApiTokenDetail }): JSX.Element {
	const d = (): AuditApiTokenDetail => props.detail
	return (
		<span>
			{d().token_name}{' '}
			<span class="text-muted">
				{t('audit.apiTokenScope', {
					prefix: d().prefix,
					tenant: d().tenant_name ?? t('common.allTenants'),
				})}
				<Show when={d().expires_at}>
					{(at: () => number): JSX.Element => (
						<>, {t('apiToken.expiresOn', { date: formatDay(at()) })}</>
					)}
				</Show>
			</span>
		</span>
	)
}

/** Event-specific context: the account hit, the passkey used, the role or API token changed, the device written or the ticket opened. */
function AuditDetailCell(props: { detail: AuditDetail }): JSX.Element {
	const detail = props.detail
	if ('target_username' in detail) {
		return <UserDetail detail={detail} />
	}
	if ('ticket_id' in detail) {
		return <TicketDetail detail={detail} />
	}
	if ('token_name' in detail) {
		return <ApiTokenDetail detail={detail} />
	}
	if ('passkey_name' in detail) {
		return (
			<span>
				{detail.passkey_name === null
					? t('audit.unknownPasskey')
					: t('audit.passkey', { name: detail.passkey_name })}
			</span>
		)
	}
	return 'role_name' in detail ? <RoleDetail detail={detail} /> : <DeviceDetail detail={detail} />
}

/**
 * /audit-log — admin-only, read-only list of login attempts, password
 * changes, role assignments and role edits, and devices written to and
 * tickets opened or commented on in external systems, with their source address. Sortable by every column, newest first
 * by default; searchable by username or IP and filterable by event.
 */
export function AuditLogPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [search, setSearch] = createSignal('')
	const [event, setEvent] = useQueryFilterList('event')
	const filters = useListFilters<AuditLogEntryJson>({
		search,
		setSearch,
		filters: () => [
			{
				key: 'event',
				label: t('audit.event'),
				options: auditEventOptions(),
				value: event,
				onChange: setEvent,
			},
		],
	})

	const { sort, order, handleSort, clearSort } = useSort<AuditLogSort>(
		'audit-log',
		'created_at',
		'desc',
	)

	const entries = usePagedList({
		query: () => ({
			search: search(),
			event: selectedValues(AUDIT_EVENTS, event()),
			sort: sort(),
			order: order(),
		}),
		fetch: fetch_audit_log,
		setError,
	})

	const columns: DataTableColumn<AuditLogEntryJson>[] = [
		{
			key: 'created_at',
			label: t('audit.time'),
			class: 'cell-nowrap',
			sortable: true,
			getValue: (e: AuditLogEntryJson): JSX.Element => (
				<span title={formatTime(e.created_at)}>{formatRelative(e.created_at)}</span>
			),
		},
		{
			key: 'event',
			label: t('audit.event'),
			sortable: true,
			getValue: (e: AuditLogEntryJson): JSX.Element => (
				<span class={`badge ${AUDIT_EVENT_BADGE[e.event]}`}>
					{auditEventLabel(e.event)}
				</span>
			),
		},
		{
			key: 'username',
			label: t('auth.username'),
			sortable: true,
			getValue: (e: AuditLogEntryJson): string => e.username,
		},
		{
			key: 'detail',
			label: t('common.details'),
			getValue: (e: AuditLogEntryJson): JSX.Element => (
				<Show when={e.detail}>
					{(d: () => AuditDetail): JSX.Element => <AuditDetailCell detail={d()} />}
				</Show>
			),
		},
		{
			key: 'ip',
			label: t('audit.sourceIp'),
			sortable: true,
			// A forwarded address is only a client-supplied hint, so the socket
			// peer stays visible next to it.
			getValue: (e: AuditLogEntryJson): JSX.Element => (
				<Show when={e.forwarded_for} fallback={<span>{e.ip}</span>}>
					{(fwd: () => string): JSX.Element => (
						<span>
							{fwd()}{' '}
							<span class="text-muted">({t('audit.viaPeer', { ip: e.ip })})</span>
						</span>
					)}
				</Show>
			),
		},
		{
			key: 'user_agent',
			label: t('audit.userAgent'),
			sortable: true,
			getValue: (e: AuditLogEntryJson): JSX.Element => (
				<span class="text-muted" title={e.user_agent ?? ''}>
					{e.user_agent ? shortUserAgent(e.user_agent) : ''}
				</span>
			),
		},
	]

	const emptyText = (): string =>
		emptyListText({
			noun: tp('noun.auditEntry', 2),
			search: search(),
			filtered: event().length > 0,
			empty: t('audit.empty'),
		})

	return (
		<div>
			<div class="page-header">
				<h2>{tp('entity.auditLog', 1)}</h2>
			</div>

			<FilterTable
				rows={entries.rows}
				filters={filters.filters()}
				filterValues={filters.filterValues}
				onFilterValuesChange={filters.onFilterValuesChange}
				savedFiltersKey="audit-log"
				manualFiltering
				quickSearchLabel={t('list.searchLabel', { noun: tp('noun.auditEntry', 2) })}
				getRowId={(e: AuditLogEntryJson): number => e.id}
				columns={columns}
				sortKey={sort}
				sortDirection={order}
				onSort={handleSort}
				onSortClear={clearSort}
				pagination={entries.pagination}
				onPaginationChange={entries.onPaginationChange}
				loading={() => entries.page.loading}
				loadingContent={
					<ListLoading rows={entries.rows()} noun={tp('noun.auditEntry', 2)} />
				}
				emptyContent={<Empty message={emptyText()} />}
			/>

			<InlineError message={error()} />
		</div>
	)
}
