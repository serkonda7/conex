import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsInserve,
	getIntegrationsInserve,
	getIntegrationsInserveCategories,
	getIntegrationsInserveCompanies,
	getIntegrationsInserveDeliveries,
	getIntegrationsInserveLocations,
	getIntegrationsInserveMatchedLocations,
	getIntegrationsInservePriorities,
	getIntegrationsInserveStatuses,
	postIntegrationsInserve,
	postIntegrationsInserveCheckConnection,
	postIntegrationsInserveImportCustomers,
	putIntegrationsInserveMatches,
	putIntegrationsInserveSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsInserveCategoriesResponse,
	GetIntegrationsInserveCompaniesResponse,
	GetIntegrationsInserveDeliveriesData,
	GetIntegrationsInserveDeliveriesResponse,
	GetIntegrationsInserveLocationsData,
	GetIntegrationsInserveLocationsResponse,
	GetIntegrationsInserveMatchedLocationsResponse,
	GetIntegrationsInservePrioritiesResponse,
	GetIntegrationsInserveResponse,
	GetIntegrationsInserveStatusesResponse,
	PostIntegrationsInserveCheckConnectionData,
	PostIntegrationsInserveCheckConnectionResponse,
	PostIntegrationsInserveData,
	PostIntegrationsInserveImportCustomersData,
	PostIntegrationsInserveImportCustomersResponse,
	PutIntegrationsInserveMatchesData,
	PutIntegrationsInserveSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type InserveTestConnectionBody = PostIntegrationsInserveCheckConnectionData['body']
export type InserveConnectBody = PostIntegrationsInserveData['body']
export type InserveLocationsQuery = GetIntegrationsInserveLocationsData['query']
export type InserveImportCustomersBody = PostIntegrationsInserveImportCustomersData['body']
export type InserveDeliveriesQuery = GetIntegrationsInserveDeliveriesData['query']
export type InserveUpdateMatchesBody = PutIntegrationsInserveMatchesData['body']
export type InserveUpdateSettingsBody = PutIntegrationsInserveSettingsData['body']

/**
 * Inserve integration: connection, settings, customer import, delivery history and reference
 * data lookups.
 */
export function createInserveIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to the Inserve API with the supplied credentials.
		 */
		async testConnection(
			body: InserveTestConnectionBody,
		): Promise<OctojaResult<PostIntegrationsInserveCheckConnectionResponse>> {
			return toResult(
				postIntegrationsInserveCheckConnection({ body, client }),
				'octoja.integrations.inserve.testConnection',
			)
		},
		/**
		 * Create and enable the Inserve integration with the supplied credentials.
		 */
		async connect(body: InserveConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsInserve({ body, client }),
				'octoja.integrations.inserve.connect',
			)
		},
		/**
		 * Remove the Inserve integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsInserve({ client }),
				'octoja.integrations.inserve.remove',
			)
		},
		/**
		 * Get the current Inserve integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsInserveResponse>> {
			return toResult(
				getIntegrationsInserve({ client }),
				'octoja.integrations.inserve.settings',
			)
		},
		/**
		 * List Inserve categories.
		 */
		async categories(): Promise<OctojaResult<GetIntegrationsInserveCategoriesResponse>> {
			return toResult(
				getIntegrationsInserveCategories({ client }),
				'octoja.integrations.inserve.categories',
			)
		},
		/**
		 * List Inserve companies.
		 */
		async companies(): Promise<OctojaResult<GetIntegrationsInserveCompaniesResponse>> {
			return toResult(
				getIntegrationsInserveCompanies({ client }),
				'octoja.integrations.inserve.companies',
			)
		},
		/**
		 * List Inserve locations, optionally filtered.
		 */
		async locations(
			query?: InserveLocationsQuery,
		): Promise<OctojaResult<GetIntegrationsInserveLocationsResponse>> {
			return toResult(
				getIntegrationsInserveLocations({ query, client }),
				'octoja.integrations.inserve.locations',
			)
		},
		/**
		 * List Inserve priorities.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsInservePrioritiesResponse>> {
			return toResult(
				getIntegrationsInservePriorities({ client }),
				'octoja.integrations.inserve.priorities',
			)
		},
		/**
		 * List Inserve statuses, optionally filtered.
		 */
		async statuses(): Promise<OctojaResult<GetIntegrationsInserveStatusesResponse>> {
			return toResult(
				getIntegrationsInserveStatuses({ client }),
				'octoja.integrations.inserve.statuses',
			)
		},
		/**
		 * Import customers from Inserve.
		 */
		async importCustomers(
			body: InserveImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsInserveImportCustomersResponse>> {
			return toResult(
				postIntegrationsInserveImportCustomers({ body, client }),
				'octoja.integrations.inserve.importCustomers',
			)
		},
		/**
		 * List Inserve outbound delivery history.
		 */
		async deliveries(
			query?: InserveDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsInserveDeliveriesResponse>> {
			return toResult(
				getIntegrationsInserveDeliveries({ query, client }),
				'octoja.integrations.inserve.deliveries',
			)
		},
		/**
		 * Update the Inserve customer matches.
		 */
		async updateMatches(body: InserveUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsInserveMatches({ body, client }),
				'octoja.integrations.inserve.updateMatches',
			)
		},
		/**
		 * Update the Inserve integration settings.
		 */
		async updateSettings(body: InserveUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsInserveSettings({ body, client }),
				'octoja.integrations.inserve.updateSettings',
			)
		},
		/**
		 * List Inserve locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsInserveMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsInserveMatchedLocations({ client }),
				'octoja.integrations.inserve.matchedLocations',
			)
		},
	}
}

export type InserveIntegrationResource = ReturnType<typeof createInserveIntegrationResource>
