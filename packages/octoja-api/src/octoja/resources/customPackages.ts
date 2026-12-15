import type { Client } from '../../generated/client/types.gen'
import {
	deleteCustomPackagesById,
	deleteCustomPackagesByIdVersionsByVersionid,
	deleteCustomPackagesByIdVersionsByVersionidCompanionFilesByFileid,
	getCustomPackages,
	getCustomPackagesById,
	getCustomPackagesByIdVersionsByVersionid,
	getCustomPackagesByIdVersionsByVersionidParameterSchema,
	getFeedsChocoPackageByPackageidByVersion,
	getFeedsChocoV2,
	patchCustomPackagesById,
	patchCustomPackagesByIdVersionsByVersionid,
	postCustomPackages,
	postCustomPackagesByIdVersions,
	postCustomPackagesByIdVersionsByVersionidArtifactsUploadComplete,
	postCustomPackagesByIdVersionsByVersionidArtifactsUploadInit,
	postCustomPackagesByIdVersionsByVersionidCompanionFilesByFileidUploadComplete,
	postCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInit,
	postCustomPackagesByIdVersionsByVersionidPublish,
} from '../../generated/sdk.gen'
import type {
	GetCustomPackagesByIdResponse,
	GetCustomPackagesByIdVersionsByVersionidParameterSchemaResponse,
	GetCustomPackagesByIdVersionsByVersionidResponse,
	GetCustomPackagesResponse,
	GetFeedsChocoPackageByPackageidByVersionResponse,
	GetFeedsChocoV2Response,
	PatchCustomPackagesByIdData,
	PatchCustomPackagesByIdVersionsByVersionidData,
	PostCustomPackagesByIdVersionsByVersionidArtifactsUploadCompleteData,
	PostCustomPackagesByIdVersionsByVersionidArtifactsUploadInitData,
	PostCustomPackagesByIdVersionsByVersionidArtifactsUploadInitResponse,
	PostCustomPackagesByIdVersionsByVersionidCompanionFilesByFileidUploadCompleteData,
	PostCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInitData,
	PostCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInitResponse,
	PostCustomPackagesByIdVersionsByVersionidPublishResponse,
	PostCustomPackagesByIdVersionsData,
	PostCustomPackagesByIdVersionsResponse,
	PostCustomPackagesData,
	PostCustomPackagesResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateCustomPackageBody = PostCustomPackagesData['body']
export type UpdateCustomPackageBody = PatchCustomPackagesByIdData['body']
export type CreateCustomPackageVersionBody = PostCustomPackagesByIdVersionsData['body']
export type UpdateCustomPackageVersionBody = PatchCustomPackagesByIdVersionsByVersionidData['body']
export type InitArtifactUploadBody =
	PostCustomPackagesByIdVersionsByVersionidArtifactsUploadInitData['body']
export type CompleteArtifactUploadBody =
	PostCustomPackagesByIdVersionsByVersionidArtifactsUploadCompleteData['body']
export type InitCompanionFileUploadBody =
	PostCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInitData['body']
export type CompleteCompanionFileUploadBody =
	PostCustomPackagesByIdVersionsByVersionidCompanionFilesByFileidUploadCompleteData['body']

/**
 * Custom packages: package and version CRUD, artifact and companion-file
 * uploads, publishing and the Chocolatey feed.
 */
export function createCustomPackagesResource(client: Client) {
	return {
		/**
		 * List custom packages.
		 */
		async list(): Promise<OctojaResult<GetCustomPackagesResponse>> {
			return toResult(getCustomPackages({ client }), 'octoja.customPackages.list')
		},
		/**
		 * Read the custom package identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetCustomPackagesByIdResponse>> {
			return toResult(
				getCustomPackagesById({ path: { id }, client }),
				'octoja.customPackages.get',
			)
		},
		/**
		 * Create a custom package.
		 */
		async create(
			body: CreateCustomPackageBody,
		): Promise<OctojaResult<PostCustomPackagesResponse>> {
			return toResult(postCustomPackages({ body, client }), 'octoja.customPackages.create')
		},
		/**
		 * Update the custom package identified by `id`.
		 */
		async update(id: string, body: UpdateCustomPackageBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				patchCustomPackagesById({ path: { id }, body, client }),
				'octoja.customPackages.update',
			)
		},
		/**
		 * Delete the custom package identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomPackagesById({ path: { id }, client }),
				'octoja.customPackages.remove',
			)
		},
		versions: {
			/**
			 * Create a new version of the custom package identified by `id`.
			 */
			async create(
				id: string,
				body: CreateCustomPackageVersionBody,
			): Promise<OctojaResult<PostCustomPackagesByIdVersionsResponse>> {
				return toResult(
					postCustomPackagesByIdVersions({ path: { id }, body, client }),
					'octoja.customPackages.versions.create',
				)
			},
			/**
			 * Read version `versionId` of the custom package identified by `id`.
			 */
			async get(
				id: string,
				versionId: string,
			): Promise<OctojaResult<GetCustomPackagesByIdVersionsByVersionidResponse>> {
				return toResult(
					getCustomPackagesByIdVersionsByVersionid({
						path: { id, versionId },
						client,
					}),
					'octoja.customPackages.versions.get',
				)
			},
			/**
			 * Update version `versionId` of the custom package identified by `id`.
			 */
			async update(
				id: string,
				versionId: string,
				body: UpdateCustomPackageVersionBody,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					patchCustomPackagesByIdVersionsByVersionid({
						path: { id, versionId },
						body,
						client,
					}),
					'octoja.customPackages.versions.update',
				)
			},
			/**
			 * Delete version `versionId` of the custom package identified by `id`.
			 */
			async remove(id: string, versionId: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deleteCustomPackagesByIdVersionsByVersionid({
						path: { id, versionId },
						client,
					}),
					'octoja.customPackages.versions.remove',
				)
			},
			/**
			 * Parameter schema of version `versionId` of the custom package `id`.
			 */
			async parameterSchema(
				id: string,
				versionId: string,
			): Promise<
				OctojaResult<GetCustomPackagesByIdVersionsByVersionidParameterSchemaResponse>
			> {
				return toResult(
					getCustomPackagesByIdVersionsByVersionidParameterSchema({
						path: { id, versionId },
						client,
					}),
					'octoja.customPackages.versions.parameterSchema',
				)
			},
			/**
			 * Publish version `versionId` of the custom package identified by `id`.
			 */
			async publish(
				id: string,
				versionId: string,
			): Promise<OctojaResult<PostCustomPackagesByIdVersionsByVersionidPublishResponse>> {
				return toResult(
					postCustomPackagesByIdVersionsByVersionidPublish({
						path: { id, versionId },
						client,
					}),
					'octoja.customPackages.versions.publish',
				)
			},
		},
		artifacts: {
			/**
			 * Initialize an artifact upload for version `versionId` of package `id`.
			 */
			async uploadInit(
				id: string,
				versionId: string,
				body: InitArtifactUploadBody,
			): Promise<
				OctojaResult<PostCustomPackagesByIdVersionsByVersionidArtifactsUploadInitResponse>
			> {
				return toResult(
					postCustomPackagesByIdVersionsByVersionidArtifactsUploadInit({
						path: { id, versionId },
						body,
						client,
					}),
					'octoja.customPackages.artifacts.uploadInit',
				)
			},
			/**
			 * Complete an artifact upload for version `versionId` of package `id`.
			 */
			async uploadComplete(
				id: string,
				versionId: string,
				body: CompleteArtifactUploadBody,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					postCustomPackagesByIdVersionsByVersionidArtifactsUploadComplete({
						path: { id, versionId },
						body,
						client,
					}),
					'octoja.customPackages.artifacts.uploadComplete',
				)
			},
		},
		companionFiles: {
			/**
			 * Initialize a companion-file upload for version `versionId` of package `id`.
			 */
			async uploadInit(
				id: string,
				versionId: string,
				body: InitCompanionFileUploadBody,
			): Promise<
				OctojaResult<PostCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInitResponse>
			> {
				return toResult(
					postCustomPackagesByIdVersionsByVersionidCompanionFilesUploadInit({
						path: { id, versionId },
						body,
						client,
					}),
					'octoja.customPackages.companionFiles.uploadInit',
				)
			},
			/**
			 * Complete a companion-file upload for file `fileId` of version `versionId`.
			 */
			async uploadComplete(
				id: string,
				versionId: string,
				fileId: string,
				body: CompleteCompanionFileUploadBody,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					postCustomPackagesByIdVersionsByVersionidCompanionFilesByFileidUploadComplete({
						path: { id, versionId, fileId },
						body,
						client,
					}),
					'octoja.customPackages.companionFiles.uploadComplete',
				)
			},
			/**
			 * Delete companion file `fileId` of version `versionId` of package `id`.
			 */
			async remove(
				id: string,
				versionId: string,
				fileId: string,
			): Promise<OctojaResult<void>> {
				return toVoidResult(
					deleteCustomPackagesByIdVersionsByVersionidCompanionFilesByFileid({
						path: { id, versionId, fileId },
						client,
					}),
					'octoja.customPackages.companionFiles.remove',
				)
			},
		},
		choco: {
			/**
			 * Read a Chocolatey package by `packageId` and `version`.
			 */
			async getPackage(
				packageId: string,
				version: string,
			): Promise<OctojaResult<GetFeedsChocoPackageByPackageidByVersionResponse>> {
				return toResult(
					getFeedsChocoPackageByPackageidByVersion({
						path: { packageId, version },
						client,
					}),
					'octoja.customPackages.choco.getPackage',
				)
			},
			/**
			 * The Chocolatey v2 feed endpoint.
			 */
			async feed(): Promise<OctojaResult<GetFeedsChocoV2Response>> {
				return toResult(getFeedsChocoV2({ client }), 'octoja.customPackages.choco.feed')
			},
		},
	}
}

export type CustomPackagesResource = ReturnType<typeof createCustomPackagesResource>
