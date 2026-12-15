import type { Client } from '../../generated/client/types.gen'
import { deleteSettingsMcpClientsById, getSettingsMcpClients } from '../../generated/sdk.gen'
import type { GetSettingsMcpClientsResponse } from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

/**
 * Connected MCP clients: list active connections and disconnect one by id.
 */
export function createMcpClientsResource(client: Client) {
	return {
		/**
		 * List the currently connected MCP clients.
		 */
		async list(): Promise<OctojaResult<GetSettingsMcpClientsResponse>> {
			return toResult(getSettingsMcpClients({ client }), 'octoja.mcpClients.list')
		},
		/**
		 * Disconnect the MCP client identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteSettingsMcpClientsById({ path: { id }, client }),
				'octoja.mcpClients.remove',
			)
		},
	}
}

export type McpClientsResource = ReturnType<typeof createMcpClientsResource>
