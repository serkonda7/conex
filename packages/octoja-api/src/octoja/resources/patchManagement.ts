import type { Client } from '../../generated/client/types.gen'
import {
	deletePatchManagementBlockedUpdatesById,
	deletePatchManagementGlobalApprovalsByUpdateid,
	deletePatchManagementStandingSafeguardOverridesByUpdateid,
	deletePatchPoliciesById,
	getAssetsByAssetidPatchPolicies,
	getAssetsByAssetidPatchStatus,
	getPatchCycles,
	getPatchCyclesById,
	getPatchCyclesByIdDevices,
	getPatchCyclesByIdResults,
	getPatchCyclesByIdResultsFailures,
	getPatchCyclesByIdResultsFailuresDevices,
	getPatchCyclesByIdResultsSummary,
	getPatchCyclesOverview,
	getPatchManagementBlockedUpdates,
	getPatchManagementGlobalApprovals,
	getPatchManagementStandingSafeguardOverrides,
	getPatchManagementUpdateCatalog,
	getPatchManagementUpdateCatalogByUpdateid,
	getPatchManagementUpdateCatalogByUpdateidDevices,
	getPatchPolicies,
	getPatchPoliciesById,
	getPatchPoliciesTemplates,
	postPatchCyclesAdHoc,
	postPatchCyclesAdHocCandidates,
	postPatchCyclesByIdApprovals,
	postPatchCyclesByIdCancel,
	postPatchCyclesByIdReconcile,
	postPatchCyclesByIdSafeguardOverride,
	postPatchCyclesByIdSafeguardOverrideRevoke,
	postPatchCyclesEmergency,
	postPatchManagementBlockedUpdates,
	postPatchManagementGlobalApprovals,
	postPatchPolicies,
	postPatchPoliciesById,
	putPatchManagementStandingSafeguardOverrides,
} from '../../generated/sdk.gen'
import type {
	GetAssetsByAssetidPatchPoliciesResponse,
	GetAssetsByAssetidPatchStatusResponse,
	GetPatchCyclesByIdDevicesResponse,
	GetPatchCyclesByIdResponse,
	GetPatchCyclesByIdResultsFailuresDevicesData,
	GetPatchCyclesByIdResultsFailuresDevicesResponse,
	GetPatchCyclesByIdResultsFailuresResponse,
	GetPatchCyclesByIdResultsResponse,
	GetPatchCyclesByIdResultsSummaryResponse,
	GetPatchCyclesData,
	GetPatchCyclesOverviewResponse,
	GetPatchCyclesResponse,
	GetPatchManagementBlockedUpdatesResponse,
	GetPatchManagementGlobalApprovalsResponse,
	GetPatchManagementStandingSafeguardOverridesData,
	GetPatchManagementStandingSafeguardOverridesResponse,
	GetPatchManagementUpdateCatalogByUpdateidDevicesResponse,
	GetPatchManagementUpdateCatalogByUpdateidResponse,
	GetPatchManagementUpdateCatalogData,
	GetPatchManagementUpdateCatalogResponse,
	GetPatchPoliciesByIdResponse,
	GetPatchPoliciesData,
	GetPatchPoliciesResponse,
	GetPatchPoliciesTemplatesResponse,
	PostPatchCyclesAdHocCandidatesData,
	PostPatchCyclesAdHocCandidatesResponse,
	PostPatchCyclesAdHocData,
	PostPatchCyclesAdHocResponse,
	PostPatchCyclesByIdApprovalsData,
	PostPatchCyclesByIdApprovalsResponse,
	PostPatchCyclesByIdReconcileResponse,
	PostPatchCyclesByIdSafeguardOverrideData,
	PostPatchCyclesByIdSafeguardOverrideResponse,
	PostPatchCyclesByIdSafeguardOverrideRevokeData,
	PostPatchCyclesEmergencyData,
	PostPatchCyclesEmergencyResponse,
	PostPatchManagementBlockedUpdatesData,
	PostPatchManagementBlockedUpdatesResponse,
	PostPatchManagementGlobalApprovalsData,
	PostPatchManagementGlobalApprovalsResponse,
	PostPatchPoliciesByIdData,
	PostPatchPoliciesByIdResponse,
	PostPatchPoliciesData,
	PostPatchPoliciesResponse,
	PutPatchManagementStandingSafeguardOverridesData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type UpdateCatalogQuery = GetPatchManagementUpdateCatalogData['query']
export type PatchCyclesListQuery = GetPatchCyclesData['query']
export type CreateAdHocPatchCycleBody = PostPatchCyclesAdHocData['body']
export type CreateEmergencyPatchCycleBody = PostPatchCyclesEmergencyData['body']
export type AdHocPatchCandidatesBody = PostPatchCyclesAdHocCandidatesData['body']
export type UpdatePatchCycleApprovalsBody = PostPatchCyclesByIdApprovalsData['body']
export type ApproveUpdateGloballyBody = PostPatchManagementGlobalApprovalsData['body']
export type CreatePatchPolicyBody = PostPatchPoliciesData['body']
export type PatchPoliciesListQuery = GetPatchPoliciesData['query']
export type UpdatePatchPolicyBody = PostPatchPoliciesByIdData['body']
export type BlockUpdateBody = PostPatchManagementBlockedUpdatesData['body']
export type StandingSafeguardOverridesQuery =
	GetPatchManagementStandingSafeguardOverridesData['query']
export type SetStandingSafeguardOverrideBody =
	PutPatchManagementStandingSafeguardOverridesData['body']
export type OverridePatchCycleSafeguardsBody = PostPatchCyclesByIdSafeguardOverrideData['body']
export type RevokePatchCycleSafeguardsBody = PostPatchCyclesByIdSafeguardOverrideRevokeData['body']
export type PatchCycleFailedDevicesQuery = GetPatchCyclesByIdResultsFailuresDevicesData['query']

/**
 * Patch management: update catalog, patch cycles, patch policies, global
 * approvals, blocked updates and safeguard overrides.
 */
export function createPatchManagementResource(client: Client) {
	return {
		assets: {
			/**
			 * Patch status of the asset identified by `assetId`.
			 */
			async patchStatus(
				assetId: string,
			): Promise<OctojaResult<GetAssetsByAssetidPatchStatusResponse>> {
				return toResult(
					getAssetsByAssetidPatchStatus({ path: { assetId }, client }),
					'octoja.patchManagement.assets.patchStatus',
				)
			},
			/**
			 * Patch policies applied to the asset identified by `assetId`.
			 */
			async patchPolicies(
				assetId: string,
			): Promise<OctojaResult<GetAssetsByAssetidPatchPoliciesResponse>> {
				return toResult(
					getAssetsByAssetidPatchPolicies({ path: { assetId }, client }),
					'octoja.patchManagement.assets.patchPolicies',
				)
			},
		},
		catalog: {
			/**
			 * Search the update catalog.
			 */
			async list(
				query?: UpdateCatalogQuery,
			): Promise<OctojaResult<GetPatchManagementUpdateCatalogResponse>> {
				return toResult(
					getPatchManagementUpdateCatalog({ query, client }),
					'octoja.patchManagement.catalog.list',
				)
			},
			/**
			 * Read a single update-catalog entry by `updateId`.
			 */
			async get(
				updateId: string,
			): Promise<OctojaResult<GetPatchManagementUpdateCatalogByUpdateidResponse>> {
				return toResult(
					getPatchManagementUpdateCatalogByUpdateid({ path: { updateId }, client }),
					'octoja.patchManagement.catalog.get',
				)
			},
			/**
			 * Devices affected by the update identified by `updateId`.
			 */
			async devices(
				updateId: string,
			): Promise<OctojaResult<GetPatchManagementUpdateCatalogByUpdateidDevicesResponse>> {
				return toResult(
					getPatchManagementUpdateCatalogByUpdateidDevices({
						path: { updateId },
						client,
					}),
					'octoja.patchManagement.catalog.devices',
				)
			},
		},
		cycles: {
			/**
			 * List patch cycles.
			 */
			async list(
				query?: PatchCyclesListQuery,
			): Promise<OctojaResult<GetPatchCyclesResponse>> {
				return toResult(
					getPatchCycles({ query, client }),
					'octoja.patchManagement.cycles.list',
				)
			},
			/**
			 * Read the patch cycle identified by `id`.
			 */
			async get(id: string): Promise<OctojaResult<GetPatchCyclesByIdResponse>> {
				return toResult(
					getPatchCyclesById({ path: { id }, client }),
					'octoja.patchManagement.cycles.get',
				)
			},
			/**
			 * Aggregated overview of patch cycles.
			 */
			async overview(): Promise<OctojaResult<GetPatchCyclesOverviewResponse>> {
				return toResult(
					getPatchCyclesOverview({ client }),
					'octoja.patchManagement.cycles.overview',
				)
			},
			/**
			 * Devices of the patch cycle identified by `id`.
			 */
			async devices(id: string): Promise<OctojaResult<GetPatchCyclesByIdDevicesResponse>> {
				return toResult(
					getPatchCyclesByIdDevices({ path: { id }, client }),
					'octoja.patchManagement.cycles.devices',
				)
			},
			/**
			 * Results of the patch cycle identified by `id`.
			 */
			async results(id: string): Promise<OctojaResult<GetPatchCyclesByIdResultsResponse>> {
				return toResult(
					getPatchCyclesByIdResults({ path: { id }, client }),
					'octoja.patchManagement.cycles.results',
				)
			},
			/**
			 * Summary of the results of the patch cycle identified by `id`.
			 */
			async resultsSummary(
				id: string,
			): Promise<OctojaResult<GetPatchCyclesByIdResultsSummaryResponse>> {
				return toResult(
					getPatchCyclesByIdResultsSummary({ path: { id }, client }),
					'octoja.patchManagement.cycles.resultsSummary',
				)
			},
			/**
			 * Failed updates of the patch cycle identified by `id`, grouped by failure.
			 */
			async resultsFailures(
				id: string,
			): Promise<OctojaResult<GetPatchCyclesByIdResultsFailuresResponse>> {
				return toResult(
					getPatchCyclesByIdResultsFailures({ path: { id }, client }),
					'octoja.patchManagement.cycles.resultsFailures',
				)
			},
			/**
			 * Devices that failed in the patch cycle identified by `id`, optionally filtered by failure `key`.
			 */
			async resultsFailedDevices(
				id: string,
				query?: PatchCycleFailedDevicesQuery,
			): Promise<OctojaResult<GetPatchCyclesByIdResultsFailuresDevicesResponse>> {
				return toResult(
					getPatchCyclesByIdResultsFailuresDevices({ path: { id }, query, client }),
					'octoja.patchManagement.cycles.resultsFailedDevices',
				)
			},
			/**
			 * Create an ad-hoc patch cycle.
			 */
			async adHoc(
				body: CreateAdHocPatchCycleBody,
			): Promise<OctojaResult<PostPatchCyclesAdHocResponse>> {
				return toResult(
					postPatchCyclesAdHoc({ body, client }),
					'octoja.patchManagement.cycles.adHoc',
				)
			},
			/**
			 * Create emergency patch cycles.
			 */
			async emergency(
				body: CreateEmergencyPatchCycleBody,
			): Promise<OctojaResult<PostPatchCyclesEmergencyResponse>> {
				return toResult(
					postPatchCyclesEmergency({ body, client }),
					'octoja.patchManagement.cycles.emergency',
				)
			},
			/**
			 * Compute candidate updates for an ad-hoc patch cycle.
			 */
			async adHocCandidates(
				body: AdHocPatchCandidatesBody,
			): Promise<OctojaResult<PostPatchCyclesAdHocCandidatesResponse>> {
				return toResult(
					postPatchCyclesAdHocCandidates({ body, client }),
					'octoja.patchManagement.cycles.adHocCandidates',
				)
			},
			/**
			 * Cancel the patch cycle identified by `id`.
			 */
			async cancel(id: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					postPatchCyclesByIdCancel({ path: { id }, client }),
					'octoja.patchManagement.cycles.cancel',
				)
			},
			/**
			 * Reconcile the patch cycle identified by `id`.
			 */
			async reconcile(
				id: string,
			): Promise<OctojaResult<PostPatchCyclesByIdReconcileResponse>> {
				return toResult(
					postPatchCyclesByIdReconcile({ path: { id }, client }),
					'octoja.patchManagement.cycles.reconcile',
				)
			},
			/**
			 * Update the approvals of the patch cycle identified by `id`.
			 */
			async updateApprovals(
				id: string,
				body: UpdatePatchCycleApprovalsBody,
			): Promise<OctojaResult<PostPatchCyclesByIdApprovalsResponse>> {
				return toResult(
					postPatchCyclesByIdApprovals({ path: { id }, body, client }),
					'octoja.patchManagement.cycles.updateApprovals',
				)
			},
			/**
			 * Override safeguards for the patch cycle identified by `id`.
			 */
			async safeguardOverride(
				id: string,
				body: OverridePatchCycleSafeguardsBody,
			): Promise<OctojaResult<PostPatchCyclesByIdSafeguardOverrideResponse>> {
				return toResult(
					postPatchCyclesByIdSafeguardOverride({ path: { id }, body, client }),
					'octoja.patchManagement.cycles.safeguardOverride',
				)
			},
			/**
			 * Revoke a safeguard override for the patch cycle identified by `id`.
			 */
			async revokeSafeguardOverride(
				id: string,
				body: RevokePatchCycleSafeguardsBody,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					postPatchCyclesByIdSafeguardOverrideRevoke({
						path: { id },
						body,
						client,
					}),
					'octoja.patchManagement.cycles.revokeSafeguardOverride',
				)
			},
		},
		approvals: {
			/**
			 * Globally approve an update.
			 */
			async approve(
				body: ApproveUpdateGloballyBody,
			): Promise<OctojaResult<PostPatchManagementGlobalApprovalsResponse>> {
				return toResult(
					postPatchManagementGlobalApprovals({ body, client }),
					'octoja.patchManagement.approvals.approve',
				)
			},
			/**
			 * List global update approvals.
			 */
			async list(): Promise<OctojaResult<GetPatchManagementGlobalApprovalsResponse>> {
				return toResult(
					getPatchManagementGlobalApprovals({ client }),
					'octoja.patchManagement.approvals.list',
				)
			},
			/**
			 * Remove the global approval for the update identified by `updateId`.
			 */
			async remove(updateId: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deletePatchManagementGlobalApprovalsByUpdateid({
						path: { updateId },
						client,
					}),
					'octoja.patchManagement.approvals.remove',
				)
			},
		},
		policies: {
			/**
			 * List patch policies.
			 */
			async list(
				query?: PatchPoliciesListQuery,
			): Promise<OctojaResult<GetPatchPoliciesResponse>> {
				return toResult(
					getPatchPolicies({ query, client }),
					'octoja.patchManagement.policies.list',
				)
			},
			/**
			 * Read the patch policy identified by `id`.
			 */
			async get(id: string): Promise<OctojaResult<GetPatchPoliciesByIdResponse>> {
				return toResult(
					getPatchPoliciesById({ path: { id }, client }),
					'octoja.patchManagement.policies.get',
				)
			},
			/**
			 * Create a patch policy.
			 */
			async create(
				body: CreatePatchPolicyBody,
			): Promise<OctojaResult<PostPatchPoliciesResponse>> {
				return toResult(
					postPatchPolicies({ body, client }),
					'octoja.patchManagement.policies.create',
				)
			},
			/**
			 * Update the patch policy identified by `id`.
			 */
			async update(
				id: string,
				body: UpdatePatchPolicyBody,
			): Promise<OctojaResult<PostPatchPoliciesByIdResponse>> {
				return toResult(
					postPatchPoliciesById({ path: { id }, body, client }),
					'octoja.patchManagement.policies.update',
				)
			},
			/**
			 * Delete the patch policy identified by `id`.
			 */
			async remove(id: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deletePatchPoliciesById({ path: { id }, client }),
					'octoja.patchManagement.policies.remove',
				)
			},
			/**
			 * Available patch-policy templates.
			 */
			async templates(): Promise<OctojaResult<GetPatchPoliciesTemplatesResponse>> {
				return toResult(
					getPatchPoliciesTemplates({ client }),
					'octoja.patchManagement.policies.templates',
				)
			},
		},
		blockedUpdates: {
			/**
			 * List globally blocked updates.
			 */
			async list(): Promise<OctojaResult<GetPatchManagementBlockedUpdatesResponse>> {
				return toResult(
					getPatchManagementBlockedUpdates({ client }),
					'octoja.patchManagement.blockedUpdates.list',
				)
			},
			/**
			 * Block an update globally.
			 */
			async create(
				body: BlockUpdateBody,
			): Promise<OctojaResult<PostPatchManagementBlockedUpdatesResponse>> {
				return toResult(
					postPatchManagementBlockedUpdates({ body, client }),
					'octoja.patchManagement.blockedUpdates.create',
				)
			},
			/**
			 * Unblock the blocked update identified by `id`.
			 */
			async remove(id: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deletePatchManagementBlockedUpdatesById({ path: { id }, client }),
					'octoja.patchManagement.blockedUpdates.remove',
				)
			},
		},
		safeguardOverrides: {
			/**
			 * List standing safeguard overrides.
			 */
			async list(
				query?: StandingSafeguardOverridesQuery,
			): Promise<OctojaResult<GetPatchManagementStandingSafeguardOverridesResponse>> {
				return toResult(
					getPatchManagementStandingSafeguardOverrides({ query, client }),
					'octoja.patchManagement.safeguardOverrides.list',
				)
			},
			/**
			 * Set a standing safeguard override.
			 */
			async set(body: SetStandingSafeguardOverrideBody): Promise<OctojaResult<void>> {
				return toVoidResult(
					putPatchManagementStandingSafeguardOverrides({ body, client }),
					'octoja.patchManagement.safeguardOverrides.set',
				)
			},
			/**
			 * Remove the standing safeguard override for the update identified by `updateId`.
			 */
			async remove(updateId: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deletePatchManagementStandingSafeguardOverridesByUpdateid({
						path: { updateId },
						client,
					}),
					'octoja.patchManagement.safeguardOverrides.remove',
				)
			},
		},
	}
}

export type PatchManagementResource = ReturnType<typeof createPatchManagementResource>
