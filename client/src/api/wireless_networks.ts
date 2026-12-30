/**
 * Wireless network (SSID) API wrappers over the hono RPC client. Errors
 * surface as `Result.err` with the server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { WirelessNetworkListRow, WirelessNetworkRow } from 'server/src/db/wireless_networks'
import type {
	Page,
	WirelessMemberJson,
	WirelessNetworkCreate,
	WirelessNetworkListQuery,
	WirelessNetworkUpdate,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { WirelessMemberJson, WirelessNetworkListRow, WirelessNetworkRow }

export type WirelessNetworkSort = WirelessNetworkListQuery['sort']

export async function fetch_wireless_networks(
	filters?: Partial<WirelessNetworkListQuery>,
): Promise<Result<Page<WirelessNetworkListRow>, Error>> {
	return getPage<WirelessNetworkListRow>(
		filters,
		(paged) =>
			client['wireless-networks'].$get({
				query: to_query({
					...paged,
					site: filters?.site,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.wirelessNetwork'),
	)
}

export async function fetch_wireless_network(
	id: number,
): Promise<Result<WirelessNetworkRow, Error>> {
	const res = await client['wireless-networks'][':id'].$get(by_id(id))
	return to_result<WirelessNetworkRow>(res, failed.load('noun.wirelessNetwork'))
}

export async function fetch_wireless_members(
	id: number,
): Promise<Result<WirelessMemberJson[], Error>> {
	const res = await client['wireless-networks'][':id'].members.$get(by_id(id))
	return to_result<WirelessMemberJson[]>(res, failed.list('noun.interface'))
}

export async function create_wireless_network(
	input: WirelessNetworkCreate,
): Promise<Result<WirelessNetworkRow, Error>> {
	const res = await client['wireless-networks'].$post({ json: input })
	return to_result<WirelessNetworkRow>(res, failed.create('noun.wirelessNetwork'))
}

export async function update_wireless_network(
	id: number,
	patch: WirelessNetworkUpdate,
): Promise<Result<WirelessNetworkRow, Error>> {
	const res = await client['wireless-networks'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<WirelessNetworkRow>(res, failed.update('noun.wirelessNetwork'))
}

export async function delete_wireless_network(id: number): Promise<Result<unknown, Error>> {
	const res = await client['wireless-networks'][':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.wirelessNetwork'))
}
