import type { Client } from '../../generated/client/types.gen'
import {
	getAgentsUiSettings,
	postAgentsAutomationStepResults,
	postAgentsEnroll,
	postAgentsEnrollmentTokensValidate,
	postAgentsLauncherManifest,
	postAgentsManifest,
	postAgentsQuickSupportRetire,
} from '../../generated/sdk.gen'
import type {
	GetAgentsUiSettingsResponse,
	PostAgentsAutomationStepResultsData,
	PostAgentsEnrollData,
	PostAgentsEnrollmentTokensValidateData,
	PostAgentsEnrollResponse,
	PostAgentsLauncherManifestData,
	PostAgentsLauncherManifestResponse,
	PostAgentsManifestData,
	PostAgentsManifestResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type AgentEnrollBody = PostAgentsEnrollData['body']
export type AgentAutomationStepResultBody = PostAgentsAutomationStepResultsData['body']
export type AgentEnrollmentTokenValidateBody = PostAgentsEnrollmentTokensValidateData['body']
export type AgentLauncherManifestBody = PostAgentsLauncherManifestData['body']
export type AgentManifestBody = PostAgentsManifestData['body']

/**
 * Device enrollment and agent self-service: enroll, UI settings, launcher and
 * agent manifests, automation step results and quick-support retirement.
 */
export function createAgentAgentsResource(client: Client) {
	return {
		/**
		 * Enroll an agent and receive its credentials.
		 */
		async enroll(body: AgentEnrollBody): Promise<OctojaResult<PostAgentsEnrollResponse>> {
			return toResult(postAgentsEnroll({ body, client }), 'agent.agents.enroll')
		},
		/**
		 * Fetch the agent-facing UI settings.
		 */
		async uiSettings(): Promise<OctojaResult<GetAgentsUiSettingsResponse>> {
			return toResult(getAgentsUiSettings({ client }), 'agent.agents.uiSettings')
		},
		/**
		 * Report the result of an executed automation step.
		 */
		async reportAutomationStepResult(
			body: AgentAutomationStepResultBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsAutomationStepResults({ body, client }),
				'agent.agents.reportAutomationStepResult',
			)
		},
		/**
		 * Retire the current quick-support session.
		 */
		async quickSupportRetire(): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsQuickSupportRetire({ client }),
				'agent.agents.quickSupportRetire',
			)
		},
		/**
		 * Validate an enrollment token before enrolling.
		 */
		async validateEnrollmentToken(
			body: AgentEnrollmentTokenValidateBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAgentsEnrollmentTokensValidate({ body, client }),
				'agent.agents.validateEnrollmentToken',
			)
		},
		/**
		 * Fetch the launcher manifest for the requesting platform.
		 */
		async launcherManifest(
			body: AgentLauncherManifestBody,
		): Promise<OctojaResult<PostAgentsLauncherManifestResponse>> {
			return toResult(
				postAgentsLauncherManifest({ body, client }),
				'agent.agents.launcherManifest',
			)
		},
		/**
		 * Fetch the agent manifest for the requesting platform.
		 */
		async manifest(body: AgentManifestBody): Promise<OctojaResult<PostAgentsManifestResponse>> {
			return toResult(postAgentsManifest({ body, client }), 'agent.agents.manifest')
		},
	}
}

export type AgentAgentsResource = ReturnType<typeof createAgentAgentsResource>
