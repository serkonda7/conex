import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsHalopsa,
	getIntegrationsHalopsa,
	getIntegrationsHalopsaAssetTypes,
	getIntegrationsHalopsaClients,
	getIntegrationsHalopsaDeliveries,
	getIntegrationsHalopsaMatchedLocations,
	getIntegrationsHalopsaPriorities,
	getIntegrationsHalopsaSites,
	getIntegrationsHalopsaStatuses,
	getIntegrationsHalopsaTicketTypes,
	postIntegrationsHalopsa,
	postIntegrationsHalopsaCheckConnection,
	postIntegrationsHalopsaImportCustomers,
	putIntegrationsHalopsaMatches,
	putIntegrationsHalopsaSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsHalopsaAssetTypesResponse,
	GetIntegrationsHalopsaClientsResponse,
	GetIntegrationsHalopsaDeliveriesData,
	GetIntegrationsHalopsaDeliveriesResponse,
	GetIntegrationsHalopsaMatchedLocationsResponse,
	GetIntegrationsHalopsaPrioritiesResponse,
	GetIntegrationsHalopsaResponse,
	GetIntegrationsHalopsaSitesData,
	GetIntegrationsHalopsaSitesResponse,
	GetIntegrationsHalopsaStatusesResponse,
	GetIntegrationsHalopsaTicketTypesResponse,
	PostIntegrationsHalopsaCheckConnectionData,
	PostIntegrationsHalopsaCheckConnectionResponse,
	PostIntegrationsHalopsaData,
	PostIntegrationsHalopsaImportCustomersData,
	PostIntegrationsHalopsaImportCustomersResponse,
	PutIntegrationsHalopsaMatchesData,
	PutIntegrationsHalopsaSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type HalopsaCheckConnectionBody = PostIntegrationsHalopsaCheckConnectionData['body']
export type HalopsaConnectBody = PostIntegrationsHalopsaData['body']
export type HalopsaSitesQuery = GetIntegrationsHalopsaSitesData['query']
export type HalopsaImportCustomersBody = PostIntegrationsHalopsaImportCustomersData['body']
export type HalopsaDeliveriesQuery = GetIntegrationsHalopsaDeliveriesData['query']
export type HalopsaUpdateMatchesBody = PutIntegrationsHalopsaMatchesData['body']
export type HalopsaUpdateSettingsBody = PutIntegrationsHalopsaSettingsData['body']

/**
 * HaloPSA integration: connection, settings, reference data, customer import and delivery
 * history.
 */
export function createHalopsaIntegrationResource(client: Client) {
	return {
		/**
		 * Check the HaloPSA connection using the supplied credentials.
		 */
		async testConnection(
			body: HalopsaCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsHalopsaCheckConnectionResponse>> {
			return toResult(
				postIntegrationsHalopsaCheckConnection({ body, client }),
				'octoja.integrations.halopsa.testConnection',
			)
		},
		/**
		 * Connect the HaloPSA integration with the supplied credentials.
		 */
		async connect(body: HalopsaConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsHalopsa({ body, client }),
				'octoja.integrations.halopsa.connect',
			)
		},
		/**
		 * Remove the HaloPSA integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsHalopsa({ client }),
				'octoja.integrations.halopsa.remove',
			)
		},
		/**
		 * Read the current HaloPSA integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsHalopsaResponse>> {
			return toResult(
				getIntegrationsHalopsa({ client }),
				'octoja.integrations.halopsa.settings',
			)
		},
		/**
		 * List HaloPSA asset types.
		 */
		async assetTypes(): Promise<OctojaResult<GetIntegrationsHalopsaAssetTypesResponse>> {
			return toResult(
				getIntegrationsHalopsaAssetTypes({ client }),
				'octoja.integrations.halopsa.assetTypes',
			)
		},
		/**
		 * List HaloPSA clients.
		 */
		async clients(): Promise<OctojaResult<GetIntegrationsHalopsaClientsResponse>> {
			return toResult(
				getIntegrationsHalopsaClients({ client }),
				'octoja.integrations.halopsa.clients',
			)
		},
		/**
		 * List priority values from the HaloPSA account.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsHalopsaPrioritiesResponse>> {
			return toResult(
				getIntegrationsHalopsaPriorities({ client }),
				'octoja.integrations.halopsa.priorities',
			)
		},
		/**
		 * List HaloPSA sites, optionally filtered by `clientId`.
		 */
		async sites(
			query?: HalopsaSitesQuery,
		): Promise<OctojaResult<GetIntegrationsHalopsaSitesResponse>> {
			return toResult(
				getIntegrationsHalopsaSites({ query, client }),
				'octoja.integrations.halopsa.sites',
			)
		},
		/**
		 * List HaloPSA ticket statuses.
		 */
		async statuses(): Promise<OctojaResult<GetIntegrationsHalopsaStatusesResponse>> {
			return toResult(
				getIntegrationsHalopsaStatuses({ client }),
				'octoja.integrations.halopsa.statuses',
			)
		},
		/**
		 * List ticket types from the HaloPSA account.
		 */
		async ticketTypes(): Promise<OctojaResult<GetIntegrationsHalopsaTicketTypesResponse>> {
			return toResult(
				getIntegrationsHalopsaTicketTypes({ client }),
				'octoja.integrations.halopsa.ticketTypes',
			)
		},
		/**
		 * Import customers from the connected HaloPSA account.
		 */
		async importCustomers(
			body: HalopsaImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsHalopsaImportCustomersResponse>> {
			return toResult(
				postIntegrationsHalopsaImportCustomers({ body, client }),
				'octoja.integrations.halopsa.importCustomers',
			)
		},
		/**
		 * List outbound delivery history for the HaloPSA integration.
		 */
		async deliveries(
			query?: HalopsaDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsHalopsaDeliveriesResponse>> {
			return toResult(
				getIntegrationsHalopsaDeliveries({ query, client }),
				'octoja.integrations.halopsa.deliveries',
			)
		},
		/**
		 * Update the customer matches for the HaloPSA integration.
		 */
		async updateMatches(body: HalopsaUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsHalopsaMatches({ body, client }),
				'octoja.integrations.halopsa.updateMatches',
			)
		},
		/**
		 * Update the HaloPSA integration settings.
		 */
		async updateSettings(body: HalopsaUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsHalopsaSettings({ body, client }),
				'octoja.integrations.halopsa.updateSettings',
			)
		},
		/**
		 * List HaloPSA locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsHalopsaMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsHalopsaMatchedLocations({ client }),
				'octoja.integrations.halopsa.matchedLocations',
			)
		},
	}
}

export type HalopsaIntegrationResource = ReturnType<typeof createHalopsaIntegrationResource>
