import type { Client } from '../../generated/client/types.gen'
import {
	getAgentsPatchUiPolicy,
	postAgentsPatchOperationResults,
	postAgentsPatchRestartOutcomes,
} from '../../generated/sdk.gen'
import type {
	GetAgentsPatchUiPolicyResponse,
	PostAgentsPatchOperationResultsData,
	PostAgentsPatchRestartOutcomesData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type AgentPatchOperationBody = PostAgentsPatchOperationResultsData['body']
export type AgentPatchRestartOutcomesBody = PostAgentsPatchRestartOutcomesData['body']

/**
 * Patch management for the agent: operation/restart results and UI policy.
 */
export function createAgentPatchManagementResource(client: Client) {
	return {
		/**
		 * Report the outcome of a patch operation.
		 */
		async reportOperation(body: AgentPatchOperationBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsPatchOperationResults({ body, client }),
				'agent.patchManagement.reportOperation',
			)
		},
		/**
		 * Report the outcomes of restarts after patch operations.
		 */
		async reportRestartOutcomes(
			body: AgentPatchRestartOutcomesBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsPatchRestartOutcomes({ body, client }),
				'agent.patchManagement.reportRestartOutcomes',
			)
		},
		/**
		 * Fetch the patch-related UI policy for this agent.
		 */
		async uiPolicy(): Promise<OctojaResult<GetAgentsPatchUiPolicyResponse>> {
			return toResult(getAgentsPatchUiPolicy({ client }), 'agent.patchManagement.uiPolicy')
		},
	}
}

export type AgentPatchManagementResource = ReturnType<typeof createAgentPatchManagementResource>
