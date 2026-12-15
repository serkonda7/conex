import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsJira,
	getIntegrationsJira,
	getIntegrationsJiraAssetsObjectSchemas,
	getIntegrationsJiraAssetsObjectTypes,
	getIntegrationsJiraDeliveries,
	getIntegrationsJiraOrganizationCustomers,
	getIntegrationsJiraOrganizations,
	getIntegrationsJiraPriorities,
	getIntegrationsJiraRequestTypes,
	getIntegrationsJiraServiceDesks,
	getIntegrationsJiraStatuses,
	postIntegrationsJira,
	postIntegrationsJiraCheckConnection,
	postIntegrationsJiraImportCustomers,
	putIntegrationsJiraAssetsDeviceMappings,
	putIntegrationsJiraMatches,
	putIntegrationsJiraSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsJiraAssetsObjectSchemasResponse,
	GetIntegrationsJiraAssetsObjectTypesData,
	GetIntegrationsJiraAssetsObjectTypesResponse,
	GetIntegrationsJiraDeliveriesData,
	GetIntegrationsJiraDeliveriesResponse,
	GetIntegrationsJiraOrganizationCustomersData,
	GetIntegrationsJiraOrganizationCustomersResponse,
	GetIntegrationsJiraOrganizationsResponse,
	GetIntegrationsJiraPrioritiesResponse,
	GetIntegrationsJiraRequestTypesData,
	GetIntegrationsJiraRequestTypesResponse,
	GetIntegrationsJiraResponse,
	GetIntegrationsJiraServiceDesksResponse,
	GetIntegrationsJiraStatusesData,
	GetIntegrationsJiraStatusesResponse,
	PostIntegrationsJiraCheckConnectionData,
	PostIntegrationsJiraCheckConnectionResponse,
	PostIntegrationsJiraData,
	PostIntegrationsJiraImportCustomersData,
	PostIntegrationsJiraImportCustomersResponse,
	PutIntegrationsJiraAssetsDeviceMappingsData,
	PutIntegrationsJiraMatchesData,
	PutIntegrationsJiraSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type JiraTestConnectionBody = PostIntegrationsJiraCheckConnectionData['body']
export type JiraConnectBody = PostIntegrationsJiraData['body']
export type JiraObjectTypesQuery = GetIntegrationsJiraAssetsObjectTypesData['query']
export type JiraOrganizationCustomersQuery = GetIntegrationsJiraOrganizationCustomersData['query']
export type JiraRequestTypesQuery = GetIntegrationsJiraRequestTypesData['query']
export type JiraStatusesQuery = GetIntegrationsJiraStatusesData['query']
export type JiraImportCustomersBody = PostIntegrationsJiraImportCustomersData['body']
export type JiraDeliveriesQuery = GetIntegrationsJiraDeliveriesData['query']
export type JiraUpdateDeviceMappingsBody = PutIntegrationsJiraAssetsDeviceMappingsData['body']
export type JiraUpdateMatchesBody = PutIntegrationsJiraMatchesData['body']
export type JiraUpdateSettingsBody = PutIntegrationsJiraSettingsData['body']

/**
 * Jira integration: connection, settings, customer import, delivery history, Assets mappings
 * and reference data lookups.
 */
export function createJiraIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to the Jira API with the supplied credentials.
		 */
		async testConnection(
			body: JiraTestConnectionBody,
		): Promise<OctojaResult<PostIntegrationsJiraCheckConnectionResponse>> {
			return toResult(
				postIntegrationsJiraCheckConnection({ body, client }),
				'octoja.integrations.jira.testConnection',
			)
		},
		/**
		 * Create and enable the Jira integration with the supplied credentials.
		 */
		async connect(body: JiraConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsJira({ body, client }),
				'octoja.integrations.jira.connect',
			)
		},
		/**
		 * Remove the Jira integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsJira({ client }),
				'octoja.integrations.jira.remove',
			)
		},
		/**
		 * Get the current Jira integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsJiraResponse>> {
			return toResult(getIntegrationsJira({ client }), 'octoja.integrations.jira.settings')
		},
		/**
		 * List Jira organization customers, optionally filtered by organization.
		 */
		async organizationCustomers(
			query?: JiraOrganizationCustomersQuery,
		): Promise<OctojaResult<GetIntegrationsJiraOrganizationCustomersResponse>> {
			return toResult(
				getIntegrationsJiraOrganizationCustomers({ query, client }),
				'octoja.integrations.jira.organizationCustomers',
			)
		},
		/**
		 * List Jira organizations.
		 */
		async organizations(): Promise<OctojaResult<GetIntegrationsJiraOrganizationsResponse>> {
			return toResult(
				getIntegrationsJiraOrganizations({ client }),
				'octoja.integrations.jira.organizations',
			)
		},
		/**
		 * List Jira priorities.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsJiraPrioritiesResponse>> {
			return toResult(
				getIntegrationsJiraPriorities({ client }),
				'octoja.integrations.jira.priorities',
			)
		},
		/**
		 * List Jira request types, optionally filtered by service desk.
		 */
		async requestTypes(
			query?: JiraRequestTypesQuery,
		): Promise<OctojaResult<GetIntegrationsJiraRequestTypesResponse>> {
			return toResult(
				getIntegrationsJiraRequestTypes({ query, client }),
				'octoja.integrations.jira.requestTypes',
			)
		},
		/**
		 * List Jira service desks.
		 */
		async serviceDesks(): Promise<OctojaResult<GetIntegrationsJiraServiceDesksResponse>> {
			return toResult(
				getIntegrationsJiraServiceDesks({ client }),
				'octoja.integrations.jira.serviceDesks',
			)
		},
		/**
		 * List Jira statuses, optionally filtered.
		 */
		async statuses(
			query?: JiraStatusesQuery,
		): Promise<OctojaResult<GetIntegrationsJiraStatusesResponse>> {
			return toResult(
				getIntegrationsJiraStatuses({ query, client }),
				'octoja.integrations.jira.statuses',
			)
		},
		/**
		 * Import customers from Jira.
		 */
		async importCustomers(
			body: JiraImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsJiraImportCustomersResponse>> {
			return toResult(
				postIntegrationsJiraImportCustomers({ body, client }),
				'octoja.integrations.jira.importCustomers',
			)
		},
		/**
		 * List Jira outbound delivery history.
		 */
		async deliveries(
			query?: JiraDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsJiraDeliveriesResponse>> {
			return toResult(
				getIntegrationsJiraDeliveries({ query, client }),
				'octoja.integrations.jira.deliveries',
			)
		},
		/**
		 * Update the Jira customer matches.
		 */
		async updateMatches(body: JiraUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsJiraMatches({ body, client }),
				'octoja.integrations.jira.updateMatches',
			)
		},
		/**
		 * Update the Jira integration settings.
		 */
		async updateSettings(body: JiraUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsJiraSettings({ body, client }),
				'octoja.integrations.jira.updateSettings',
			)
		},
		assets: {
			/**
			 * List Jira Assets object schemas.
			 */
			async objectSchemas(): Promise<
				OctojaResult<GetIntegrationsJiraAssetsObjectSchemasResponse>
			> {
				return toResult(
					getIntegrationsJiraAssetsObjectSchemas({ client }),
					'octoja.integrations.jira.assets.objectSchemas',
				)
			},
			/**
			 * List Jira Assets object types, optionally filtered by schema.
			 */
			async objectTypes(
				query?: JiraObjectTypesQuery,
			): Promise<OctojaResult<GetIntegrationsJiraAssetsObjectTypesResponse>> {
				return toResult(
					getIntegrationsJiraAssetsObjectTypes({ query, client }),
					'octoja.integrations.jira.assets.objectTypes',
				)
			},
			/**
			 * Update the Jira Assets device mappings.
			 */
			async updateDeviceMappings(
				body: JiraUpdateDeviceMappingsBody,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					putIntegrationsJiraAssetsDeviceMappings({ body, client }),
					'octoja.integrations.jira.assets.updateDeviceMappings',
				)
			},
		},
	}
}

export type JiraIntegrationResource = ReturnType<typeof createJiraIntegrationResource>
