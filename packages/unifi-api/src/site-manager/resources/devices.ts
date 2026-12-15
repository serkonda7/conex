import type { Client } from '../../generated/client/types.gen'
import { listDevices } from '../../generated/sdk.gen'
import type { ListDevicesResponse } from '../../generated/types.gen'
import { collect, type Page, paginate } from '../../shared/pagination'
import { toResult, type UnifiResult } from '../../shared/result'

/** Devices grouped per host in a `GET /v1/devices` response. */
export type HostDevices = NonNullable<NonNullable<ListDevicesResponse['data']>[number]>

/** A single UniFi device managed by a host. */
export type Device = NonNullable<NonNullable<HostDevices['devices']>[number]>

/** Options accepted by {@link DevicesResource.list}. */
export interface ListDevicesOptions {
	/** Restrict the result to these host IDs. */
	hostIds?: string[]
	/** Last processed device timestamp; `Date` values are sent as ISO strings. */
	time?: string | Date
	/** Number of items to return per page. */
	pageSize?: number
	/** Token of the page to fetch. */
	nextToken?: string
}

/**
 * Devices managed by the hosts visible to the API key, grouped per host.
 */
export function createDevicesResource(client: Client) {
	async function list(options: ListDevicesOptions = {}): Promise<UnifiResult<Page<HostDevices>>> {
		const result = await toResult(
			listDevices({
				query: {
					...(options.hostIds !== undefined ? { 'hostIds[]': options.hostIds } : {}),
					...(options.time !== undefined
						? {
								time:
									options.time instanceof Date
										? options.time.toISOString()
										: options.time,
							}
						: {}),
					...(options.pageSize !== undefined
						? { pageSize: String(options.pageSize) }
						: {}),
					...(options.nextToken !== undefined ? { nextToken: options.nextToken } : {}),
				},
				client,
			}),
			'devices.list',
		)
		return result.map((body) => ({
			data: (body.data ?? []).filter((host): host is HostDevices => host !== null),
			nextToken: body.nextToken || undefined,
		}))
	}

	function iterate(
		options: Omit<ListDevicesOptions, 'nextToken'> = {},
	): AsyncGenerator<UnifiResult<HostDevices>> {
		return paginate(async (nextToken) => list({ ...options, nextToken }))
	}

	return {
		/**
		 * Fetch one page of per-host device groups. Pass `nextToken` to continue.
		 */
		list,
		/**
		 * Lazily yield per-host device groups across all pages.
		 */
		iterate,
		/**
		 * Fetch every per-host device group by following all pagination tokens.
		 */
		async listAll(
			options: Omit<ListDevicesOptions, 'nextToken'> = {},
		): Promise<UnifiResult<HostDevices[]>> {
			return collect(iterate(options))
		},
	}
}

export type DevicesResource = ReturnType<typeof createDevicesResource>
