import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsNovastor,
	getIntegrationsNovastor,
	getIntegrationsNovastorOrganizations,
	getIntegrationsNovastorVerify,
	postIntegrationsNovastor,
	postIntegrationsNovastorCheckConnection,
	putIntegrationsNovastorMatches,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsNovastorOrganizationsResponse,
	GetIntegrationsNovastorResponse,
	GetIntegrationsNovastorVerifyResponse,
	PostIntegrationsNovastorCheckConnectionData,
	PostIntegrationsNovastorCheckConnectionResponse,
	PostIntegrationsNovastorData,
	PutIntegrationsNovastorMatchesData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type NovastorTestConnectionBody = PostIntegrationsNovastorCheckConnectionData['body']
export type NovastorConnectBody = PostIntegrationsNovastorData['body']
export type NovastorUpdateMatchesBody = PutIntegrationsNovastorMatchesData['body']

/**
 * NovaStor integration: connection, settings, organization lookup, customer matching and
 * connection verification.
 */
export function createNovastorIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to the NovaStor API with the supplied credentials.
		 */
		async testConnection(
			body: NovastorTestConnectionBody,
		): Promise<OctojaResult<PostIntegrationsNovastorCheckConnectionResponse>> {
			return toResult(
				postIntegrationsNovastorCheckConnection({ body, client }),
				'octoja.integrations.novastor.testConnection',
			)
		},
		/**
		 * Create and enable the NovaStor integration with the supplied credentials.
		 */
		async connect(body: NovastorConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsNovastor({ body, client }),
				'octoja.integrations.novastor.connect',
			)
		},
		/**
		 * Remove the NovaStor integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsNovastor({ client }),
				'octoja.integrations.novastor.remove',
			)
		},
		/**
		 * Get the current NovaStor integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsNovastorResponse>> {
			return toResult(
				getIntegrationsNovastor({ client }),
				'octoja.integrations.novastor.settings',
			)
		},
		/**
		 * List NovaStor organizations.
		 */
		async organizations(): Promise<OctojaResult<GetIntegrationsNovastorOrganizationsResponse>> {
			return toResult(
				getIntegrationsNovastorOrganizations({ client }),
				'octoja.integrations.novastor.organizations',
			)
		},
		/**
		 * Verify the NovaStor connection.
		 */
		async verify(): Promise<OctojaResult<GetIntegrationsNovastorVerifyResponse>> {
			return toResult(
				getIntegrationsNovastorVerify({ client }),
				'octoja.integrations.novastor.verify',
			)
		},
		/**
		 * Update the NovaStor customer matches.
		 */
		async updateMatches(body: NovastorUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsNovastorMatches({ body, client }),
				'octoja.integrations.novastor.updateMatches',
			)
		},
	}
}

export type NovastorIntegrationResource = ReturnType<typeof createNovastorIntegrationResource>
