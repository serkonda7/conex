import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsCodemeta,
	getIntegrationsCodemeta,
	getIntegrationsCodemetaDeliveries,
	getIntegrationsCodemetaMatchedLocations,
	getIntegrationsCodemetaParties,
	getIntegrationsCodemetaTicketTypes,
	postIntegrationsCodemeta,
	postIntegrationsCodemetaCheckConnection,
	postIntegrationsCodemetaImportCustomers,
	putIntegrationsCodemetaMatches,
	putIntegrationsCodemetaSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsCodemetaDeliveriesData,
	GetIntegrationsCodemetaDeliveriesResponse,
	GetIntegrationsCodemetaMatchedLocationsResponse,
	GetIntegrationsCodemetaPartiesResponse,
	GetIntegrationsCodemetaResponse,
	GetIntegrationsCodemetaTicketTypesResponse,
	PostIntegrationsCodemetaCheckConnectionData,
	PostIntegrationsCodemetaCheckConnectionResponse,
	PostIntegrationsCodemetaData,
	PostIntegrationsCodemetaImportCustomersData,
	PostIntegrationsCodemetaImportCustomersResponse,
	PutIntegrationsCodemetaMatchesData,
	PutIntegrationsCodemetaSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type CodemetaCheckConnectionBody = PostIntegrationsCodemetaCheckConnectionData['body']
export type CodemetaConnectBody = PostIntegrationsCodemetaData['body']
export type CodemetaImportCustomersBody = PostIntegrationsCodemetaImportCustomersData['body']
export type CodemetaDeliveriesQuery = GetIntegrationsCodemetaDeliveriesData['query']
export type CodemetaUpdateMatchesBody = PutIntegrationsCodemetaMatchesData['body']
export type CodemetaUpdateSettingsBody = PutIntegrationsCodemetaSettingsData['body']

/**
 * Codemeta integration: connection, settings, parties, ticket types, customer import and
 * delivery history.
 */
export function createCodemetaIntegrationResource(client: Client) {
	return {
		/**
		 * Check the Codemeta connection using the supplied credentials.
		 */
		async testConnection(
			body: CodemetaCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsCodemetaCheckConnectionResponse>> {
			return toResult(
				postIntegrationsCodemetaCheckConnection({ body, client }),
				'octoja.integrations.codemeta.testConnection',
			)
		},
		/**
		 * Connect the Codemeta integration with the supplied credentials.
		 */
		async connect(body: CodemetaConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsCodemeta({ body, client }),
				'octoja.integrations.codemeta.connect',
			)
		},
		/**
		 * Remove the Codemeta integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsCodemeta({ client }),
				'octoja.integrations.codemeta.remove',
			)
		},
		/**
		 * Read the current Codemeta integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsCodemetaResponse>> {
			return toResult(
				getIntegrationsCodemeta({ client }),
				'octoja.integrations.codemeta.settings',
			)
		},
		/**
		 * List Codemeta parties.
		 */
		async parties(): Promise<OctojaResult<GetIntegrationsCodemetaPartiesResponse>> {
			return toResult(
				getIntegrationsCodemetaParties({ client }),
				'octoja.integrations.codemeta.parties',
			)
		},
		/**
		 * List ticket types from the Codemeta account.
		 */
		async ticketTypes(): Promise<OctojaResult<GetIntegrationsCodemetaTicketTypesResponse>> {
			return toResult(
				getIntegrationsCodemetaTicketTypes({ client }),
				'octoja.integrations.codemeta.ticketTypes',
			)
		},
		/**
		 * Import customers from the connected Codemeta account.
		 */
		async importCustomers(
			body: CodemetaImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsCodemetaImportCustomersResponse>> {
			return toResult(
				postIntegrationsCodemetaImportCustomers({ body, client }),
				'octoja.integrations.codemeta.importCustomers',
			)
		},
		/**
		 * List outbound delivery history for the Codemeta integration.
		 */
		async deliveries(
			query?: CodemetaDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsCodemetaDeliveriesResponse>> {
			return toResult(
				getIntegrationsCodemetaDeliveries({ query, client }),
				'octoja.integrations.codemeta.deliveries',
			)
		},
		/**
		 * Update the customer matches for the Codemeta integration.
		 */
		async updateMatches(body: CodemetaUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsCodemetaMatches({ body, client }),
				'octoja.integrations.codemeta.updateMatches',
			)
		},
		/**
		 * Update the Codemeta integration settings.
		 */
		async updateSettings(body: CodemetaUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsCodemetaSettings({ body, client }),
				'octoja.integrations.codemeta.updateSettings',
			)
		},
		/**
		 * List Codemeta locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsCodemetaMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsCodemetaMatchedLocations({ client }),
				'octoja.integrations.codemeta.matchedLocations',
			)
		},
	}
}

export type CodemetaIntegrationResource = ReturnType<typeof createCodemetaIntegrationResource>
