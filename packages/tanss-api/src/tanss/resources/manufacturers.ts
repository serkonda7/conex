import type { Client } from '../../generated/client/types.gen'
import { getApiV1Manufacturers } from '../../generated/sdk.gen'
import type { GetApiV1ManufacturersResponse } from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

/**
 * Manufacturers (`/api/v1/manufacturers`): master data referenced by
 * devices and components.
 */
export function createManufacturersResource(client: Client) {
	return {
		/**
		 * List all manufacturers.
		 */
		async list(): Promise<TanssResult<GetApiV1ManufacturersResponse>> {
			return toResult(getApiV1Manufacturers({ client }), 'tanss.manufacturers.list')
		},
	}
}

export type ManufacturersResource = ReturnType<typeof createManufacturersResource>
