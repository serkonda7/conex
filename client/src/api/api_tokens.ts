/**
 * API token wrappers (`users.manage`): credentials of external systems for
 * the external API. The secret comes back once, from `create_api_token`.
 */
import type { Result } from 'better-result'
import type {
	ApiTokenCreate,
	ApiTokenCreatedJson,
	ApiTokenJson,
	ApiTokenListQuery,
	Page,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { ApiTokenCreatedJson, ApiTokenJson }

export type ApiTokenSort = ApiTokenListQuery['sort']

export async function fetch_api_tokens(
	filters?: Partial<ApiTokenListQuery>,
): Promise<Result<Page<ApiTokenJson>, Error>> {
	return getPage<ApiTokenJson>(
		filters,
		(paged) =>
			client['api-tokens'].$get({
				query: to_query({
					...paged,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.apiToken'),
	)
}

export async function create_api_token(
	input: ApiTokenCreate,
): Promise<Result<ApiTokenCreatedJson, Error>> {
	const res = await client['api-tokens'].$post({ json: input })
	return to_result<ApiTokenCreatedJson>(res, failed.create('noun.apiToken'))
}

export async function delete_api_token(id: number): Promise<Result<unknown, Error>> {
	const res = await client['api-tokens'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.apiToken'))
}
