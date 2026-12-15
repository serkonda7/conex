import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsAutotask,
	getIntegrationsAutotask,
	getIntegrationsAutotaskCompanies,
	getIntegrationsAutotaskCompanyLocations,
	getIntegrationsAutotaskDeliveries,
	getIntegrationsAutotaskMatchedLocations,
	getIntegrationsAutotaskPriorities,
	getIntegrationsAutotaskProducts,
	getIntegrationsAutotaskQueues,
	getIntegrationsAutotaskTicketStatuses,
	postIntegrationsAutotask,
	postIntegrationsAutotaskCheckConnection,
	postIntegrationsAutotaskImportCustomers,
	putIntegrationsAutotaskMatches,
	putIntegrationsAutotaskSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsAutotaskCompaniesResponse,
	GetIntegrationsAutotaskCompanyLocationsData,
	GetIntegrationsAutotaskCompanyLocationsResponse,
	GetIntegrationsAutotaskDeliveriesData,
	GetIntegrationsAutotaskDeliveriesResponse,
	GetIntegrationsAutotaskMatchedLocationsResponse,
	GetIntegrationsAutotaskPrioritiesResponse,
	GetIntegrationsAutotaskProductsResponse,
	GetIntegrationsAutotaskQueuesResponse,
	GetIntegrationsAutotaskResponse,
	GetIntegrationsAutotaskTicketStatusesResponse,
	PostIntegrationsAutotaskCheckConnectionData,
	PostIntegrationsAutotaskCheckConnectionResponse,
	PostIntegrationsAutotaskData,
	PostIntegrationsAutotaskImportCustomersData,
	PostIntegrationsAutotaskImportCustomersResponse,
	PutIntegrationsAutotaskMatchesData,
	PutIntegrationsAutotaskSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type AutotaskCheckConnectionBody = PostIntegrationsAutotaskCheckConnectionData['body']
export type AutotaskConnectBody = PostIntegrationsAutotaskData['body']
export type AutotaskCompanyLocationsQuery = GetIntegrationsAutotaskCompanyLocationsData['query']
export type AutotaskImportCustomersBody = PostIntegrationsAutotaskImportCustomersData['body']
export type AutotaskDeliveriesQuery = GetIntegrationsAutotaskDeliveriesData['query']
export type AutotaskUpdateMatchesBody = PutIntegrationsAutotaskMatchesData['body']
export type AutotaskUpdateSettingsBody = PutIntegrationsAutotaskSettingsData['body']

/**
 * Autotask integration: connection, settings, reference data, customer import and delivery
 * history.
 */
export function createAutotaskIntegrationResource(client: Client) {
	return {
		/**
		 * Check the Autotask connection using the supplied credentials.
		 */
		async testConnection(
			body: AutotaskCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsAutotaskCheckConnectionResponse>> {
			return toResult(
				postIntegrationsAutotaskCheckConnection({ body, client }),
				'octoja.integrations.autotask.testConnection',
			)
		},
		/**
		 * Connect the Autotask integration with the supplied credentials.
		 */
		async connect(body: AutotaskConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsAutotask({ body, client }),
				'octoja.integrations.autotask.connect',
			)
		},
		/**
		 * Remove the Autotask integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsAutotask({ client }),
				'octoja.integrations.autotask.remove',
			)
		},
		/**
		 * Read the current Autotask integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsAutotaskResponse>> {
			return toResult(
				getIntegrationsAutotask({ client }),
				'octoja.integrations.autotask.settings',
			)
		},
		/**
		 * List companies from the Autotask account.
		 */
		async companies(): Promise<OctojaResult<GetIntegrationsAutotaskCompaniesResponse>> {
			return toResult(
				getIntegrationsAutotaskCompanies({ client }),
				'octoja.integrations.autotask.companies',
			)
		},
		/**
		 * List Autotask company locations, optionally filtered by `company`.
		 */
		async companyLocations(
			query?: AutotaskCompanyLocationsQuery,
		): Promise<OctojaResult<GetIntegrationsAutotaskCompanyLocationsResponse>> {
			return toResult(
				getIntegrationsAutotaskCompanyLocations({ query, client }),
				'octoja.integrations.autotask.companyLocations',
			)
		},
		/**
		 * List priority values from the Autotask account.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsAutotaskPrioritiesResponse>> {
			return toResult(
				getIntegrationsAutotaskPriorities({ client }),
				'octoja.integrations.autotask.priorities',
			)
		},
		/**
		 * List Autotask products.
		 */
		async products(): Promise<OctojaResult<GetIntegrationsAutotaskProductsResponse>> {
			return toResult(
				getIntegrationsAutotaskProducts({ client }),
				'octoja.integrations.autotask.products',
			)
		},
		/**
		 * List Autotask queues.
		 */
		async queues(): Promise<OctojaResult<GetIntegrationsAutotaskQueuesResponse>> {
			return toResult(
				getIntegrationsAutotaskQueues({ client }),
				'octoja.integrations.autotask.queues',
			)
		},
		/**
		 * List ticket statuses from the Autotask account.
		 */
		async ticketStatuses(): Promise<
			OctojaResult<GetIntegrationsAutotaskTicketStatusesResponse>
		> {
			return toResult(
				getIntegrationsAutotaskTicketStatuses({ client }),
				'octoja.integrations.autotask.ticketStatuses',
			)
		},
		/**
		 * Import customers from the connected Autotask account.
		 */
		async importCustomers(
			body: AutotaskImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsAutotaskImportCustomersResponse>> {
			return toResult(
				postIntegrationsAutotaskImportCustomers({ body, client }),
				'octoja.integrations.autotask.importCustomers',
			)
		},
		/**
		 * List outbound delivery history for the Autotask integration.
		 */
		async deliveries(
			query?: AutotaskDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsAutotaskDeliveriesResponse>> {
			return toResult(
				getIntegrationsAutotaskDeliveries({ query, client }),
				'octoja.integrations.autotask.deliveries',
			)
		},
		/**
		 * Update the customer matches for the Autotask integration.
		 */
		async updateMatches(body: AutotaskUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsAutotaskMatches({ body, client }),
				'octoja.integrations.autotask.updateMatches',
			)
		},
		/**
		 * Update the Autotask integration settings.
		 */
		async updateSettings(body: AutotaskUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsAutotaskSettings({ body, client }),
				'octoja.integrations.autotask.updateSettings',
			)
		},
		/**
		 * List Autotask locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsAutotaskMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsAutotaskMatchedLocations({ client }),
				'octoja.integrations.autotask.matchedLocations',
			)
		},
	}
}

export type AutotaskIntegrationResource = ReturnType<typeof createAutotaskIntegrationResource>
