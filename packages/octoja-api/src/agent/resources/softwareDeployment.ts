import type { Client } from '../../generated/client/types.gen'
import {
	getAgentsSoftwareDeploymentAssignments,
	getAgentsSoftwareKiosk,
	postAgentsPackageAvailability,
} from '../../generated/sdk.gen'
import type {
	GetAgentsSoftwareDeploymentAssignmentsResponse,
	GetAgentsSoftwareKioskResponse,
	PostAgentsPackageAvailabilityData,
	PostAgentsPackageAvailabilityResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type AgentPackageAvailabilityBody = PostAgentsPackageAvailabilityData['body']

/**
 * Software deployment for the agent: assignments, package availability and
 * the software kiosk.
 */
export function createAgentSoftwareDeploymentResource(client: Client) {
	return {
		/**
		 * List the software deployment assignments for this agent.
		 */
		async assignments(): Promise<OctojaResult<GetAgentsSoftwareDeploymentAssignmentsResponse>> {
			return toResult(
				getAgentsSoftwareDeploymentAssignments({ client }),
				'agent.softwareDeployment.assignments',
			)
		},
		/**
		 * Check the availability of the requested packages.
		 */
		async packageAvailability(
			body: AgentPackageAvailabilityBody,
		): Promise<OctojaResult<PostAgentsPackageAvailabilityResponse>> {
			return toResult(
				postAgentsPackageAvailability({ body, client }),
				'agent.softwareDeployment.packageAvailability',
			)
		},
		/**
		 * List the entries available in the software kiosk.
		 */
		async kiosk(): Promise<OctojaResult<GetAgentsSoftwareKioskResponse>> {
			return toResult(getAgentsSoftwareKiosk({ client }), 'agent.softwareDeployment.kiosk')
		},
	}
}

export type AgentSoftwareDeploymentResource = ReturnType<
	typeof createAgentSoftwareDeploymentResource
>
