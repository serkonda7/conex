import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsBitdefender,
	getIntegrationsBitdefender,
	getIntegrationsBitdefenderCompanies,
	getIntegrationsBitdefenderVerify,
	postIntegrationsBitdefender,
	postIntegrationsBitdefenderCheckConnection,
	putIntegrationsBitdefenderMatches,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsBitdefenderCompaniesResponse,
	GetIntegrationsBitdefenderResponse,
	GetIntegrationsBitdefenderVerifyResponse,
	PostIntegrationsBitdefenderCheckConnectionData,
	PostIntegrationsBitdefenderCheckConnectionResponse,
	PostIntegrationsBitdefenderData,
	PutIntegrationsBitdefenderMatchesData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type BitdefenderCheckConnectionBody = PostIntegrationsBitdefenderCheckConnectionData['body']
export type BitdefenderConnectBody = PostIntegrationsBitdefenderData['body']
export type BitdefenderUpdateMatchesBody = PutIntegrationsBitdefenderMatchesData['body']

/**
 * Bitdefender integration: connection, settings, companies and customer matching.
 */
export function createBitdefenderIntegrationResource(client: Client) {
	return {
		/**
		 * Check the Bitdefender connection using the supplied credentials.
		 */
		async testConnection(
			body: BitdefenderCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsBitdefenderCheckConnectionResponse>> {
			return toResult(
				postIntegrationsBitdefenderCheckConnection({ body, client }),
				'octoja.integrations.bitdefender.testConnection',
			)
		},
		/**
		 * Connect the Bitdefender integration with the supplied credentials.
		 */
		async connect(body: BitdefenderConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsBitdefender({ body, client }),
				'octoja.integrations.bitdefender.connect',
			)
		},
		/**
		 * Remove the Bitdefender integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsBitdefender({ client }),
				'octoja.integrations.bitdefender.remove',
			)
		},
		/**
		 * Read the current Bitdefender integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsBitdefenderResponse>> {
			return toResult(
				getIntegrationsBitdefender({ client }),
				'octoja.integrations.bitdefender.settings',
			)
		},
		/**
		 * List companies from the Bitdefender account.
		 */
		async companies(): Promise<OctojaResult<GetIntegrationsBitdefenderCompaniesResponse>> {
			return toResult(
				getIntegrationsBitdefenderCompanies({ client }),
				'octoja.integrations.bitdefender.companies',
			)
		},
		/**
		 * Update the customer matches for the Bitdefender integration.
		 */
		async updateMatches(body: BitdefenderUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsBitdefenderMatches({ body, client }),
				'octoja.integrations.bitdefender.updateMatches',
			)
		},
		/**
		 * Verify the stored Bitdefender connection.
		 */
		async verify(): Promise<OctojaResult<GetIntegrationsBitdefenderVerifyResponse>> {
			return toResult(
				getIntegrationsBitdefenderVerify({ client }),
				'octoja.integrations.bitdefender.verify',
			)
		},
	}
}

export type BitdefenderIntegrationResource = ReturnType<typeof createBitdefenderIntegrationResource>
