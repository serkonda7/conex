import type { Client } from '../../generated/client/types.gen'
import {
	getAgentsBranding,
	getAgentsBrandingIcon,
	getAgentsBrandingLogo,
} from '../../generated/sdk.gen'
import type {
	GetAgentsBrandingIconData,
	GetAgentsBrandingIconResponse,
	GetAgentsBrandingLogoData,
	GetAgentsBrandingLogoResponse,
	GetAgentsBrandingResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type AgentBrandingIconQuery = GetAgentsBrandingIconData['query']
export type AgentBrandingLogoQuery = GetAgentsBrandingLogoData['query']

/**
 * White-label branding served to the agent: details, icon and logo.
 */
export function createAgentBrandingResource(client: Client) {
	return {
		/**
		 * Fetch the branding configuration.
		 */
		async get(): Promise<OctojaResult<GetAgentsBrandingResponse>> {
			return toResult(getAgentsBranding({ client }), 'agent.branding.get')
		},
		/**
		 * Fetch the branding icon for the requested theme.
		 */
		async icon(
			query?: AgentBrandingIconQuery,
		): Promise<OctojaResult<GetAgentsBrandingIconResponse>> {
			return toResult(getAgentsBrandingIcon({ query, client }), 'agent.branding.icon')
		},
		/**
		 * Fetch the branding logo for the requested theme.
		 */
		async logo(
			query?: AgentBrandingLogoQuery,
		): Promise<OctojaResult<GetAgentsBrandingLogoResponse>> {
			return toResult(getAgentsBrandingLogo({ query, client }), 'agent.branding.logo')
		},
	}
}

export type AgentBrandingResource = ReturnType<typeof createAgentBrandingResource>
