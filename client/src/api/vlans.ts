/**
 * VLAN API wrappers over the hono RPC client. Errors surface as `Result.err`
 * with the server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { VlanListRow, VlanRow } from 'server/src/db/vlans'
import type { Page, VlanCreate, VlanListQuery, VlanUpdate } from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { VlanListRow, VlanRow }

export type VlanSort = VlanListQuery['sort']

export async function fetch_vlans(
	filters?: Partial<VlanListQuery>,
): Promise<Result<Page<VlanListRow>, Error>> {
	return getPage<VlanListRow>(
		filters,
		(paged) =>
			client.vlans.$get({
				query: to_query({
					...paged,
					site: filters?.site,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'vid',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.vlan'),
	)
}

export async function fetch_vlan(id: number): Promise<Result<VlanRow, Error>> {
	const res = await client.vlans[':id'].$get(by_id(id))
	return to_result<VlanRow>(res, failed.load('noun.vlan'))
}

export async function create_vlan(input: VlanCreate): Promise<Result<VlanRow, Error>> {
	const res = await client.vlans.$post({ json: input })
	return to_result<VlanRow>(res, failed.create('noun.vlan'))
}

export async function update_vlan(id: number, patch: VlanUpdate): Promise<Result<VlanRow, Error>> {
	const res = await client.vlans[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<VlanRow>(res, failed.update('noun.vlan'))
}

export async function delete_vlan(id: number): Promise<Result<unknown, Error>> {
	const res = await client.vlans[':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.vlan'))
}
