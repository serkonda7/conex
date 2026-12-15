import type { Client } from '../../generated/client/types.gen'
import { postAuthLogin, postAuthLogout, postAuthRefresh } from '../../generated/sdk.gen'
import type { AccessTokenResponse } from '../../generated/types.gen'
import { getClientToken, setClientToken } from '../../shared/client'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

/**
 * Agent credentials accepted by `POST /api/auth/login`: the `agentId` and
 * `secret` issued on enrollment.
 */
export interface AgentLoginBody {
	agentId: string
	secret: string
}

/**
 * Device-agent authentication: log in with the enrollment credentials and
 * refresh the token pair. Returned access tokens are stored on the client.
 */
export function createAgentAuthResource(client: Client) {
	const adopt = (tokens: AccessTokenResponse): AccessTokenResponse => {
		setClientToken(client, tokens.accessToken)
		return tokens
	}
	return {
		/**
		 * Log in with the agent's `agentId` + `secret`. Stores the returned
		 * access token on the client.
		 */
		async login(body: AgentLoginBody): Promise<OctojaResult<AccessTokenResponse>> {
			return (await toResult(postAuthLogin({ body, client }), 'agent.auth.login')).map(adopt)
		},
		/**
		 * Exchange a refresh token for a new token pair. Stores the returned
		 * access token on the client.
		 */
		async refresh(refreshToken: string): Promise<OctojaResult<AccessTokenResponse>> {
			return (
				await toResult(
					postAuthRefresh({ body: { refreshToken }, client }),
					'agent.auth.refresh',
				)
			).map(adopt)
		},
		/**
		 * Invalidate the current session and clear the token on the client.
		 */
		async logout(): Promise<OctojaResult<void>> {
			const result = await toVoidResult(postAuthLogout({ client }), 'agent.auth.logout')
			if (result.isOk()) {
				setClientToken(client, undefined)
			}
			return result
		},
		/**
		 * The access token currently stored on this client, if any.
		 */
		get token(): string | undefined {
			return getClientToken(client)
		},
	}
}

export type AgentAuthResource = ReturnType<typeof createAgentAuthResource>
