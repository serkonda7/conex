/**
 * Subnet API wrappers (with IP ranges and reservations) over the hono RPC
 * client. Errors surface as `Result.err` with the server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { SubnetListRow, SubnetRow } from 'server/src/db/subnets'
import type {
	IpRangeInput,
	IpRangeJson,
	IpReservationInput,
	IpReservationJson,
	Page,
	SubnetAddressJson,
	SubnetCreate,
	SubnetDetailJson,
	SubnetListQuery,
	SubnetUpdate,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type {
	IpRangeJson,
	IpReservationJson,
	SubnetAddressJson,
	SubnetDetailJson,
	SubnetListRow,
	SubnetRow,
}

export type SubnetSort = SubnetListQuery['sort']

export async function fetch_subnets(
	filters?: Partial<SubnetListQuery>,
): Promise<Result<Page<SubnetListRow>, Error>> {
	return getPage<SubnetListRow>(
		filters,
		(paged) =>
			client.subnets.$get({
				query: to_query({
					...paged,
					site: filters?.site,
					vlan: filters?.vlan,
					status: filters?.status,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'cidr',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.subnet'),
	)
}

export async function fetch_subnet(id: number): Promise<Result<SubnetRow, Error>> {
	const res = await client.subnets[':id'].$get(by_id(id))
	return to_result<SubnetRow>(res, failed.load('noun.subnet'))
}

export async function fetch_subnet_detail(id: number): Promise<Result<SubnetDetailJson, Error>> {
	const res = await client.subnets[':id'].detail.$get(by_id(id))
	return to_result<SubnetDetailJson>(res, failed.load('noun.subnet'))
}

/** Next free address with prefix length, skipping the already typed `exclude`. */
export async function fetch_next_address(
	id: number,
	exclude: readonly string[] = [],
): Promise<Result<{ address: string }, Error>> {
	const res = await client.subnets[':id']['next-address'].$get({
		...by_id(id),
		query: to_query({ exclude: exclude.length > 0 ? exclude.join(',') : undefined }),
	})
	return to_result<{ address: string }>(res, failed.load('noun.subnet'))
}

export async function create_subnet(input: SubnetCreate): Promise<Result<SubnetRow, Error>> {
	const res = await client.subnets.$post({ json: input })
	return to_result<SubnetRow>(res, failed.create('noun.subnet'))
}

export async function update_subnet(
	id: number,
	patch: SubnetUpdate,
): Promise<Result<SubnetRow, Error>> {
	const res = await client.subnets[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<SubnetRow>(res, failed.update('noun.subnet'))
}

export async function delete_subnet(id: number): Promise<Result<unknown, Error>> {
	const res = await client.subnets[':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.subnet'))
}

const item_params = (id: number, itemId: number): { param: { id: string; itemId: string } } => ({
	param: { id: String(id), itemId: String(itemId) },
})

/** Creates a range, or replaces `itemId`. */
export async function save_range(
	id: number,
	input: IpRangeInput,
	itemId?: number,
): Promise<Result<unknown, Error>> {
	const routes = client.subnets[':id'].ranges
	const res =
		itemId === undefined
			? await routes.$post({ ...by_id(id), json: input })
			: await routes[':itemId'].$patch({ ...item_params(id, itemId), json: input })
	return to_result<unknown>(res, failed.update('noun.ipRange'))
}

export async function delete_range(id: number, itemId: number): Promise<Result<unknown, Error>> {
	const res = await client.subnets[':id'].ranges[':itemId'].$delete(item_params(id, itemId))
	return to_result<unknown>(res, failed.delete('noun.ipRange'))
}

/** Creates a reservation, or replaces `itemId`. */
export async function save_reservation(
	id: number,
	input: IpReservationInput,
	itemId?: number,
): Promise<Result<unknown, Error>> {
	const routes = client.subnets[':id'].reservations
	const res =
		itemId === undefined
			? await routes.$post({ ...by_id(id), json: input })
			: await routes[':itemId'].$patch({ ...item_params(id, itemId), json: input })
	return to_result<unknown>(res, failed.update('noun.ipReservation'))
}

export async function delete_reservation(
	id: number,
	itemId: number,
): Promise<Result<unknown, Error>> {
	const res = await client.subnets[':id'].reservations[':itemId'].$delete(item_params(id, itemId))
	return to_result<unknown>(res, failed.delete('noun.ipReservation'))
}
