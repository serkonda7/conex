import type { Client } from '../../generated/client/types.gen'
import { getAgentsMdmEnrollment, postAgentsMdmEnrollment } from '../../generated/sdk.gen'
import type {
	GetAgentsMdmEnrollmentResponse,
	PostAgentsMdmEnrollmentData,
	PostAgentsMdmEnrollmentResponse,
} from '../../generated/types.gen'
import { ensureData } from '../../shared/errors'

export type AgentStartMdmEnrollmentBody = PostAgentsMdmEnrollmentData['body']

/**
 * Assisted MDM enrollment initiated by the agent on the device.
 */
export function createAgentMdmResource(client: Client) {
	return {
		/**
		 * Read the assisted MDM enrollment status of this device.
		 */
		async enrollmentStatus(): Promise<GetAgentsMdmEnrollmentResponse> {
			return ensureData(
				await getAgentsMdmEnrollment({ client }),
				'agent.mdm.enrollmentStatus',
			)
		},
		/**
		 * Start an assisted MDM enrollment for this device.
		 */
		async startEnrollment(
			body: AgentStartMdmEnrollmentBody,
		): Promise<PostAgentsMdmEnrollmentResponse> {
			return ensureData(
				await postAgentsMdmEnrollment({ body, client }),
				'agent.mdm.startEnrollment',
			)
		},
	}
}

export type AgentMdmResource = ReturnType<typeof createAgentMdmResource>
