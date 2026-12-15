import type { Client } from '../../generated/client/types.gen'
import {
	deleteAgentsEnrollmentTokensById,
	getAgentsEnrollmentTokens,
	getAgentsInstallerInfo,
	getAgentsInstallerInfoDownload,
	getAgentsQuickSupportDownload,
	postAgentsEnrollmentTokens,
} from '../../generated/sdk.gen'
import type {
	GetAgentsEnrollmentTokensResponse,
	GetAgentsInstallerInfoDownloadData,
	GetAgentsInstallerInfoDownloadResponse,
	GetAgentsInstallerInfoResponse,
	GetAgentsQuickSupportDownloadData,
	GetAgentsQuickSupportDownloadResponse,
	PostAgentsEnrollmentTokensData,
	PostAgentsEnrollmentTokensResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateEnrollmentTokenBody = PostAgentsEnrollmentTokensData['body']
export type InstallerDownloadQuery = GetAgentsInstallerInfoDownloadData['query']
export type QuickSupportDownloadQuery = GetAgentsQuickSupportDownloadData['query']

/**
 * Agent enrollment tokens, installer information and Quick Support download.
 */
export function createAgentsResource(client: Client) {
	return {
		enrollmentTokens: {
			/**
			 * List all agent enrollment tokens.
			 */
			async list(): Promise<OctojaResult<GetAgentsEnrollmentTokensResponse>> {
				return toResult(
					getAgentsEnrollmentTokens({ client }),
					'octoja.agents.enrollmentTokens.list',
				)
			},
			/**
			 * Create a new agent enrollment token.
			 */
			async create(
				body: CreateEnrollmentTokenBody,
			): Promise<OctojaResult<PostAgentsEnrollmentTokensResponse>> {
				return toResult(
					postAgentsEnrollmentTokens({ body, client }),
					'octoja.agents.enrollmentTokens.create',
				)
			},
			/**
			 * Delete the enrollment token identified by `id`.
			 */
			async remove(id: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deleteAgentsEnrollmentTokensById({ path: { id }, client }),
					'octoja.agents.enrollmentTokens.remove',
				)
			},
		},
		/**
		 * Read the available agent installer information.
		 */
		async installerInfo(): Promise<OctojaResult<GetAgentsInstallerInfoResponse>> {
			return toResult(getAgentsInstallerInfo({ client }), 'octoja.agents.installerInfo')
		},
		/**
		 * Download the agent installer.
		 */
		async installerDownload(
			query?: InstallerDownloadQuery,
		): Promise<OctojaResult<GetAgentsInstallerInfoDownloadResponse>> {
			return toResult(
				getAgentsInstallerInfoDownload({ query, client }),
				'octoja.agents.installerDownload',
			)
		},
		/**
		 * Download the Quick Support package.
		 */
		async quickSupportDownload(
			query?: QuickSupportDownloadQuery,
		): Promise<OctojaResult<GetAgentsQuickSupportDownloadResponse>> {
			return toResult(
				getAgentsQuickSupportDownload({ query, client }),
				'octoja.agents.quickSupportDownload',
			)
		},
	}
}

export type AgentsResource = ReturnType<typeof createAgentsResource>
