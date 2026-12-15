import type { Client } from '../../generated/client/types.gen'
import { getHostById, listHosts } from '../../generated/sdk.gen'
import type { GetHostByIdResponse, ListHostsResponse } from '../../generated/types.gen'
import { collect, type Page, paginate } from '../../shared/pagination'
import { toEnvelopeResult, toResult, type UnifiResult } from '../../shared/result'

/** A host (console or network server) as returned by the Site Manager. */
export type Host = NonNullable<NonNullable<ListHostsResponse['data']>[number]>

/** Detailed information about a single host. */
export type HostDetails = NonNullable<GetHostByIdResponse['data']>

/** Options accepted by {@link HostsResource.list}. */
export interface ListHostsOptions {
	/** Number of items to return per page. */
	pageSize?: number
	/** Token of the page to fetch. */
	nextToken?: string
}

/**
 * Hosts registered with the UI account: consoles and network servers that
 * the API key can see.
 */
export function createHostsResource(client: Client) {
	async function list(options: ListHostsOptions = {}): Promise<UnifiResult<Page<Host>>> {
		const result = await toResult(
			listHosts({
				query: {
					...(options.pageSize !== undefined
						? { pageSize: String(options.pageSize) }
						: {}),
					...(options.nextToken !== undefined ? { nextToken: options.nextToken } : {}),
				},
				client,
			}),
			'hosts.list',
		)
		return result.map((body) => ({
			data: (body.data ?? []).filter((host): host is Host => host !== null),
			nextToken: body.nextToken || undefined,
		}))
	}

	function iterate(options: { pageSize?: number } = {}): AsyncGenerator<UnifiResult<Host>> {
		return paginate(async (nextToken) => list({ ...options, nextToken }))
	}

	return {
		/**
		 * Fetch one page of hosts. Pass `nextToken` to continue a previous page.
		 */
		list,
		/**
		 * Lazily yield hosts across all pages, fetching pages on demand.
		 */
		iterate,
		/**
		 * Fetch every host by following all pagination tokens.
		 */
		async listAll(options: { pageSize?: number } = {}): Promise<UnifiResult<Host[]>> {
			return collect(iterate(options))
		},
		/**
		 * Fetch detailed information for the host identified by `id`.
		 */
		async get(id: string): Promise<UnifiResult<HostDetails>> {
			return toEnvelopeResult(getHostById({ path: { id }, client }), 'hosts.get')
		},
	}
}

export type HostsResource = ReturnType<typeof createHostsResource>
