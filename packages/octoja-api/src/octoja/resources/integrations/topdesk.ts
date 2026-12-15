import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsTopdesk,
	getIntegrationsTopdesk,
	getIntegrationsTopdeskAssetTemplates,
	getIntegrationsTopdeskBranches,
	getIntegrationsTopdeskDeliveries,
	getIntegrationsTopdeskImpacts,
	getIntegrationsTopdeskIncidentCategories,
	getIntegrationsTopdeskPriorities,
	getIntegrationsTopdeskTicketStatuses,
	getIntegrationsTopdeskUrgencies,
	postIntegrationsTopdesk,
	postIntegrationsTopdeskCheckConnection,
	postIntegrationsTopdeskImportCustomers,
	putIntegrationsTopdeskMatches,
	putIntegrationsTopdeskSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsTopdeskAssetTemplatesResponse,
	GetIntegrationsTopdeskBranchesResponse,
	GetIntegrationsTopdeskDeliveriesData,
	GetIntegrationsTopdeskDeliveriesResponse,
	GetIntegrationsTopdeskImpactsResponse,
	GetIntegrationsTopdeskIncidentCategoriesResponse,
	GetIntegrationsTopdeskPrioritiesResponse,
	GetIntegrationsTopdeskResponse,
	GetIntegrationsTopdeskTicketStatusesResponse,
	GetIntegrationsTopdeskUrgenciesResponse,
	PostIntegrationsTopdeskCheckConnectionData,
	PostIntegrationsTopdeskCheckConnectionResponse,
	PostIntegrationsTopdeskData,
	PostIntegrationsTopdeskImportCustomersData,
	PostIntegrationsTopdeskImportCustomersResponse,
	PutIntegrationsTopdeskMatchesData,
	PutIntegrationsTopdeskSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type TopdeskCheckConnectionBody = PostIntegrationsTopdeskCheckConnectionData['body']
export type TopdeskConnectBody = PostIntegrationsTopdeskData['body']
export type TopdeskImportCustomersBody = PostIntegrationsTopdeskImportCustomersData['body']
export type TopdeskDeliveriesQuery = GetIntegrationsTopdeskDeliveriesData['query']
export type TopdeskUpdateMatchesBody = PutIntegrationsTopdeskMatchesData['body']
export type TopdeskUpdateSettingsBody = PutIntegrationsTopdeskSettingsData['body']

/**
 * TOPdesk integration: connection setup, asset/ticket lookups, customer import, delivery history
 * and settings.
 */
export function createTopdeskIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to TOPdesk using the supplied credentials.
		 */
		async testConnection(
			body: TopdeskCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsTopdeskCheckConnectionResponse>> {
			return toResult(
				postIntegrationsTopdeskCheckConnection({ body, client }),
				'octoja.integrations.topdesk.testConnection',
			)
		},
		/**
		 * Connect the TOPdesk integration with the supplied credentials.
		 */
		async connect(body: TopdeskConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsTopdesk({ body, client }),
				'octoja.integrations.topdesk.connect',
			)
		},
		/**
		 * Disconnect and remove the TOPdesk integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsTopdesk({ client }),
				'octoja.integrations.topdesk.remove',
			)
		},
		/**
		 * Read the current TOPdesk integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsTopdeskResponse>> {
			return toResult(
				getIntegrationsTopdesk({ client }),
				'octoja.integrations.topdesk.settings',
			)
		},
		/**
		 * List TOPdesk asset templates.
		 */
		async assetTemplates(): Promise<
			OctojaResult<GetIntegrationsTopdeskAssetTemplatesResponse>
		> {
			return toResult(
				getIntegrationsTopdeskAssetTemplates({ client }),
				'octoja.integrations.topdesk.assetTemplates',
			)
		},
		/**
		 * List TOPdesk branches.
		 */
		async branches(): Promise<OctojaResult<GetIntegrationsTopdeskBranchesResponse>> {
			return toResult(
				getIntegrationsTopdeskBranches({ client }),
				'octoja.integrations.topdesk.branches',
			)
		},
		/**
		 * List TOPdesk incident categories.
		 */
		async incidentCategories(): Promise<
			OctojaResult<GetIntegrationsTopdeskIncidentCategoriesResponse>
		> {
			return toResult(
				getIntegrationsTopdeskIncidentCategories({ client }),
				'octoja.integrations.topdesk.incidentCategories',
			)
		},
		/**
		 * List TOPdesk incident impacts.
		 */
		async impacts(): Promise<OctojaResult<GetIntegrationsTopdeskImpactsResponse>> {
			return toResult(
				getIntegrationsTopdeskImpacts({ client }),
				'octoja.integrations.topdesk.impacts',
			)
		},
		/**
		 * List TOPdesk incident priorities.
		 */
		async priorities(): Promise<OctojaResult<GetIntegrationsTopdeskPrioritiesResponse>> {
			return toResult(
				getIntegrationsTopdeskPriorities({ client }),
				'octoja.integrations.topdesk.priorities',
			)
		},
		/**
		 * List TOPdesk ticket processing statuses.
		 */
		async ticketStatuses(): Promise<
			OctojaResult<GetIntegrationsTopdeskTicketStatusesResponse>
		> {
			return toResult(
				getIntegrationsTopdeskTicketStatuses({ client }),
				'octoja.integrations.topdesk.ticketStatuses',
			)
		},
		/**
		 * List TOPdesk incident urgencies.
		 */
		async urgencies(): Promise<OctojaResult<GetIntegrationsTopdeskUrgenciesResponse>> {
			return toResult(
				getIntegrationsTopdeskUrgencies({ client }),
				'octoja.integrations.topdesk.urgencies',
			)
		},
		/**
		 * Import customers from TOPdesk.
		 */
		async importCustomers(
			body: TopdeskImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsTopdeskImportCustomersResponse>> {
			return toResult(
				postIntegrationsTopdeskImportCustomers({ body, client }),
				'octoja.integrations.topdesk.importCustomers',
			)
		},
		/**
		 * List TOPdesk outbound delivery history.
		 */
		async deliveries(
			query?: TopdeskDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsTopdeskDeliveriesResponse>> {
			return toResult(
				getIntegrationsTopdeskDeliveries({ query, client }),
				'octoja.integrations.topdesk.deliveries',
			)
		},
		/**
		 * Update the customer matches for TOPdesk.
		 */
		async updateMatches(body: TopdeskUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsTopdeskMatches({ body, client }),
				'octoja.integrations.topdesk.updateMatches',
			)
		},
		/**
		 * Update the TOPdesk integration settings.
		 */
		async updateSettings(body: TopdeskUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsTopdeskSettings({ body, client }),
				'octoja.integrations.topdesk.updateSettings',
			)
		},
	}
}

export type TopdeskIntegrationResource = ReturnType<typeof createTopdeskIntegrationResource>
