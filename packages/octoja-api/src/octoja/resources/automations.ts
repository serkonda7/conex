import type { Client } from '../../generated/client/types.gen'
import {
	deleteAutomationsById,
	getAssetsByAssetidAutomationAssignments,
	getAutomations,
	getAutomationsById,
	getAutomationsByIdConfigPackages,
	getAutomationsByIdRuns,
	getAutomationsRunsByAssetByAssetid,
	getAutomationsRunsByRunid,
	getAutomationsTemplates,
	patchAssetsByAssetidAutomationAssignmentsByAutomationidDisabled,
	postAutomations,
	postAutomationsBulkRun,
	postAutomationsById,
	postAutomationsByIdRun,
	postAutomationsRunsByRunidCancel,
} from '../../generated/sdk.gen'
import type {
	GetAssetsByAssetidAutomationAssignmentsResponse,
	GetAutomationsByIdConfigPackagesResponse,
	GetAutomationsByIdResponse,
	GetAutomationsByIdRunsData,
	GetAutomationsByIdRunsResponse,
	GetAutomationsData,
	GetAutomationsResponse,
	GetAutomationsRunsByAssetByAssetidData,
	GetAutomationsRunsByAssetByAssetidResponse,
	GetAutomationsRunsByRunidResponse,
	GetAutomationsTemplatesResponse,
	PatchAssetsByAssetidAutomationAssignmentsByAutomationidDisabledData,
	PatchAssetsByAssetidAutomationAssignmentsByAutomationidDisabledResponse,
	PostAutomationsBulkRunData,
	PostAutomationsBulkRunResponse,
	PostAutomationsByIdData,
	PostAutomationsByIdResponse,
	PostAutomationsByIdRunData,
	PostAutomationsByIdRunResponse,
	PostAutomationsData,
	PostAutomationsResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type BulkRunAutomationBody = PostAutomationsBulkRunData['body']
export type CreateAutomationBody = PostAutomationsData['body']
export type AutomationsListQuery = GetAutomationsData['query']
export type UpdateAutomationBody = PostAutomationsByIdData['body']
export type AutomationRunsByAssetQuery = GetAutomationsRunsByAssetByAssetidData['query']
export type AutomationRunsQuery = GetAutomationsByIdRunsData['query']
export type RunAutomationNowBody = PostAutomationsByIdRunData['body']
export type ToggleAutomationAssignmentDisabledBody =
	PatchAssetsByAssetidAutomationAssignmentsByAutomationidDisabledData['body']

/**
 * Automations: CRUD, templates, bulk/manual runs, run history and
 * per-asset automation assignments.
 */
export function createAutomationsResource(client: Client) {
	return {
		/**
		 * Run multiple automations in bulk.
		 */
		async bulkRun(
			body: BulkRunAutomationBody,
		): Promise<OctojaResult<PostAutomationsBulkRunResponse>> {
			return toResult(postAutomationsBulkRun({ body, client }), 'octoja.automations.bulkRun')
		},
		/**
		 * Cancel the automation run identified by `runId`.
		 */
		async cancelRun(runId: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				postAutomationsRunsByRunidCancel({ path: { runId }, client }),
				'octoja.automations.cancelRun',
			)
		},
		/**
		 * Create a new automation.
		 */
		async create(body: CreateAutomationBody): Promise<OctojaResult<PostAutomationsResponse>> {
			return toResult(postAutomations({ body, client }), 'octoja.automations.create')
		},
		/**
		 * List automations, optionally filtered by a `search` term.
		 */
		async list(query?: AutomationsListQuery): Promise<OctojaResult<GetAutomationsResponse>> {
			return toResult(getAutomations({ query, client }), 'octoja.automations.list')
		},
		/**
		 * Delete the automation identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteAutomationsById({ path: { id }, client }),
				'octoja.automations.remove',
			)
		},
		/**
		 * Read the automation identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetAutomationsByIdResponse>> {
			return toResult(getAutomationsById({ path: { id }, client }), 'octoja.automations.get')
		},
		/**
		 * Update the automation identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateAutomationBody,
		): Promise<OctojaResult<PostAutomationsByIdResponse>> {
			return toResult(
				postAutomationsById({ path: { id }, body, client }),
				'octoja.automations.update',
			)
		},
		/**
		 * Automation assignments of asset `assetId`.
		 */
		async assetAssignments(
			assetId: string,
		): Promise<OctojaResult<GetAssetsByAssetidAutomationAssignmentsResponse>> {
			return toResult(
				getAssetsByAssetidAutomationAssignments({ path: { assetId }, client }),
				'octoja.automations.assetAssignments',
			)
		},
		/**
		 * Paginated automation runs for asset `assetId`.
		 */
		async runsByAsset(
			assetId: string,
			query?: AutomationRunsByAssetQuery,
		): Promise<OctojaResult<GetAutomationsRunsByAssetByAssetidResponse>> {
			return toResult(
				getAutomationsRunsByAssetByAssetid({ path: { assetId }, query, client }),
				'octoja.automations.runsByAsset',
			)
		},
		/**
		 * Configuration packages referenced by automation `id`.
		 */
		async configPackages(
			id: string,
		): Promise<OctojaResult<GetAutomationsByIdConfigPackagesResponse>> {
			return toResult(
				getAutomationsByIdConfigPackages({ path: { id }, client }),
				'octoja.automations.configPackages',
			)
		},
		/**
		 * Read a single automation run by `runId`.
		 */
		async getRun(runId: string): Promise<OctojaResult<GetAutomationsRunsByRunidResponse>> {
			return toResult(
				getAutomationsRunsByRunid({ path: { runId }, client }),
				'octoja.automations.getRun',
			)
		},
		/**
		 * Paginated run history of automation `id`.
		 */
		async runs(
			id: string,
			query?: AutomationRunsQuery,
		): Promise<OctojaResult<GetAutomationsByIdRunsResponse>> {
			return toResult(
				getAutomationsByIdRuns({ path: { id }, query, client }),
				'octoja.automations.runs',
			)
		},
		/**
		 * Available automation templates.
		 */
		async templates(): Promise<OctojaResult<GetAutomationsTemplatesResponse>> {
			return toResult(getAutomationsTemplates({ client }), 'octoja.automations.templates')
		},
		/**
		 * Run automation `id` immediately.
		 */
		async run(
			id: string,
			body: RunAutomationNowBody,
		): Promise<OctojaResult<PostAutomationsByIdRunResponse>> {
			return toResult(
				postAutomationsByIdRun({ path: { id }, body, client }),
				'octoja.automations.run',
			)
		},
		/**
		 * Enable or disable an automation assignment on an asset.
		 */
		async setAssignmentDisabled(
			assetId: string,
			automationId: string,
			body: ToggleAutomationAssignmentDisabledBody,
		): Promise<
			OctojaResult<PatchAssetsByAssetidAutomationAssignmentsByAutomationidDisabledResponse>
		> {
			return toResult(
				patchAssetsByAssetidAutomationAssignmentsByAutomationidDisabled({
					path: { assetId, automationId },
					body,
					client,
				}),
				'octoja.automations.setAssignmentDisabled',
			)
		},
	}
}

export type AutomationsResource = ReturnType<typeof createAutomationsResource>
