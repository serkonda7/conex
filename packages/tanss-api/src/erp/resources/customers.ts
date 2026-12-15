import type { Client } from '../../generated/client/types.gen'
import {
	getApiErpV1Customers,
	getApiErpV1Invoices,
	postApiErpV1Customers,
} from '../../generated/sdk.gen'
import type {
	GetApiErpV1CustomersResponse,
	GetApiErpV1InvoicesData,
	GetApiErpV1InvoicesResponse,
	PostApiErpV1CustomersData,
	PostApiErpV1CustomersResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

export type UpsertCustomersBody = PostApiErpV1CustomersData['body']
export type InvoicesQuery = GetApiErpV1InvoicesData['query']

/**
 * Legacy PHP ERP bridge: customer master data sync and invoice reads.
 */
export function createCustomersResource(client: Client) {
	return {
		/**
		 * Read the full customer list through the legacy ERP backend bridge (`modified=-1`).
		 */
		async listAll(): Promise<TanssResult<GetApiErpV1CustomersResponse>> {
			return toResult(
				getApiErpV1Customers({ client, query: { modified: -1 } as unknown as never }),
				'erp.customers.listAll',
			)
		},
		/**
		 * Read customers modified since the given Unix timestamp.
		 *
		 * Passes `modified` as a query parameter per the spec
		 * (`GET /api/erp/v1/customers?modified=<unixTimestamp>`).
		 */
		async listModified(modified: number): Promise<TanssResult<GetApiErpV1CustomersResponse>> {
			return toResult(
				getApiErpV1Customers({
					client,
					query: { modified } as unknown as never,
				}),
				'erp.customers.listModified',
			)
		},
		/**
		 * Create or update customer data via the legacy ERP backend bridge.
		 *
		 * The endpoint takes a raw string body (no JSON wrapping).
		 */
		async upsert(
			body: UpsertCustomersBody,
		): Promise<TanssResult<PostApiErpV1CustomersResponse>> {
			return toResult(postApiErpV1Customers({ body, client }), 'erp.customers.upsert')
		},
		/**
		 * Read invoices for the given customer from the legacy ERP backend.
		 */
		async invoices(query?: InvoicesQuery): Promise<TanssResult<GetApiErpV1InvoicesResponse>> {
			return toResult(getApiErpV1Invoices({ query, client }), 'erp.customers.invoices')
		},
	}
}

export type CustomersResource = ReturnType<typeof createCustomersResource>
