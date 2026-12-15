import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsItglue,
	getIntegrationsItglue,
	getIntegrationsItglueConfigurationStatuses,
	getIntegrationsItglueConfigurationTypes,
	getIntegrationsItglueDeliveries,
	getIntegrationsItglueLocations,
	getIntegrationsItglueMatchedLocations,
	getIntegrationsItglueOrganizations,
	postIntegrationsItglue,
	postIntegrationsItglueCheckConnection,
	postIntegrationsItglueImportCustomers,
	putIntegrationsItglueMatches,
	putIntegrationsItglueSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsItglueConfigurationStatusesResponse,
	GetIntegrationsItglueConfigurationTypesResponse,
	GetIntegrationsItglueDeliveriesData,
	GetIntegrationsItglueDeliveriesResponse,
	GetIntegrationsItglueLocationsData,
	GetIntegrationsItglueLocationsResponse,
	GetIntegrationsItglueMatchedLocationsResponse,
	GetIntegrationsItglueOrganizationsResponse,
	GetIntegrationsItglueResponse,
	PostIntegrationsItglueCheckConnectionData,
	PostIntegrationsItglueCheckConnectionResponse,
	PostIntegrationsItglueData,
	PostIntegrationsItglueImportCustomersData,
	PostIntegrationsItglueImportCustomersResponse,
	PutIntegrationsItglueMatchesData,
	PutIntegrationsItglueSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type ItglueTestConnectionBody = PostIntegrationsItglueCheckConnectionData['body']
export type ItglueConnectBody = PostIntegrationsItglueData['body']
export type ItglueLocationsQuery = GetIntegrationsItglueLocationsData['query']
export type ItglueImportCustomersBody = PostIntegrationsItglueImportCustomersData['body']
export type ItglueDeliveriesQuery = GetIntegrationsItglueDeliveriesData['query']
export type ItglueUpdateMatchesBody = PutIntegrationsItglueMatchesData['body']
export type ItglueUpdateSettingsBody = PutIntegrationsItglueSettingsData['body']

/**
 * IT Glue integration: connection, settings, customer import, delivery history and reference
 * data lookups.
 */
export function createItglueIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to the IT Glue API with the supplied credentials.
		 */
		async testConnection(
			body: ItglueTestConnectionBody,
		): Promise<OctojaResult<PostIntegrationsItglueCheckConnectionResponse>> {
			return toResult(
				postIntegrationsItglueCheckConnection({ body, client }),
				'octoja.integrations.itglue.testConnection',
			)
		},
		/**
		 * Create and enable the IT Glue integration with the supplied credentials.
		 */
		async connect(body: ItglueConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsItglue({ body, client }),
				'octoja.integrations.itglue.connect',
			)
		},
		/**
		 * Remove the IT Glue integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsItglue({ client }),
				'octoja.integrations.itglue.remove',
			)
		},
		/**
		 * Get the current IT Glue integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsItglueResponse>> {
			return toResult(
				getIntegrationsItglue({ client }),
				'octoja.integrations.itglue.settings',
			)
		},
		/**
		 * List IT Glue configuration statuses.
		 */
		async configurationStatuses(): Promise<
			OctojaResult<GetIntegrationsItglueConfigurationStatusesResponse>
		> {
			return toResult(
				getIntegrationsItglueConfigurationStatuses({ client }),
				'octoja.integrations.itglue.configurationStatuses',
			)
		},
		/**
		 * List IT Glue configuration types.
		 */
		async configurationTypes(): Promise<
			OctojaResult<GetIntegrationsItglueConfigurationTypesResponse>
		> {
			return toResult(
				getIntegrationsItglueConfigurationTypes({ client }),
				'octoja.integrations.itglue.configurationTypes',
			)
		},
		/**
		 * List IT Glue locations, optionally filtered.
		 */
		async locations(
			query?: ItglueLocationsQuery,
		): Promise<OctojaResult<GetIntegrationsItglueLocationsResponse>> {
			return toResult(
				getIntegrationsItglueLocations({ query, client }),
				'octoja.integrations.itglue.locations',
			)
		},
		/**
		 * List IT Glue organizations.
		 */
		async organizations(): Promise<OctojaResult<GetIntegrationsItglueOrganizationsResponse>> {
			return toResult(
				getIntegrationsItglueOrganizations({ client }),
				'octoja.integrations.itglue.organizations',
			)
		},
		/**
		 * Import customers from IT Glue.
		 */
		async importCustomers(
			body: ItglueImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsItglueImportCustomersResponse>> {
			return toResult(
				postIntegrationsItglueImportCustomers({ body, client }),
				'octoja.integrations.itglue.importCustomers',
			)
		},
		/**
		 * List IT Glue outbound delivery history.
		 */
		async deliveries(
			query?: ItglueDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsItglueDeliveriesResponse>> {
			return toResult(
				getIntegrationsItglueDeliveries({ query, client }),
				'octoja.integrations.itglue.deliveries',
			)
		},
		/**
		 * Update the IT Glue customer matches.
		 */
		async updateMatches(body: ItglueUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsItglueMatches({ body, client }),
				'octoja.integrations.itglue.updateMatches',
			)
		},
		/**
		 * Update the IT Glue integration settings.
		 */
		async updateSettings(body: ItglueUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsItglueSettings({ body, client }),
				'octoja.integrations.itglue.updateSettings',
			)
		},
		/**
		 * List IT Glue locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsItglueMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsItglueMatchedLocations({ client }),
				'octoja.integrations.itglue.matchedLocations',
			)
		},
	}
}

export type ItglueIntegrationResource = ReturnType<typeof createItglueIntegrationResource>
