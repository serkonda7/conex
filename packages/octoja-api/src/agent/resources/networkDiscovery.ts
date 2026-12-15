import type { Client } from '../../generated/client/types.gen'
import { getAgentsDiscoveryConfig, postAgentsDiscoveryReport } from '../../generated/sdk.gen'
import type {
	GetAgentsDiscoveryConfigResponse,
	PostAgentsDiscoveryReportData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type AgentDiscoveryReportBody = PostAgentsDiscoveryReportData['body']

/**
 * Network discovery configuration and reporting of discovered devices.
 */
export function createAgentNetworkDiscoveryResource(client: Client) {
	return {
		/**
		 * Fetch the network discovery configuration for this agent.
		 */
		async config(): Promise<OctojaResult<GetAgentsDiscoveryConfigResponse>> {
			return toResult(getAgentsDiscoveryConfig({ client }), 'agent.networkDiscovery.config')
		},
		/**
		 * Submit the results of a network discovery scan.
		 */
		async report(body: AgentDiscoveryReportBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsDiscoveryReport({ body, client }),
				'agent.networkDiscovery.report',
			)
		},
	}
}

export type AgentNetworkDiscoveryResource = ReturnType<typeof createAgentNetworkDiscoveryResource>
