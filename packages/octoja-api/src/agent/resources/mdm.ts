import type { Client } from '../../generated/client/types.gen'
import { getAgentsMdmEnrollment, postAgentsMdmEnrollment } from '../../generated/sdk.gen'
import type {
	GetAgentsMdmEnrollmentResponse,
	PostAgentsMdmEnrollmentData,
	PostAgentsMdmEnrollmentResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type AgentStartMdmEnrollmentBody = PostAgentsMdmEnrollmentData['body']

/**
 * Assisted MDM enrollment initiated by the agent on the device.
 */
export function createAgentMdmResource(client: Client) {
	return {
		/**
		 * Read the assisted MDM enrollment status of this device.
		 */
		async enrollmentStatus(): Promise<OctojaResult<GetAgentsMdmEnrollmentResponse>> {
			return toResult(getAgentsMdmEnrollment({ client }), 'agent.mdm.enrollmentStatus')
		},
		/**
		 * Start an assisted MDM enrollment for this device.
		 */
		async startEnrollment(
			body: AgentStartMdmEnrollmentBody,
		): Promise<OctojaResult<PostAgentsMdmEnrollmentResponse>> {
			return toResult(postAgentsMdmEnrollment({ body, client }), 'agent.mdm.startEnrollment')
		},
	}
}

export type AgentMdmResource = ReturnType<typeof createAgentMdmResource>
