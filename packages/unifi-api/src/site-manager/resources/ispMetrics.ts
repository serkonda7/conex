import type { Client } from '../../generated/client/types.gen'
import { getIspMetrics, queryIspMetrics } from '../../generated/sdk.gen'
import type { GetIspMetricsResponse, QueryIspMetricsResponse } from '../../generated/types.gen'
import { toEnvelopeResult, type UnifiResult } from '../../shared/result'

/** Interval granularity accepted by the ISP metrics endpoints. */
export type IspMetricsInterval = '5m' | '1h'

/** Relative time range accepted by `get`. */
export type IspMetricsDuration = '24h' | '7d' | '30d'

/**
 * Either a relative `duration` or an absolute timestamp range; the API does
 * not allow combining the two.
 */
export type GetIspMetricsOptions =
	| { duration: IspMetricsDuration }
	| { beginTimestamp?: string | Date; endTimestamp?: string | Date }

/** One site to include in an ISP metrics query. */
export interface QueryIspMetricsSite {
	/** Host managing the site. */
	hostId: string
	/** Site identifier. */
	siteId: string
	/** Start of the range; `Date` values are sent as ISO strings. */
	beginTimestamp?: string | Date
	/** End of the range; `Date` values are sent as ISO strings. */
	endTimestamp?: string | Date
}

/** Per-site ISP metrics returned by {@link IspMetricsResource.get}. */
export type IspMetrics = NonNullable<GetIspMetricsResponse['data']>

/** Result returned by {@link IspMetricsResource.query}. */
export type IspMetricsQueryResult = NonNullable<QueryIspMetricsResponse['data']>

function toTimestamp(value: string | Date): string {
	return value instanceof Date ? value.toISOString() : value
}

function toGetQuery(options: GetIspMetricsOptions): {
	duration?: string
	beginTimestamp?: string
	endTimestamp?: string
} {
	if ('duration' in options) {
		return { duration: options.duration }
	}
	return {
		...(options.beginTimestamp !== undefined
			? { beginTimestamp: toTimestamp(options.beginTimestamp) }
			: {}),
		...(options.endTimestamp !== undefined
			? { endTimestamp: toTimestamp(options.endTimestamp) }
			: {}),
	}
}

/**
 * ISP (WAN) metrics for the sites visible to the API key, either for all
 * sites in a relative window or for an explicit set of sites.
 */
export function createIspMetricsResource(client: Client) {
	return {
		/**
		 * Get metrics for every site using `5m` or `1h` intervals. Use either
		 * a relative `duration` or absolute `beginTimestamp`/`endTimestamp`.
		 */
		async get(
			type: IspMetricsInterval,
			options?: GetIspMetricsOptions,
		): Promise<UnifiResult<IspMetrics>> {
			return toEnvelopeResult(
				getIspMetrics({
					path: { type },
					query: options === undefined ? undefined : toGetQuery(options),
					client,
				}),
				'ispMetrics.get',
			)
		},
		/**
		 * Query metrics for specific sites, optionally overriding the time
		 * range per site. The upstream response is returned unchanged.
		 */
		async query(
			type: IspMetricsInterval,
			sites: QueryIspMetricsSite[],
		): Promise<UnifiResult<IspMetricsQueryResult>> {
			return toEnvelopeResult(
				queryIspMetrics({
					path: { type },
					body: {
						sites: sites.map(({ hostId, siteId, beginTimestamp, endTimestamp }) => ({
							hostId,
							siteId,
							...(beginTimestamp !== undefined
								? { beginTimestamp: toTimestamp(beginTimestamp) }
								: {}),
							...(endTimestamp !== undefined
								? { endTimestamp: toTimestamp(endTimestamp) }
								: {}),
						})),
					},
					client,
				}),
				'ispMetrics.query',
			)
		},
	}
}

export type IspMetricsResource = ReturnType<typeof createIspMetricsResource>
