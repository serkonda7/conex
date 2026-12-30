/**
 * Cluster API wrappers over the hono RPC client. Errors surface as
 * `Result.err` with the server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { ClusterListRow, ClusterRow } from 'server/src/db/clusters'
import type { ClusterCreate, ClusterListQuery, ClusterUpdate, Page } from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { ClusterListRow, ClusterRow }

export type ClusterSort = ClusterListQuery['sort']

export async function fetch_clusters(
	filters?: Partial<ClusterListQuery>,
): Promise<Result<Page<ClusterListRow>, Error>> {
	return getPage<ClusterListRow>(
		filters,
		(paged) =>
			client.clusters.$get({
				query: to_query({
					...paged,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.cluster'),
	)
}

export async function fetch_cluster(id: number): Promise<Result<ClusterRow, Error>> {
	const res = await client.clusters[':id'].$get(by_id(id))
	return to_result<ClusterRow>(res, failed.load('noun.cluster'))
}

export async function create_cluster(input: ClusterCreate): Promise<Result<ClusterRow, Error>> {
	const res = await client.clusters.$post({ json: input })
	return to_result<ClusterRow>(res, failed.create('noun.cluster'))
}

export async function update_cluster(
	id: number,
	patch: ClusterUpdate,
): Promise<Result<ClusterRow, Error>> {
	const res = await client.clusters[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<ClusterRow>(res, failed.update('noun.cluster'))
}

export async function delete_cluster(id: number): Promise<Result<unknown, Error>> {
	const res = await client.clusters[':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.cluster'))
}
