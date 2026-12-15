import { type JSX, Show } from 'solid-js'
import {
	type ApiTokenJson,
	type ApiTokenSort,
	delete_api_token,
	fetch_api_tokens,
} from '../../api/api_tokens'
import { fetch_tenants } from '../../api/tenancy'
import { EntityListPage, useEntityList } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { useNameOf } from '../../lib/lookup'
import { createRows } from '../../lib/resource'
import { formatDay, formatRelative, formatTime } from '../../lib/time'
import { userTabs } from '../users/list'

/**
 * /api-tokens — tokens of external systems for the external API
 * (`users.manage`), a tab of users and roles. Tokens are not edited: a
 * lost, leaked or expired one is deleted and replaced.
 */
export function ApiTokensPage(): JSX.Element {
	const list = useEntityList({
		noun: 'noun.apiToken',
		sort: 'name' as ApiTokenSort,
		manage: 'users.manage',
		fetch: fetch_api_tokens,
		remove: delete_api_token,
	})
	const [tenants] = createRows(fetch_tenants, list.setError)
	const tenantName = useNameOf(tenants)

	return (
		<EntityListPage
			list={list}
			title={tp('entity.apiToken', 2)}
			addHref="/api-tokens/add"
			tabs={userTabs('apiTokens')}
			columns={[
				{
					key: 'name',
					label: t('common.name'),
					sortable: true,
					getValue: (token: ApiTokenJson): string => token.name,
				},
				{
					key: 'prefix',
					label: t('apiToken.prefix'),
					getValue: (token: ApiTokenJson): JSX.Element => <code>{token.prefix}…</code>,
				},
				{
					key: 'tenant',
					label: t('user.tenantScope'),
					getValue: (token: ApiTokenJson): string =>
						token.tenant_id === null
							? t('common.allTenants')
							: tenantName(token.tenant_id),
				},
				{
					key: 'created_at',
					label: t('apiToken.created'),
					sortable: true,
					getValue: (token: ApiTokenJson): JSX.Element => (
						<span title={formatTime(token.created_at)}>
							{t('apiToken.createdValue', {
								time: formatRelative(token.created_at),
								user: token.created_by,
							})}
						</span>
					),
				},
				{
					key: 'expires_at',
					label: t('apiToken.expires'),
					sortable: true,
					getValue: (token: ApiTokenJson): JSX.Element => (
						<span title={formatTime(token.expires_at)}>
							{formatDay(token.expires_at)}
							<Show when={token.expires_at <= Date.now() / 1000}>
								{' '}
								<span class="badge badge-decommissioned">
									{t('apiToken.expired')}
								</span>
							</Show>
						</span>
					),
				},
				{
					key: 'last_used_at',
					label: t('apiToken.lastUsed'),
					sortable: true,
					getValue: (token: ApiTokenJson): JSX.Element =>
						token.last_used_at === null ? (
							<span class="text-muted">{t('apiToken.neverUsed')}</span>
						) : (
							<span title={formatTime(token.last_used_at)}>
								{formatRelative(token.last_used_at)}
							</span>
						),
				},
			]}
			columnsKey="api-tokens"
			rowName={(token: ApiTokenJson): string => token.name}
			emptyText={t('apiToken.empty')}
		/>
	)
}
