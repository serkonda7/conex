import type { Client } from '../../generated/client/types.gen'
import { getApiV1ErpProjects, getApiV1ErpStocks } from '../../generated/sdk.gen'
import type {
	GetApiV1ErpProjectsResponse,
	GetApiV1ErpStocksResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

/**
 * ERP backend catalog (`/api/v1/erp/...`): projects and stocks resolved
 * through the factory-configured ERP service. Returns an empty list when no
 * ERP service is configured.
 */
export function createCatalogResource(client: Client) {
	return {
		/**
		 * List projects from the configured ERP backend.
		 */
		async projects(): Promise<TanssResult<GetApiV1ErpProjectsResponse>> {
			return toResult(getApiV1ErpProjects({ client }), 'erp.catalog.projects')
		},
		/**
		 * List stocks (warehouses/inventories) from the configured ERP backend.
		 */
		async stocks(): Promise<TanssResult<GetApiV1ErpStocksResponse>> {
			return toResult(getApiV1ErpStocks({ client }), 'erp.catalog.stocks')
		},
	}
}

export type CatalogResource = ReturnType<typeof createCatalogResource>
