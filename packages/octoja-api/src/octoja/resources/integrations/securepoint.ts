import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsSecurepoint,
	getIntegrationsSecurepoint,
	getIntegrationsSecurepointTenants,
	getIntegrationsSecurepointUtmSites,
	getIntegrationsSecurepointVerify,
	postIntegrationsSecurepoint,
	postIntegrationsSecurepointCheckConnection,
	postIntegrationsSecurepointSyncDevices,
	putIntegrationsSecurepointMatches,
	putIntegrationsSecurepointUtmSites,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsSecurepointResponse,
	GetIntegrationsSecurepointTenantsResponse,
	GetIntegrationsSecurepointUtmSitesResponse,
	GetIntegrationsSecurepointVerifyResponse,
	PostIntegrationsSecurepointCheckConnectionData,
	PostIntegrationsSecurepointCheckConnectionResponse,
	PostIntegrationsSecurepointData,
	PutIntegrationsSecurepointMatchesData,
	PutIntegrationsSecurepointUtmSitesData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type SecurepointCheckConnectionBody = PostIntegrationsSecurepointCheckConnectionData['body']
export type SecurepointConnectBody = PostIntegrationsSecurepointData['body']
export type SecurepointUpdateUtmSitesBody = PutIntegrationsSecurepointUtmSitesData['body']
export type SecurepointUpdateMatchesBody = PutIntegrationsSecurepointMatchesData['body']

/**
 * Securepoint integration: connection setup, tenant/UTM site lookups, device sync and customer
 * matching.
 */
export function createSecurepointIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to Securepoint using the supplied credentials.
		 */
		async testConnection(
			body: SecurepointCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsSecurepointCheckConnectionResponse>> {
			return toResult(
				postIntegrationsSecurepointCheckConnection({ body, client }),
				'octoja.integrations.securepoint.testConnection',
			)
		},
		/**
		 * Connect the Securepoint integration with the supplied credentials.
		 */
		async connect(body: SecurepointConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsSecurepoint({ body, client }),
				'octoja.integrations.securepoint.connect',
			)
		},
		/**
		 * Disconnect and remove the Securepoint integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsSecurepoint({ client }),
				'octoja.integrations.securepoint.remove',
			)
		},
		/**
		 * Read the current Securepoint integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsSecurepointResponse>> {
			return toResult(
				getIntegrationsSecurepoint({ client }),
				'octoja.integrations.securepoint.settings',
			)
		},
		/**
		 * List Securepoint tenants available for selection.
		 */
		async tenants(): Promise<OctojaResult<GetIntegrationsSecurepointTenantsResponse>> {
			return toResult(
				getIntegrationsSecurepointTenants({ client }),
				'octoja.integrations.securepoint.tenants',
			)
		},
		/**
		 * List Securepoint UTM sites available for selection.
		 */
		async utmSites(): Promise<OctojaResult<GetIntegrationsSecurepointUtmSitesResponse>> {
			return toResult(
				getIntegrationsSecurepointUtmSites({ client }),
				'octoja.integrations.securepoint.utmSites',
			)
		},
		/**
		 * Update the selected Securepoint UTM sites.
		 */
		async updateUtmSites(body: SecurepointUpdateUtmSitesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsSecurepointUtmSites({ body, client }),
				'octoja.integrations.securepoint.updateUtmSites',
			)
		},
		/**
		 * Synchronize devices from Securepoint.
		 */
		async sync(): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsSecurepointSyncDevices({ client }),
				'octoja.integrations.securepoint.sync',
			)
		},
		/**
		 * Update the customer-to-tenant matches for Securepoint.
		 */
		async updateMatches(body: SecurepointUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsSecurepointMatches({ body, client }),
				'octoja.integrations.securepoint.updateMatches',
			)
		},
		/**
		 * Verify the current Securepoint integration connection.
		 */
		async verify(): Promise<OctojaResult<GetIntegrationsSecurepointVerifyResponse>> {
			return toResult(
				getIntegrationsSecurepointVerify({ client }),
				'octoja.integrations.securepoint.verify',
			)
		},
	}
}

export type SecurepointIntegrationResource = ReturnType<typeof createSecurepointIntegrationResource>
