import type { Client } from '../../generated/client/types.gen'
import {
	getInstanceReferralLink,
	getInstanceSettings,
	getIp,
	postInstanceSettings,
	postInstanceSettingsTechnicianNamePreview,
} from '../../generated/sdk.gen'
import type {
	GetInstanceReferralLinkResponse,
	GetInstanceSettingsResponse,
	GetIpResponse,
	PostInstanceSettingsData,
	PostInstanceSettingsResponse,
	PostInstanceSettingsTechnicianNamePreviewData,
	PostInstanceSettingsTechnicianNamePreviewResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type UpdateInstanceSettingsBody = PostInstanceSettingsData['body']
export type TechnicianNamePreviewBody = PostInstanceSettingsTechnicianNamePreviewData['body']

/**
 * Instance-wide information and settings, the outbound IP address, the
 * referral link and technician-name preview rendering.
 */
export function createInstanceSettingsResource(client: Client) {
	return {
		/**
		 * Read the instance settings.
		 */
		async get(): Promise<OctojaResult<GetInstanceSettingsResponse>> {
			return toResult(getInstanceSettings({ client }), 'octoja.instanceSettings.get')
		},
		/**
		 * Update the instance settings.
		 */
		async update(
			body: UpdateInstanceSettingsBody,
		): Promise<OctojaResult<PostInstanceSettingsResponse>> {
			return toResult(
				postInstanceSettings({ body, client }),
				'octoja.instanceSettings.update',
			)
		},
		/**
		 * Read the outbound IP address of the instance.
		 */
		async ip(): Promise<OctojaResult<GetIpResponse>> {
			return toResult(getIp({ client }), 'octoja.instanceSettings.ip')
		},
		/**
		 * Read the instance's referral link.
		 */
		async referralLink(): Promise<OctojaResult<GetInstanceReferralLinkResponse>> {
			return toResult(
				getInstanceReferralLink({ client }),
				'octoja.instanceSettings.referralLink',
			)
		},
		/**
		 * Preview how a technician name will be rendered from the given input.
		 */
		async technicianNamePreview(
			body: TechnicianNamePreviewBody,
		): Promise<OctojaResult<PostInstanceSettingsTechnicianNamePreviewResponse>> {
			return toResult(
				postInstanceSettingsTechnicianNamePreview({ body, client }),
				'octoja.instanceSettings.technicianNamePreview',
			)
		},
	}
}

export type InstanceSettingsResource = ReturnType<typeof createInstanceSettingsResource>
