import type { Client } from '../../generated/client/types.gen'
import {
	getAccessOverviewAssetsByAssetid,
	getAccessOverviewCustomersByCustomerid,
	getAccessOverviewUsersByUserid,
	getAccessOverviewUsersByUseridDevices,
} from '../../generated/sdk.gen'
import type {
	GetAccessOverviewAssetsByAssetidResponse,
	GetAccessOverviewCustomersByCustomeridResponse,
	GetAccessOverviewUsersByUseridDevicesData,
	GetAccessOverviewUsersByUseridDevicesResponse,
	GetAccessOverviewUsersByUseridResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type UserDevicesQuery = GetAccessOverviewUsersByUseridDevicesData['query']

/**
 * Access overview: aggregated access information for assets, customers and users.
 */
export function createAccessOverviewResource(client: Client) {
	return {
		/**
		 * Access overview for the asset identified by `assetId`.
		 */
		async asset(
			assetId: string,
		): Promise<OctojaResult<GetAccessOverviewAssetsByAssetidResponse>> {
			return toResult(
				getAccessOverviewAssetsByAssetid({ path: { assetId }, client }),
				'octoja.accessOverview.asset',
			)
		},
		/**
		 * Access overview for the customer identified by `customerId`.
		 */
		async customer(
			customerId: string,
		): Promise<OctojaResult<GetAccessOverviewCustomersByCustomeridResponse>> {
			return toResult(
				getAccessOverviewCustomersByCustomerid({ path: { customerId }, client }),
				'octoja.accessOverview.customer',
			)
		},
		/**
		 * Access overview for the user identified by `userId`.
		 */
		async user(userId: string): Promise<OctojaResult<GetAccessOverviewUsersByUseridResponse>> {
			return toResult(
				getAccessOverviewUsersByUserid({ path: { userId }, client }),
				'octoja.accessOverview.user',
			)
		},
		/**
		 * Devices the user identified by `userId` has access to.
		 */
		async userDevices(
			userId: string,
			query?: UserDevicesQuery,
		): Promise<OctojaResult<GetAccessOverviewUsersByUseridDevicesResponse>> {
			return toResult(
				getAccessOverviewUsersByUseridDevices({ path: { userId }, query, client }),
				'octoja.accessOverview.userDevices',
			)
		},
	}
}

export type AccessOverviewResource = ReturnType<typeof createAccessOverviewResource>
