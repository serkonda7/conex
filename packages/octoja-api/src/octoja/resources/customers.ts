import type { Client } from '../../generated/client/types.gen'
import {
	deleteCustomersById,
	getCustomers,
	getCustomersById,
	getCustomersByIdDashboard,
	getCustomersByIdDashboardAlarmHistory,
	getCustomersOptions,
	getCustomersOverview,
	postCustomers,
	postCustomersById,
	postCustomersImport,
} from '../../generated/sdk.gen'
import type {
	GetCustomersByIdDashboardAlarmHistoryResponse,
	GetCustomersByIdDashboardResponse,
	GetCustomersByIdResponse,
	GetCustomersData,
	GetCustomersOptionsResponse,
	GetCustomersOverviewResponse,
	GetCustomersResponse,
	PostCustomersByIdData,
	PostCustomersByIdResponse,
	PostCustomersData,
	PostCustomersImportData,
	PostCustomersImportResponse,
	PostCustomersResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CustomersListQuery = GetCustomersData['query']
export type CreateCustomerBody = PostCustomersData['body']
export type UpdateCustomerBody = PostCustomersByIdData['body']
export type ImportCustomersBody = PostCustomersImportData['body']

/**
 * Customers (tenants managed by the MSP): CRUD, overview/options lookups,
 * per-customer dashboard and bulk import.
 */
export function createCustomersResource(client: Client) {
	return {
		/**
		 * List customers, optionally filtered by a `search` term.
		 */
		async list(query?: CustomersListQuery): Promise<OctojaResult<GetCustomersResponse>> {
			return toResult(getCustomers({ query, client }), 'octoja.customers.list')
		},
		/**
		 * Read the customer identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetCustomersByIdResponse>> {
			return toResult(getCustomersById({ path: { id }, client }), 'octoja.customers.get')
		},
		/**
		 * Create a new customer.
		 */
		async create(body: CreateCustomerBody): Promise<OctojaResult<PostCustomersResponse>> {
			return toResult(postCustomers({ body, client }), 'octoja.customers.create')
		},
		/**
		 * Update the customer identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateCustomerBody,
		): Promise<OctojaResult<PostCustomersByIdResponse>> {
			return toResult(
				postCustomersById({ path: { id }, body, client }),
				'octoja.customers.update',
			)
		},
		/**
		 * Delete the customer identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomersById({ path: { id }, client }),
				'octoja.customers.remove',
			)
		},
		/**
		 * Dashboard figures (assets, alerts, patch state, ...) for one customer.
		 */
		async dashboard(id: string): Promise<OctojaResult<GetCustomersByIdDashboardResponse>> {
			return toResult(
				getCustomersByIdDashboard({ path: { id }, client }),
				'octoja.customers.dashboard',
			)
		},
		/**
		 * Lightweight id/name list of all customers, e.g. for select boxes.
		 */
		async options(): Promise<OctojaResult<GetCustomersOptionsResponse>> {
			return toResult(getCustomersOptions({ client }), 'octoja.customers.options')
		},
		/**
		 * Aggregated overview of all customers.
		 */
		async overview(): Promise<OctojaResult<GetCustomersOverviewResponse>> {
			return toResult(getCustomersOverview({ client }), 'octoja.customers.overview')
		},
		/**
		 * Bulk-import customers.
		 */
		async import(
			body: ImportCustomersBody,
		): Promise<OctojaResult<PostCustomersImportResponse>> {
			return toResult(postCustomersImport({ body, client }), 'octoja.customers.import')
		},
		/**
		 * Daily alarm history for the dashboard of customer `id`.
		 */
		async alarmHistory(
			id: string,
		): Promise<OctojaResult<GetCustomersByIdDashboardAlarmHistoryResponse>> {
			return toResult(
				getCustomersByIdDashboardAlarmHistory({ path: { id }, client }),
				'octoja.customers.alarmHistory',
			)
		},
	}
}

export type CustomersResource = ReturnType<typeof createCustomersResource>
