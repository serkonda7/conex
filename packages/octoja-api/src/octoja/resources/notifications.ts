import type { Client } from '../../generated/client/types.gen'
import {
	deleteEmailRecipientsById,
	deleteMobilePushTokensByInstallationid,
	getEmailRecipients,
	getEmailRecipientsById,
	getEmailRecipientsByIdDeliveries,
	getMobilePushTokens,
	postEmailRecipients,
	postEmailRecipientsById,
	postEmailRecipientsByIdTest,
	postEmailRecipientsDeliveriesByIdReplay,
	postEmailSenderSettingsTest,
	postMobilePushTokens,
} from '../../generated/sdk.gen'
import type {
	GetEmailRecipientsByIdDeliveriesData,
	GetEmailRecipientsByIdDeliveriesResponse,
	GetEmailRecipientsByIdResponse,
	GetEmailRecipientsResponse,
	GetMobilePushTokensResponse,
	PostEmailRecipientsByIdData,
	PostEmailRecipientsByIdResponse,
	PostEmailRecipientsByIdTestResponse,
	PostEmailRecipientsData,
	PostEmailRecipientsDeliveriesByIdReplayData,
	PostEmailRecipientsDeliveriesByIdReplayResponse,
	PostEmailRecipientsResponse,
	PostEmailSenderSettingsTestData,
	PostEmailSenderSettingsTestResponse,
	PostMobilePushTokensData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateEmailRecipientBody = PostEmailRecipientsData['body']
export type UpdateEmailRecipientBody = PostEmailRecipientsByIdData['body']
export type EmailDeliveriesQuery = GetEmailRecipientsByIdDeliveriesData['query']
export type ReplayEmailDeliveryBody = PostEmailRecipientsDeliveriesByIdReplayData['body']
export type TestEmailSenderBody = PostEmailSenderSettingsTestData['body']
export type RegisterPushTokenBody = PostMobilePushTokensData['body']

/**
 * Email recipients (CRUD, delivery history/replay, test mail), sender settings
 * test and mobile push-token registration.
 */
export function createNotificationsResource(client: Client) {
	return {
		emailRecipients: {
			/**
			 * List all email recipients.
			 */
			async list(): Promise<OctojaResult<GetEmailRecipientsResponse>> {
				return toResult(
					getEmailRecipients({ client }),
					'octoja.notifications.emailRecipients.list',
				)
			},
			/**
			 * Read the email recipient identified by `id`.
			 */
			async get(id: string): Promise<OctojaResult<GetEmailRecipientsByIdResponse>> {
				return toResult(
					getEmailRecipientsById({ path: { id }, client }),
					'octoja.notifications.emailRecipients.get',
				)
			},
			/**
			 * Create a new email recipient.
			 */
			async create(
				body: CreateEmailRecipientBody,
			): Promise<OctojaResult<PostEmailRecipientsResponse>> {
				return toResult(
					postEmailRecipients({ body, client }),
					'octoja.notifications.emailRecipients.create',
				)
			},
			/**
			 * Update the email recipient identified by `id`.
			 */
			async update(
				id: string,
				body: UpdateEmailRecipientBody,
			): Promise<OctojaResult<PostEmailRecipientsByIdResponse>> {
				return toResult(
					postEmailRecipientsById({ path: { id }, body, client }),
					'octoja.notifications.emailRecipients.update',
				)
			},
			/**
			 * Delete the email recipient identified by `id`.
			 */
			async remove(id: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deleteEmailRecipientsById({ path: { id }, client }),
					'octoja.notifications.emailRecipients.remove',
				)
			},
			/**
			 * List the delivery history of the recipient identified by `id`.
			 */
			async deliveries(
				id: string,
				query?: EmailDeliveriesQuery,
			): Promise<OctojaResult<GetEmailRecipientsByIdDeliveriesResponse>> {
				return toResult(
					getEmailRecipientsByIdDeliveries({ path: { id }, query, client }),
					'octoja.notifications.emailRecipients.deliveries',
				)
			},
			/**
			 * Replay the delivery identified by `id`.
			 */
			async replayDelivery(
				id: string,
				body: ReplayEmailDeliveryBody,
			): Promise<OctojaResult<PostEmailRecipientsDeliveriesByIdReplayResponse>> {
				return toResult(
					postEmailRecipientsDeliveriesByIdReplay({ path: { id }, body, client }),
					'octoja.notifications.emailRecipients.replayDelivery',
				)
			},
			/**
			 * Send a test email to the recipient identified by `id`.
			 */
			async test(id: string): Promise<OctojaResult<PostEmailRecipientsByIdTestResponse>> {
				return toResult(
					postEmailRecipientsByIdTest({ path: { id }, client }),
					'octoja.notifications.emailRecipients.test',
				)
			},
		},
		sender: {
			/**
			 * Send a test mail using the email sender settings.
			 */
			async test(
				body: TestEmailSenderBody,
			): Promise<OctojaResult<PostEmailSenderSettingsTestResponse>> {
				return toResult(
					postEmailSenderSettingsTest({ body, client }),
					'octoja.notifications.sender.test',
				)
			},
		},
		pushTokens: {
			/**
			 * List registered mobile push tokens.
			 */
			async list(): Promise<OctojaResult<GetMobilePushTokensResponse>> {
				return toResult(
					getMobilePushTokens({ client }),
					'octoja.notifications.pushTokens.list',
				)
			},
			/**
			 * Register a mobile push token.
			 */
			async register(body: RegisterPushTokenBody): Promise<OctojaResult<void>> {
				return toVoidResult(
					postMobilePushTokens({ body, client }),
					'octoja.notifications.pushTokens.register',
				)
			},
			/**
			 * Remove the push token for the given installation.
			 */
			async remove(installationId: string): Promise<OctojaResult<void>> {
				return toVoidResult(
					deleteMobilePushTokensByInstallationid({
						path: { installationId },
						client,
					}),
					'octoja.notifications.pushTokens.remove',
				)
			},
		},
	}
}

export type NotificationsResource = ReturnType<typeof createNotificationsResource>
