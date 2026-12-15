import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsTanss,
	getIntegrationsTanss,
	getIntegrationsTanssCompanies,
	getIntegrationsTanssDeliveries,
	getIntegrationsTanssDepartments,
	getIntegrationsTanssEmployees,
	getIntegrationsTanssTicketStates,
	getIntegrationsTanssTicketTypes,
	postIntegrationsTanss,
	postIntegrationsTanssCheckConnection,
	postIntegrationsTanssImportCustomers,
	postIntegrationsTanssSyncDevices,
	putIntegrationsTanssMatches,
	putIntegrationsTanssSettings,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsTanssCompaniesData,
	GetIntegrationsTanssCompaniesResponse,
	GetIntegrationsTanssDeliveriesData,
	GetIntegrationsTanssDeliveriesResponse,
	GetIntegrationsTanssDepartmentsResponse,
	GetIntegrationsTanssEmployeesResponse,
	GetIntegrationsTanssResponse,
	GetIntegrationsTanssTicketStatesResponse,
	GetIntegrationsTanssTicketTypesResponse,
	PostIntegrationsTanssCheckConnectionData,
	PostIntegrationsTanssCheckConnectionResponse,
	PostIntegrationsTanssData,
	PostIntegrationsTanssImportCustomersData,
	PostIntegrationsTanssImportCustomersResponse,
	PutIntegrationsTanssMatchesData,
	PutIntegrationsTanssSettingsData,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type TanssCheckConnectionBody = PostIntegrationsTanssCheckConnectionData['body']
export type TanssConnectBody = PostIntegrationsTanssData['body']
export type TanssCompaniesQuery = GetIntegrationsTanssCompaniesData['query']
export type TanssImportCustomersBody = PostIntegrationsTanssImportCustomersData['body']
export type TanssDeliveriesQuery = GetIntegrationsTanssDeliveriesData['query']
export type TanssUpdateMatchesBody = PutIntegrationsTanssMatchesData['body']
export type TanssUpdateSettingsBody = PutIntegrationsTanssSettingsData['body']

/**
 * TANSS integration: connection setup, company/employee/ticket lookups, customer import, device
 * sync and settings.
 */
export function createTanssIntegrationResource(client: Client) {
	return {
		/**
		 * Check the connection to TANSS using the supplied credentials.
		 */
		async testConnection(
			body: TanssCheckConnectionBody,
		): Promise<OctojaResult<PostIntegrationsTanssCheckConnectionResponse>> {
			return toResult(
				postIntegrationsTanssCheckConnection({ body, client }),
				'octoja.integrations.tanss.testConnection',
			)
		},
		/**
		 * Connect the TANSS integration with the supplied credentials.
		 */
		async connect(body: TanssConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsTanss({ body, client }),
				'octoja.integrations.tanss.connect',
			)
		},
		/**
		 * Disconnect and remove the TANSS integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsTanss({ client }),
				'octoja.integrations.tanss.remove',
			)
		},
		/**
		 * Read the current TANSS integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsTanssResponse>> {
			return toResult(getIntegrationsTanss({ client }), 'octoja.integrations.tanss.settings')
		},
		/**
		 * List TANSS companies, optionally filtered by a `search` term.
		 */
		async companies(
			query?: TanssCompaniesQuery,
		): Promise<OctojaResult<GetIntegrationsTanssCompaniesResponse>> {
			return toResult(
				getIntegrationsTanssCompanies({ query, client }),
				'octoja.integrations.tanss.companies',
			)
		},
		/**
		 * List TANSS departments.
		 */
		async departments(): Promise<OctojaResult<GetIntegrationsTanssDepartmentsResponse>> {
			return toResult(
				getIntegrationsTanssDepartments({ client }),
				'octoja.integrations.tanss.departments',
			)
		},
		/**
		 * List TANSS employees.
		 */
		async employees(): Promise<OctojaResult<GetIntegrationsTanssEmployeesResponse>> {
			return toResult(
				getIntegrationsTanssEmployees({ client }),
				'octoja.integrations.tanss.employees',
			)
		},
		/**
		 * List TANSS ticket states.
		 */
		async ticketStates(): Promise<OctojaResult<GetIntegrationsTanssTicketStatesResponse>> {
			return toResult(
				getIntegrationsTanssTicketStates({ client }),
				'octoja.integrations.tanss.ticketStates',
			)
		},
		/**
		 * List TANSS ticket types.
		 */
		async ticketTypes(): Promise<OctojaResult<GetIntegrationsTanssTicketTypesResponse>> {
			return toResult(
				getIntegrationsTanssTicketTypes({ client }),
				'octoja.integrations.tanss.ticketTypes',
			)
		},
		/**
		 * Import customers from TANSS.
		 */
		async importCustomers(
			body: TanssImportCustomersBody,
		): Promise<OctojaResult<PostIntegrationsTanssImportCustomersResponse>> {
			return toResult(
				postIntegrationsTanssImportCustomers({ body, client }),
				'octoja.integrations.tanss.importCustomers',
			)
		},
		/**
		 * List TANSS outbound delivery history.
		 */
		async deliveries(
			query?: TanssDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsTanssDeliveriesResponse>> {
			return toResult(
				getIntegrationsTanssDeliveries({ query, client }),
				'octoja.integrations.tanss.deliveries',
			)
		},
		/**
		 * Synchronize devices from TANSS.
		 */
		async sync(): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsTanssSyncDevices({ client }),
				'octoja.integrations.tanss.sync',
			)
		},
		/**
		 * Update the customer matches for TANSS.
		 */
		async updateMatches(body: TanssUpdateMatchesBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsTanssMatches({ body, client }),
				'octoja.integrations.tanss.updateMatches',
			)
		},
		/**
		 * Update the TANSS integration settings.
		 */
		async updateSettings(body: TanssUpdateSettingsBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putIntegrationsTanssSettings({ body, client }),
				'octoja.integrations.tanss.updateSettings',
			)
		},
	}
}

export type TanssIntegrationResource = ReturnType<typeof createTanssIntegrationResource>
