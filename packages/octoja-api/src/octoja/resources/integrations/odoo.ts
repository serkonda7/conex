import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsOdoo,
	getIntegrationsOdoo,
	getIntegrationsOdooCustomerLocations,
	getIntegrationsOdooCustomers,
	getIntegrationsOdooDeliveries,
	getIntegrationsOdooMatchedLocations,
	getIntegrationsOdooStages,
	getIntegrationsOdooTeams,
	postIntegrationsOdoo,
	postIntegrationsOdooCheckConnection,
	postIntegrationsOdooImportCustomers,
	putIntegrationsOdooMatches,
	putIntegrationsOdooSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsOdooCustomerLocationsData,
	GetIntegrationsOdooCustomerLocationsResponse,
	GetIntegrationsOdooCustomersResponse,
	GetIntegrationsOdooDeliveriesData,
	GetIntegrationsOdooDeliveriesResponse,
	GetIntegrationsOdooMatchedLocationsResponse,
	GetIntegrationsOdooResponse,
	GetIntegrationsOdooStagesResponse,
	GetIntegrationsOdooTeamsResponse,
	PostIntegrationsOdooCheckConnectionData,
	PostIntegrationsOdooCheckConnectionResponse,
	PostIntegrationsOdooData,
	PostIntegrationsOdooImportCustomersData,
	PostIntegrationsOdooImportCustomersResponse,
	PutIntegrationsOdooMatchesData,
	PutIntegrationsOdooSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type OdooTestConnectionBody = PostIntegrationsOdooCheckConnectionData['body']
export type OdooConnectBody = PostIntegrationsOdooData['body']
export type OdooCustomerLocationsQuery = GetIntegrationsOdooCustomerLocationsData['query']
export type OdooImportCustomersBody = PostIntegrationsOdooImportCustomersData['body']
export type OdooDeliveriesQuery = GetIntegrationsOdooDeliveriesData['query']
export type OdooUpdateMatchesBody = PutIntegrationsOdooMatchesData['body']
export type OdooUpdateSettingsBody = PutIntegrationsOdooSettingsData['body']

/**
 * Odoo integration: connection, settings, customer import, delivery history and reference data
 * lookups.
 */
export function createOdooIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to the Odoo API with the supplied credentials.
		 */
		async testConnection(
			body: OdooTestConnectionBody,
		): Promise<OctojaResult<PostIntegrationsOdooCheckConnectionResponse>> {
			return toResult(
				postIntegrationsOdooCheckConnection({ body, client }),
				'octoja.integrations.odoo.testConnection',
			)
		},
		/**
		 * Create and enable the Odoo integration with the supplied credentials.
		 */
		async connect(body: OdooConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsOdoo({ body, client }),
				'octoja.integrations.odoo.connect',
			)
		},
		/**
		 * Remove the Odoo integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsOdoo({ client }),
				'octoja.integrations.odoo.remove',
			)
		},
		/**
		 * Get the current Odoo integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsOdooResponse>> {
			return toResult(getIntegrationsOdoo({ client }), 'octoja.integrations.odoo.settings')
		},
		/**
		 * List Odoo customer locations, optionally filtered by partner.
		 */
		async customerLocations(
			query?: OdooCustomerLocationsQuery,
		): Promise<OctojaResult<GetIntegrationsOdooCustomerLocationsResponse>> {
			return toResult(
				getIntegrationsOdooCustomerLocations({ query, client }),
				'octoja.integrations.odoo.customerLocations',
			)
		},
		/**
		 * List Odoo customers.
		 */
		async customers(): Promise<OctojaResult<GetIntegrationsOdooCustomersResponse>> {
			return toResult(
				getIntegrationsOdooCustomers({ client }),
				'octoja.integrations.odoo.customers',
			)
		},
		/**
		 * List Odoo stages.
		 */
		async stages(): Promise<OctojaResult<GetIntegrationsOdooStagesResponse>> {
			return toResult(
				getIntegrationsOdooStages({ client }),
				'octoja.integrations.odoo.stages',
			)
		},
		/**
		 * List Odoo teams.
		 */
		async teams(): Promise<OctojaResult<GetIntegrationsOdooTeamsResponse>> {
			return toResult(getIntegrationsOdooTeams({ client }), 'octoja.integrations.odoo.teams')
		},
		/**
		 * Import customers from Odoo.
		 */
		async importCustomers(
			body: OdooImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsOdooImportCustomersResponse>> {
			return toResult(
				postIntegrationsOdooImportCustomers({ body, client }),
				'octoja.integrations.odoo.importCustomers',
			)
		},
		/**
		 * List Odoo outbound delivery history.
		 */
		async deliveries(
			query?: OdooDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsOdooDeliveriesResponse>> {
			return toResult(
				getIntegrationsOdooDeliveries({ query, client }),
				'octoja.integrations.odoo.deliveries',
			)
		},
		/**
		 * Update the Odoo customer matches.
		 */
		async updateMatches(body: OdooUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsOdooMatches({ body, client }),
				'octoja.integrations.odoo.updateMatches',
			)
		},
		/**
		 * Update the Odoo integration settings.
		 */
		async updateSettings(body: OdooUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsOdooSettings({ body, client }),
				'octoja.integrations.odoo.updateSettings',
			)
		},
		/**
		 * List Odoo locations matched to Octoja customers.
		 */
		async matchedLocations(): Promise<
			OctojaResult<GetIntegrationsOdooMatchedLocationsResponse>
		> {
			return toResult(
				getIntegrationsOdooMatchedLocations({ client }),
				'octoja.integrations.odoo.matchedLocations',
			)
		},
	}
}

export type OdooIntegrationResource = ReturnType<typeof createOdooIntegrationResource>
