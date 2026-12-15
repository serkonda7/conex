import type { Client } from '../../generated/client/types.gen'
import { listSites } from '../../generated/sdk.gen'
import type { ListSitesResponse } from '../../generated/types.gen'
import { collect, type Page, paginate } from '../../shared/pagination'
import { toResult, type UnifiResult } from '../../shared/result'

/** A UniFi site managed by a host. */
export type Site = NonNullable<NonNullable<ListSitesResponse['data']>[number]>

/** Options accepted by {@link SitesResource.list}. */
export interface ListSitesOptions {
	/** Number of items to return per page. */
	pageSize?: number
	/** Token of the page to fetch. */
	nextToken?: string
}

/**
 * Sites managed by the hosts visible to the API key.
 */
export function createSitesResource(client: Client) {
	async function list(options: ListSitesOptions = {}): Promise<UnifiResult<Page<Site>>> {
		const result = await toResult(
			listSites({
				query: {
					...(options.pageSize !== undefined
						? { pageSize: String(options.pageSize) }
						: {}),
					...(options.nextToken !== undefined ? { nextToken: options.nextToken } : {}),
				},
				client,
			}),
			'sites.list',
		)
		return result.map((body) => ({
			data: (body.data ?? []).filter((site): site is Site => site !== null),
			nextToken: body.nextToken || undefined,
		}))
	}

	function iterate(options: { pageSize?: number } = {}): AsyncGenerator<UnifiResult<Site>> {
		return paginate(async (nextToken) => list({ ...options, nextToken }))
	}

	return {
		/**
		 * Fetch one page of sites. Pass `nextToken` to continue a previous page.
		 */
		list,
		/**
		 * Lazily yield sites across all pages, fetching pages on demand.
		 */
		iterate,
		/**
		 * Fetch every site by following all pagination tokens.
		 */
		async listAll(options: { pageSize?: number } = {}): Promise<UnifiResult<Site[]>> {
			return collect(iterate(options))
		},
	}
}

export type SitesResource = ReturnType<typeof createSitesResource>
