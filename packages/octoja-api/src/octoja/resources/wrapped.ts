import type { Client } from '../../generated/client/types.gen'
import { getWrappedAvailability, getWrappedByYear } from '../../generated/sdk.gen'
import type {
	GetWrappedAvailabilityResponse2,
	GetWrappedByYearData,
	GetWrappedByYearResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type WrappedQuery = GetWrappedByYearData['query']

/**
 * Wrapped: yearly usage summary.
 */
export function createWrappedResource(client: Client) {
	return {
		/**
		 * Read which years have a wrapped summary available.
		 */
		async availability(): Promise<OctojaResult<GetWrappedAvailabilityResponse2>> {
			return toResult(getWrappedAvailability({ client }), 'octoja.wrapped.availability')
		},
		/**
		 * Read the wrapped summary for `year`.
		 */
		async byYear(
			year: number | string,
			query?: WrappedQuery,
		): Promise<OctojaResult<GetWrappedByYearResponse>> {
			return toResult(
				getWrappedByYear({ path: { year }, query, client }),
				'octoja.wrapped.byYear',
			)
		},
	}
}

export type WrappedResource = ReturnType<typeof createWrappedResource>
