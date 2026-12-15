import type { Client } from '../../generated/client/types.gen'
import {
	deleteMonitoringCheckRepositoriesById,
	getMonitoringCheckRepositories,
	getMonitoringCheckRepositoriesByIdChecksByCheckid,
	postMonitoringCheckRepositories,
	postMonitoringCheckRepositoriesById,
	postMonitoringCheckRepositoriesByIdSync,
	postMonitoringCheckRepositoriesCheckConnection,
} from '../../generated/sdk.gen'
import type {
	GetMonitoringCheckRepositoriesByIdChecksByCheckidResponse,
	GetMonitoringCheckRepositoriesResponse,
	PostMonitoringCheckRepositoriesByIdData,
	PostMonitoringCheckRepositoriesByIdResponse,
	PostMonitoringCheckRepositoriesCheckConnectionData,
	PostMonitoringCheckRepositoriesCheckConnectionResponse,
	PostMonitoringCheckRepositoriesData,
	PostMonitoringCheckRepositoriesResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CheckRepositoryConnectionBody =
	PostMonitoringCheckRepositoriesCheckConnectionData['body']
export type CreateMonitoringCheckRepositoryBody = PostMonitoringCheckRepositoriesData['body']
export type UpdateMonitoringCheckRepositoryBody = PostMonitoringCheckRepositoriesByIdData['body']

/**
 * Monitoring checks: repositories, connection checks, single-check lookup
 * and repository synchronization.
 */
export function createMonitoringChecksResource(client: Client) {
	return {
		/**
		 * Test the connection settings of a monitoring check repository.
		 */
		async checkConnection(
			body: CheckRepositoryConnectionBody,
		): Promise<OctojaResult<PostMonitoringCheckRepositoriesCheckConnectionResponse>> {
			return toResult(
				postMonitoringCheckRepositoriesCheckConnection({ body, client }),
				'octoja.monitoringChecks.checkConnection',
			)
		},
		/**
		 * Create a new monitoring check repository.
		 */
		async create(
			body: CreateMonitoringCheckRepositoryBody,
		): Promise<OctojaResult<PostMonitoringCheckRepositoriesResponse>> {
			return toResult(
				postMonitoringCheckRepositories({ body, client }),
				'octoja.monitoringChecks.create',
			)
		},
		/**
		 * List monitoring check repositories.
		 */
		async list(): Promise<OctojaResult<GetMonitoringCheckRepositoriesResponse>> {
			return toResult(
				getMonitoringCheckRepositories({ client }),
				'octoja.monitoringChecks.list',
			)
		},
		/**
		 * Delete the monitoring check repository identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteMonitoringCheckRepositoriesById({ path: { id }, client }),
				'octoja.monitoringChecks.remove',
			)
		},
		/**
		 * Update the monitoring check repository identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateMonitoringCheckRepositoryBody,
		): Promise<OctojaResult<PostMonitoringCheckRepositoriesByIdResponse>> {
			return toResult(
				postMonitoringCheckRepositoriesById({ path: { id }, body, client }),
				'octoja.monitoringChecks.update',
			)
		},
		/**
		 * Read check `checkId` from repository `id`.
		 */
		async check(
			id: string,
			checkId: string,
		): Promise<OctojaResult<GetMonitoringCheckRepositoriesByIdChecksByCheckidResponse>> {
			return toResult(
				getMonitoringCheckRepositoriesByIdChecksByCheckid({
					path: { id, checkId },
					client,
				}),
				'octoja.monitoringChecks.check',
			)
		},
		/**
		 * Synchronize the checks of repository `id`.
		 */
		async syncNow(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				postMonitoringCheckRepositoriesByIdSync({ path: { id }, client }),
				'octoja.monitoringChecks.syncNow',
			)
		},
	}
}

export type MonitoringChecksResource = ReturnType<typeof createMonitoringChecksResource>
