import type { Client } from '../../generated/client/types.gen'
import {
	deleteConfigPackagesById,
	getConfigPackages,
	getConfigPackagesById,
	getConfigPackagesByIdActiveAlarmCounts,
	getConfigPackagesByIdAutomationOptions,
	getConfigPackagesByIdAutomations,
	getConfigPackagesByIdCheckOverrides,
	getConfigPackagesTemplates,
	postConfigPackages,
	postConfigPackagesById,
	postConfigPackagesByIdChecksByCheckconfigidRevertOverrides,
	postConfigPackagesByIdDeleteWithAppRemoval,
	postConfigPackagesByIdPreviewAppRemoval,
	postConfigPackagesPreviewAssignmentSummary,
} from '../../generated/sdk.gen'
import type {
	GetConfigPackagesByIdActiveAlarmCountsResponse,
	GetConfigPackagesByIdAutomationOptionsResponse,
	GetConfigPackagesByIdAutomationsResponse,
	GetConfigPackagesByIdCheckOverridesResponse,
	GetConfigPackagesByIdResponse,
	GetConfigPackagesData,
	GetConfigPackagesResponse,
	GetConfigPackagesTemplatesResponse,
	PostConfigPackagesByIdChecksByCheckconfigidRevertOverridesResponse,
	PostConfigPackagesByIdData,
	PostConfigPackagesByIdDeleteWithAppRemovalData,
	PostConfigPackagesByIdPreviewAppRemovalData,
	PostConfigPackagesByIdPreviewAppRemovalResponse,
	PostConfigPackagesByIdResponse,
	PostConfigPackagesData,
	PostConfigPackagesPreviewAssignmentSummaryData,
	PostConfigPackagesPreviewAssignmentSummaryResponse,
	PostConfigPackagesResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type ConfigPackagesListQuery = GetConfigPackagesData['query']
export type CreateConfigPackageBody = PostConfigPackagesData['body']
export type UpdateConfigPackageBody = PostConfigPackagesByIdData['body']
export type PreviewAssignmentSummaryBody = PostConfigPackagesPreviewAssignmentSummaryData['body']
export type PreviewConfigPackageAppRemovalBody = PostConfigPackagesByIdPreviewAppRemovalData['body']
export type RemoveConfigPackageWithAppRemovalBody =
	PostConfigPackagesByIdDeleteWithAppRemovalData['body']

/**
 * Configuration packages: CRUD, templates, automation/check lookups,
 * assignment previews and deletion with app removal.
 */
export function createConfigPackagesResource(client: Client) {
	return {
		/**
		 * Create a new configuration package.
		 */
		async create(
			body: CreateConfigPackageBody,
		): Promise<OctojaResult<PostConfigPackagesResponse>> {
			return toResult(postConfigPackages({ body, client }), 'octoja.configPackages.create')
		},
		/**
		 * List configuration packages, optionally filtered by type and search term.
		 */
		async list(
			query?: ConfigPackagesListQuery,
		): Promise<OctojaResult<GetConfigPackagesResponse>> {
			return toResult(getConfigPackages({ query, client }), 'octoja.configPackages.list')
		},
		/**
		 * Delete the configuration package identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteConfigPackagesById({ path: { id }, client }),
				'octoja.configPackages.remove',
			)
		},
		/**
		 * Read the configuration package identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetConfigPackagesByIdResponse>> {
			return toResult(
				getConfigPackagesById({ path: { id }, client }),
				'octoja.configPackages.get',
			)
		},
		/**
		 * Update the configuration package identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateConfigPackageBody,
		): Promise<OctojaResult<PostConfigPackagesByIdResponse>> {
			return toResult(
				postConfigPackagesById({ path: { id }, body, client }),
				'octoja.configPackages.update',
			)
		},
		/**
		 * Active alarm counts per check for configuration package `id`.
		 */
		async activeAlarmCounts(
			id: string,
		): Promise<OctojaResult<GetConfigPackagesByIdActiveAlarmCountsResponse>> {
			return toResult(
				getConfigPackagesByIdActiveAlarmCounts({ path: { id }, client }),
				'octoja.configPackages.activeAlarmCounts',
			)
		},
		/**
		 * Automation options available to configuration package `id`.
		 */
		async automationOptions(
			id: string,
		): Promise<OctojaResult<GetConfigPackagesByIdAutomationOptionsResponse>> {
			return toResult(
				getConfigPackagesByIdAutomationOptions({ path: { id }, client }),
				'octoja.configPackages.automationOptions',
			)
		},
		/**
		 * Automations attached to configuration package `id`.
		 */
		async automations(
			id: string,
		): Promise<OctojaResult<GetConfigPackagesByIdAutomationsResponse>> {
			return toResult(
				getConfigPackagesByIdAutomations({ path: { id }, client }),
				'octoja.configPackages.automations',
			)
		},
		/**
		 * Check overrides configured for configuration package `id`.
		 */
		async checkOverrides(
			id: string,
		): Promise<OctojaResult<GetConfigPackagesByIdCheckOverridesResponse>> {
			return toResult(
				getConfigPackagesByIdCheckOverrides({ path: { id }, client }),
				'octoja.configPackages.checkOverrides',
			)
		},
		/**
		 * Available configuration package templates.
		 */
		async templates(): Promise<OctojaResult<GetConfigPackagesTemplatesResponse>> {
			return toResult(
				getConfigPackagesTemplates({ client }),
				'octoja.configPackages.templates',
			)
		},
		/**
		 * Preview the assignment summary for a set of devices.
		 */
		async previewAssignmentSummary(
			body: PreviewAssignmentSummaryBody,
		): Promise<OctojaResult<PostConfigPackagesPreviewAssignmentSummaryResponse>> {
			return toResult(
				postConfigPackagesPreviewAssignmentSummary({ body, client }),
				'octoja.configPackages.previewAssignmentSummary',
			)
		},
		/**
		 * Revert check overrides for check `checkConfigId` in package `id`.
		 */
		async revertOverrides(
			id: string,
			checkConfigId: string,
		): Promise<
			OctojaResult<PostConfigPackagesByIdChecksByCheckconfigidRevertOverridesResponse>
		> {
			return toResult(
				postConfigPackagesByIdChecksByCheckconfigidRevertOverrides({
					path: { id, checkConfigId },
					client,
				}),
				'octoja.configPackages.revertOverrides',
			)
		},
		/**
		 * Preview which apps would be uninstalled when deleting config package `id`.
		 */
		async previewAppRemoval(
			id: string,
			body: PreviewConfigPackageAppRemovalBody,
		): Promise<OctojaResult<PostConfigPackagesByIdPreviewAppRemovalResponse>> {
			return toResult(
				postConfigPackagesByIdPreviewAppRemoval({ path: { id }, body, client }),
				'octoja.configPackages.previewAppRemoval',
			)
		},
		/**
		 * Delete config package `id` and uninstall the apps it deployed.
		 */
		async removeWithAppRemoval(
			id: string,
			body: RemoveConfigPackageWithAppRemovalBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postConfigPackagesByIdDeleteWithAppRemoval({ path: { id }, body, client }),
				'octoja.configPackages.removeWithAppRemoval',
			)
		},
	}
}

export type ConfigPackagesResource = ReturnType<typeof createConfigPackagesResource>
