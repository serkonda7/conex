import type { Client } from '../../generated/client/types.gen'
import {
	deleteMdmAppleDepByCustomerid,
	deleteMdmAppleDepProfilesByProfileid,
	deleteMdmApplePushCertificateByCustomerid,
	deleteMdmAppleVppByCustomerid,
	getMdmAppleDepConnection,
	getMdmAppleDepDevices,
	getMdmAppleDepProfiles,
	getMdmAppleVppApps,
	getMdmAssistedEnrollmentByAssetidByAttemptid,
	getMdmDevicesByAssetid,
	getMdmDevicesByAssetidCommands,
	getMdmDevicesByAssetidCommandsByCommandidWipePin,
	getMdmDevicesByAssetidManagedApps,
	getMdmPolicyFields,
	getMdmStatus,
	postMdmAppleDepDevicesAssign,
	postMdmAppleDepProfile,
	postMdmAppleDepPublicKey,
	postMdmAppleDepSync,
	postMdmAppleDepToken,
	postMdmApplePushCertificate,
	postMdmApplePushCertificateRequest,
	postMdmAppleVpp,
	postMdmAppleVppSync,
	postMdmAssistedEnrollmentByAssetidByAttemptidCancel,
	postMdmAssistedEnrollmentByAssetidByAttemptidProfile,
	postMdmDevicesByAssetidCommands,
	postMdmDevicesByAssetidCommandsByCommandidCancel,
	postMdmDevicesByAssetidManagedAppsReclaimLicense,
	postMdmDevicesByAssetidManagedAppsUninstall,
	postMdmDevicesByAssetidReplacementProfile,
	postMdmDevicesByAssetidWipe,
	postMdmEnrollments,
} from '../../generated/sdk.gen'
import type {
	GetMdmAppleDepConnectionData,
	GetMdmAppleDepConnectionResponse,
	GetMdmAppleDepDevicesResponse,
	GetMdmAppleDepProfilesResponse,
	GetMdmAppleVppAppsData,
	GetMdmAppleVppAppsResponse,
	GetMdmAssistedEnrollmentByAssetidByAttemptidResponse,
	GetMdmDevicesByAssetidCommandsByCommandidWipePinResponse,
	GetMdmDevicesByAssetidCommandsData,
	GetMdmDevicesByAssetidCommandsResponse,
	GetMdmDevicesByAssetidManagedAppsResponse,
	GetMdmDevicesByAssetidResponse,
	GetMdmPolicyFieldsResponse,
	GetMdmStatusResponse,
	PostMdmAppleDepDevicesAssignData,
	PostMdmAppleDepProfileData,
	PostMdmAppleDepPublicKeyData,
	PostMdmAppleDepPublicKeyResponse,
	PostMdmAppleDepSyncData,
	PostMdmAppleDepSyncResponse,
	PostMdmAppleDepTokenData,
	PostMdmApplePushCertificateData,
	PostMdmApplePushCertificateRequestData,
	PostMdmApplePushCertificateRequestResponse,
	PostMdmAppleVppData,
	PostMdmAppleVppResponse,
	PostMdmAppleVppSyncData,
	PostMdmAppleVppSyncResponse,
	PostMdmAssistedEnrollmentByAssetidByAttemptidCancelData,
	PostMdmAssistedEnrollmentByAssetidByAttemptidProfileData,
	PostMdmAssistedEnrollmentByAssetidByAttemptidProfileResponse,
	PostMdmDevicesByAssetidCommandsByCommandidCancelResponse,
	PostMdmDevicesByAssetidCommandsData,
	PostMdmDevicesByAssetidCommandsResponse,
	PostMdmDevicesByAssetidManagedAppsReclaimLicenseResponse,
	PostMdmDevicesByAssetidManagedAppsUninstallData,
	PostMdmDevicesByAssetidManagedAppsUninstallResponse,
	PostMdmDevicesByAssetidReplacementProfileData,
	PostMdmDevicesByAssetidReplacementProfileResponse,
	PostMdmDevicesByAssetidWipeData,
	PostMdmDevicesByAssetidWipeResponse,
	PostMdmEnrollmentsData,
	PostMdmEnrollmentsResponse,
} from '../../generated/types.gen'
import { ensureData, ensureSuccess } from '../../shared/errors'

export type CreateMdmEnrollmentBody = PostMdmEnrollmentsData['body']
export type MdmCommandHistoryQuery = GetMdmDevicesByAssetidCommandsData['query']
export type SendMdmCommandBody = PostMdmDevicesByAssetidCommandsData['body']
export type WipeMdmDeviceBody = PostMdmDevicesByAssetidWipeData['body']
export type CreateMdmReplacementProfileBody = PostMdmDevicesByAssetidReplacementProfileData['body']
export type MdmManagedAppActionBody = PostMdmDevicesByAssetidManagedAppsUninstallData['body']
export type DownloadAssistedMdmEnrollmentBody =
	PostMdmAssistedEnrollmentByAssetidByAttemptidProfileData['body']
export type CancelAssistedMdmEnrollmentBody =
	PostMdmAssistedEnrollmentByAssetidByAttemptidCancelData['body']
export type CreatePushCertificateRequestBody = PostMdmApplePushCertificateRequestData['body']
export type UploadPushCertificateBody = PostMdmApplePushCertificateData['body']
export type DepCustomerQuery = GetMdmAppleDepConnectionData['query']
export type CreateDepPublicKeyBody = PostMdmAppleDepPublicKeyData['body']
export type UploadDepTokenBody = PostMdmAppleDepTokenData['body']
export type AssignDepDevicesBody = PostMdmAppleDepDevicesAssignData['body']
export type SyncDepDevicesBody = PostMdmAppleDepSyncData['body']
export type SaveDepProfileBody = PostMdmAppleDepProfileData['body']
export type UploadVppTokenBody = PostMdmAppleVppData['body']
export type VppCustomerQuery = GetMdmAppleVppAppsData['query']
export type SyncVppAppsBody = PostMdmAppleVppSyncData['body']

/**
 * Mobile device management (Apple MDM): status, enrollments, device commands,
 * managed apps, assisted enrollment, APNs push certificates, DEP (Apple
 * Business Manager) and VPP.
 */
export function createMdmResource(client: Client) {
	return {
		/**
		 * Read the MDM feature status of this instance (e.g. vendor certificate availability).
		 */
		async status(): Promise<GetMdmStatusResponse> {
			return ensureData(await getMdmStatus({ client }), 'octoja.mdm.status')
		},
		/**
		 * List the MDM policy fields available for config packages.
		 */
		async policyFields(): Promise<GetMdmPolicyFieldsResponse> {
			return ensureData(await getMdmPolicyFields({ client }), 'octoja.mdm.policyFields')
		},
		/**
		 * Create an MDM enrollment (e.g. an enrollment profile for a customer).
		 */
		async createEnrollment(body: CreateMdmEnrollmentBody): Promise<PostMdmEnrollmentsResponse> {
			return ensureData(
				await postMdmEnrollments({ body, client }),
				'octoja.mdm.createEnrollment',
			)
		},
		devices: {
			/**
			 * Read the MDM state of the device `assetId`.
			 */
			async get(assetId: string): Promise<GetMdmDevicesByAssetidResponse> {
				return ensureData(
					await getMdmDevicesByAssetid({ path: { assetId }, client }),
					'octoja.mdm.devices.get',
				)
			},
			/**
			 * List the MDM command history of device `assetId`.
			 */
			async commands(
				assetId: string,
				query?: MdmCommandHistoryQuery,
			): Promise<GetMdmDevicesByAssetidCommandsResponse> {
				return ensureData(
					await getMdmDevicesByAssetidCommands({ path: { assetId }, query, client }),
					'octoja.mdm.devices.commands',
				)
			},
			/**
			 * Send an MDM command to device `assetId`.
			 */
			async sendCommand(
				assetId: string,
				body: SendMdmCommandBody,
			): Promise<PostMdmDevicesByAssetidCommandsResponse> {
				return ensureData(
					await postMdmDevicesByAssetidCommands({ path: { assetId }, body, client }),
					'octoja.mdm.devices.sendCommand',
				)
			},
			/**
			 * Cancel the pending MDM command `commandId` of device `assetId`.
			 */
			async cancelCommand(
				assetId: string,
				commandId: string,
			): Promise<PostMdmDevicesByAssetidCommandsByCommandidCancelResponse> {
				return ensureData(
					await postMdmDevicesByAssetidCommandsByCommandidCancel({
						path: { assetId, commandId },
						client,
					}),
					'octoja.mdm.devices.cancelCommand',
				)
			},
			/**
			 * Read the unlock PIN of the wipe command `commandId` sent to device `assetId`.
			 */
			async wipePin(
				assetId: string,
				commandId: string,
			): Promise<GetMdmDevicesByAssetidCommandsByCommandidWipePinResponse> {
				return ensureData(
					await getMdmDevicesByAssetidCommandsByCommandidWipePin({
						path: { assetId, commandId },
						client,
					}),
					'octoja.mdm.devices.wipePin',
				)
			},
			/**
			 * Wipe device `assetId` (requires explicit confirmation in the body).
			 */
			async wipe(
				assetId: string,
				body: WipeMdmDeviceBody,
			): Promise<PostMdmDevicesByAssetidWipeResponse> {
				return ensureData(
					await postMdmDevicesByAssetidWipe({ path: { assetId }, body, client }),
					'octoja.mdm.devices.wipe',
				)
			},
			/**
			 * Download a replacement enrollment profile for device `assetId`.
			 */
			async replacementProfile(
				assetId: string,
				body: CreateMdmReplacementProfileBody,
			): Promise<PostMdmDevicesByAssetidReplacementProfileResponse> {
				return ensureData(
					await postMdmDevicesByAssetidReplacementProfile({
						path: { assetId },
						body,
						client,
					}),
					'octoja.mdm.devices.replacementProfile',
				)
			},
			/**
			 * List the MDM-managed apps installed on device `assetId`.
			 */
			async managedApps(assetId: string): Promise<GetMdmDevicesByAssetidManagedAppsResponse> {
				return ensureData(
					await getMdmDevicesByAssetidManagedApps({ path: { assetId }, client }),
					'octoja.mdm.devices.managedApps',
				)
			},
			/**
			 * Uninstall a managed app from device `assetId`.
			 */
			async uninstallApp(
				assetId: string,
				body: MdmManagedAppActionBody,
			): Promise<PostMdmDevicesByAssetidManagedAppsUninstallResponse> {
				return ensureData(
					await postMdmDevicesByAssetidManagedAppsUninstall({
						path: { assetId },
						body,
						client,
					}),
					'octoja.mdm.devices.uninstallApp',
				)
			},
			/**
			 * Reclaim the VPP license of a managed app on device `assetId`.
			 */
			async reclaimAppLicense(
				assetId: string,
				body: MdmManagedAppActionBody,
			): Promise<PostMdmDevicesByAssetidManagedAppsReclaimLicenseResponse> {
				return ensureData(
					await postMdmDevicesByAssetidManagedAppsReclaimLicense({
						path: { assetId },
						body,
						client,
					}),
					'octoja.mdm.devices.reclaimAppLicense',
				)
			},
		},
		assistedEnrollment: {
			/**
			 * Read the assisted enrollment attempt `attemptId` of device `assetId`.
			 */
			async get(
				assetId: string,
				attemptId: string,
			): Promise<GetMdmAssistedEnrollmentByAssetidByAttemptidResponse> {
				return ensureData(
					await getMdmAssistedEnrollmentByAssetidByAttemptid({
						path: { assetId, attemptId },
						client,
					}),
					'octoja.mdm.assistedEnrollment.get',
				)
			},
			/**
			 * Download the enrollment profile for assisted enrollment attempt `attemptId` of device `assetId`.
			 */
			async profile(
				assetId: string,
				attemptId: string,
				body: DownloadAssistedMdmEnrollmentBody,
			): Promise<PostMdmAssistedEnrollmentByAssetidByAttemptidProfileResponse> {
				return ensureData(
					await postMdmAssistedEnrollmentByAssetidByAttemptidProfile({
						path: { assetId, attemptId },
						body,
						client,
					}),
					'octoja.mdm.assistedEnrollment.profile',
				)
			},
			/**
			 * Cancel the assisted enrollment attempt `attemptId` of device `assetId`.
			 */
			async cancel(
				assetId: string,
				attemptId: string,
				body: CancelAssistedMdmEnrollmentBody,
			): Promise<void> {
				ensureSuccess(
					await postMdmAssistedEnrollmentByAssetidByAttemptidCancel({
						path: { assetId, attemptId },
						body,
						client,
					}),
					'octoja.mdm.assistedEnrollment.cancel',
				)
			},
		},
		pushCertificate: {
			/**
			 * Create a certificate signing request for an Apple push certificate (APNs).
			 */
			async request(
				body: CreatePushCertificateRequestBody,
			): Promise<PostMdmApplePushCertificateRequestResponse> {
				return ensureData(
					await postMdmApplePushCertificateRequest({ body, client }),
					'octoja.mdm.pushCertificate.request',
				)
			},
			/**
			 * Upload the Apple push certificate (APNs) issued by Apple.
			 */
			async upload(body: UploadPushCertificateBody): Promise<void> {
				ensureSuccess(
					await postMdmApplePushCertificate({ body, client }),
					'octoja.mdm.pushCertificate.upload',
				)
			},
			/**
			 * Remove the Apple push certificate of customer `customerId`.
			 */
			async remove(customerId: string): Promise<void> {
				ensureSuccess(
					await deleteMdmApplePushCertificateByCustomerid({
						path: { customerId },
						client,
					}),
					'octoja.mdm.pushCertificate.remove',
				)
			},
		},
		dep: {
			/**
			 * Read the Apple Business Manager (DEP) connection, optionally for one customer.
			 */
			async connection(query?: DepCustomerQuery): Promise<GetMdmAppleDepConnectionResponse> {
				return ensureData(
					await getMdmAppleDepConnection({ query, client }),
					'octoja.mdm.dep.connection',
				)
			},
			/**
			 * Create the public key to upload to Apple Business Manager when requesting a DEP token.
			 */
			async createPublicKey(
				body: CreateDepPublicKeyBody,
			): Promise<PostMdmAppleDepPublicKeyResponse> {
				return ensureData(
					await postMdmAppleDepPublicKey({ body, client }),
					'octoja.mdm.dep.createPublicKey',
				)
			},
			/**
			 * Upload the DEP server token downloaded from Apple Business Manager.
			 */
			async uploadToken(body: UploadDepTokenBody): Promise<void> {
				ensureSuccess(
					await postMdmAppleDepToken({ body, client }),
					'octoja.mdm.dep.uploadToken',
				)
			},
			/**
			 * Remove the DEP connection of customer `customerId`.
			 */
			async remove(customerId: string): Promise<void> {
				ensureSuccess(
					await deleteMdmAppleDepByCustomerid({ path: { customerId }, client }),
					'octoja.mdm.dep.remove',
				)
			},
			/**
			 * List devices assigned via DEP, optionally for one customer.
			 */
			async devices(query?: DepCustomerQuery): Promise<GetMdmAppleDepDevicesResponse> {
				return ensureData(
					await getMdmAppleDepDevices({ query, client }),
					'octoja.mdm.dep.devices',
				)
			},
			/**
			 * Assign DEP devices to an enrollment profile.
			 */
			async assignDevices(body: AssignDepDevicesBody): Promise<void> {
				ensureSuccess(
					await postMdmAppleDepDevicesAssign({ body, client }),
					'octoja.mdm.dep.assignDevices',
				)
			},
			/**
			 * Sync devices from Apple Business Manager.
			 */
			async sync(body: SyncDepDevicesBody): Promise<PostMdmAppleDepSyncResponse> {
				return ensureData(
					await postMdmAppleDepSync({ body, client }),
					'octoja.mdm.dep.sync',
				)
			},
			/**
			 * List DEP enrollment profiles, optionally for one customer.
			 */
			async profiles(query?: DepCustomerQuery): Promise<GetMdmAppleDepProfilesResponse> {
				return ensureData(
					await getMdmAppleDepProfiles({ query, client }),
					'octoja.mdm.dep.profiles',
				)
			},
			/**
			 * Create or update a DEP enrollment profile.
			 */
			async saveProfile(body: SaveDepProfileBody): Promise<void> {
				ensureSuccess(
					await postMdmAppleDepProfile({ body, client }),
					'octoja.mdm.dep.saveProfile',
				)
			},
			/**
			 * Delete the DEP enrollment profile `profileId`.
			 */
			async removeProfile(profileId: string): Promise<void> {
				ensureSuccess(
					await deleteMdmAppleDepProfilesByProfileid({ path: { profileId }, client }),
					'octoja.mdm.dep.removeProfile',
				)
			},
		},
		vpp: {
			/**
			 * Upload an Apple Volume Purchase Program (VPP) content token.
			 */
			async upload(body: UploadVppTokenBody): Promise<PostMdmAppleVppResponse> {
				return ensureData(await postMdmAppleVpp({ body, client }), 'octoja.mdm.vpp.upload')
			},
			/**
			 * Remove the VPP token of customer `customerId`.
			 */
			async remove(customerId: string): Promise<void> {
				ensureSuccess(
					await deleteMdmAppleVppByCustomerid({ path: { customerId }, client }),
					'octoja.mdm.vpp.remove',
				)
			},
			/**
			 * List apps licensed via VPP, optionally for one customer.
			 */
			async apps(query?: VppCustomerQuery): Promise<GetMdmAppleVppAppsResponse> {
				return ensureData(
					await getMdmAppleVppApps({ query, client }),
					'octoja.mdm.vpp.apps',
				)
			},
			/**
			 * Sync licensed apps from Apple VPP.
			 */
			async sync(body: SyncVppAppsBody): Promise<PostMdmAppleVppSyncResponse> {
				return ensureData(
					await postMdmAppleVppSync({ body, client }),
					'octoja.mdm.vpp.sync',
				)
			},
		},
	}
}

export type MdmResource = ReturnType<typeof createMdmResource>
