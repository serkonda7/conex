import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsDocbee,
	getIntegrationsDocbee,
	getIntegrationsDocbeeCustomerLocations,
	getIntegrationsDocbeeCustomers,
	getIntegrationsDocbeeDeliveries,
	getIntegrationsDocbeeMatchedLocations,
	getIntegrationsDocbeeObjectCategories,
	getIntegrationsDocbeePriorities,
	getIntegrationsDocbeeTicketStatuses,
	postIntegrationsDocbee,
	postIntegrationsDocbeeCheckConnection,
	postIntegrationsDocbeeImportCustomers,
	putIntegrationsDocbeeMatches,
	putIntegrationsDocbeeSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsDocbeeCustomerLocationsData,
	GetIntegrationsDocbeeCustomerLocationsResponse,
	GetIntegrationsDocbeeCustomersResponse,
	GetIntegrationsDocbeeDeliveriesData,
	GetIntegrationsDocbeeDeliveriesResponse,
	GetIntegrationsDocbeeMatchedLocationsResponse,
	GetIntegrationsDocbeeObjectCategoriesResponse,
	GetIntegrationsDocbeePrioritiesResponse,
	GetIntegrationsDocbeeResponse,
	GetIntegrationsDocbeeTicketStatusesResponse,
	PostIntegrationsDocbeeCheckConnectionData,
	PostIntegrationsDocbeeCheckConnectionResponse,
	PostIntegrationsDocbeeData,
	PostIntegrationsDocbeeImportCustomersData,
	PostIntegrationsDocbeeImportCustomersResponse,
	PutIntegrationsDocbeeMatchesData,
	PutIntegrationsDocbeeSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type DocbeeCheckConnectionBody = PostIntegrationsDocbeeCheckConnectionData['body']
export type DocbeeConnectBody = PostIntegrationsDocbeeData['body']
export type DocbeeCustomerLocationsQuery = GetIntegrationsDocbeeCustomerLocationsData['query']
export type DocbeeImportCustomersBody = PostIntegrationsDocbeeImportCustomersData['body']
export type DocbeeDeliveriesQuery = GetIntegrationsDocbeeDeliveriesData['query']
export type DocbeeUpdateMatchesBody = PutIntegrationsDocbeeMatchesData['body']
export type DocbeeUpdateSettingsBody = PutIntegrationsDocbeeSettingsData['body']

/**
 * DocBee integration: connection, settings, reference data, customer import and delivery
 * history.
 */
export function createDocbeeIntegrationResource(client: Client) {
	return {
		/**
		 * Check the DocBee connection using the supplied credentials.
		 */
		async testConnection(
			body: DocbeeCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsDocbeeCheckConnectionResponse>> {
			return toResult(
				postIntegrationsDocbeeCheckConnection({ body, client }),
				'octoja.integrations.docbee.testConnection',
			)
		},
		/**
		 * Connect the DocBee integration with the supplied credentials.
		 */
		async connect(body: DocbeeConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsDocbee({ body, client }),
				'octoja.integrations.docbee.connect',
			)
		},
		/**
		 * Remove the DocBee integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsDocbee({ client }),
				'octoja.integrations.docbee.remove',
			)
		},
		/**
		 * Read the current DocBee integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsDocbeeResponse>> {
			return toResult(
				getIntegrationsDocbee({ client }),
				'octoja.integrations.docbee.settings',
			)
		},
		/**
		 * List DocBee customer locations, optionally filtered by `customer`.
		 */
		async customerLocations(
			query?: DocbeeCustomerLocationsQuery,
		): Promise<OctojaResult<GetIntegrationsDocbeeCustomerLocationsResponse>> {
			return toResult(
				getIntegrationsDocbeeCustomerLocations({ query, client }),
				'octoja.integrations.docbee.customerLocations',
			)
		},
		/**
		 * List customers from the DocBee account.
		 */
		async customers(): Promise<OctojaResult<GetIntegrationsDocbeeCustomersResponse>> {
			return toResult(
				getIntegrationsDocbeeCustomers({ client }),
				'octoja.integrations.docbee.customers',
			)
		},
		/**
		 * List DocBee object categories.
		 */
		async objectCategories(): Promise<
			OctojaResult<GetIntegrationsDocbeeObjectCategoriesResponse>
		> {
			return toResult(
				getIntegrationsDocbeeObjectCategories({ client }),
				'octoja.integrations.docbee.objectCategories',
			)
		},
		/**
		 * List priority values from the DocBee account.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsDocbeePrioritiesResponse>> {
			return toResult(
				getIntegrationsDocbeePriorities({ client }),
				'octoja.integrations.docbee.priorities',
			)
		},
		/**
		 * List ticket statuses from the DocBee account.
		 */
		async ticketStatuses(): Promise<OctojaResult<GetIntegrationsDocbeeTicketStatusesResponse>> {
			return toResult(
				getIntegrationsDocbeeTicketStatuses({ client }),
				'octoja.integrations.docbee.ticketStatuses',
			)
		},
		/**
		 * Import customers from the connected DocBee account.
		 */
		async importCustomers(
			body: DocbeeImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsDocbeeImportCustomersResponse>> {
			return toResult(
				postIntegrationsDocbeeImportCustomers({ body, client }),
				'octoja.integrations.docbee.importCustomers',
			)
		},
		/**
		 * List outbound delivery history for the DocBee integration.
		 */
		async deliveries(
			query?: DocbeeDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsDocbeeDeliveriesResponse>> {
			return toResult(
				getIntegrationsDocbeeDeliveries({ query, client }),
				'octoja.integrations.docbee.deliveries',
			)
		},
		/**
		 * Update the customer matches for the DocBee integration.
		 */
		async updateMatches(body: DocbeeUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsDocbeeMatches({ body, client }),
				'octoja.integrations.docbee.updateMatches',
			)
		},
		/**
		 * Update the DocBee integration settings.
		 */
		async updateSettings(body: DocbeeUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsDocbeeSettings({ body, client }),
				'octoja.integrations.docbee.updateSettings',
			)
		},
		/**
		 * List DocBee locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsDocbeeMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsDocbeeMatchedLocations({ client }),
				'octoja.integrations.docbee.matchedLocations',
			)
		},
	}
}

export type DocbeeIntegrationResource = ReturnType<typeof createDocbeeIntegrationResource>
