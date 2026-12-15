import type { Client } from '../../generated/client/types.gen'
import {
	deleteWebhooksById,
	getWebhooks,
	getWebhooksById,
	getWebhooksByIdDeliveries,
	getWebhooksByIdDeliveryHistogram,
	getWebhooksSamplePayloads,
	postWebhooks,
	postWebhooksById,
	postWebhooksByIdRotateSecret,
	postWebhooksByIdTest,
	postWebhooksDeliveriesByIdReplay,
} from '../../generated/sdk.gen'
import type {
	GetWebhooksByIdDeliveriesData,
	GetWebhooksByIdDeliveriesResponse,
	GetWebhooksByIdDeliveryHistogramResponse,
	GetWebhooksByIdResponse,
	GetWebhooksResponse,
	GetWebhooksSamplePayloadsResponse,
	PostWebhooksByIdData,
	PostWebhooksByIdResponse,
	PostWebhooksByIdRotateSecretData,
	PostWebhooksByIdRotateSecretResponse,
	PostWebhooksByIdTestResponse,
	PostWebhooksData,
	PostWebhooksDeliveriesByIdReplayData,
	PostWebhooksDeliveriesByIdReplayResponse,
	PostWebhooksResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateWebhookBody = PostWebhooksData['body']
export type UpdateWebhookBody = PostWebhooksByIdData['body']
export type WebhookDeliveriesQuery = GetWebhooksByIdDeliveriesData['query']
export type ReplayWebhookDeliveryBody = PostWebhooksDeliveriesByIdReplayData['body']
export type RotateWebhookSecretBody = PostWebhooksByIdRotateSecretData['body']

/**
 * Webhook subscriptions: CRUD, delivery history/replay, histogram, sample
 * payloads, secret rotation and test deliveries.
 */
export function createWebhooksResource(client: Client) {
	return {
		/**
		 * List all webhook subscriptions.
		 */
		async list(): Promise<OctojaResult<GetWebhooksResponse>> {
			return toResult(getWebhooks({ client }), 'octoja.webhooks.list')
		},
		/**
		 * Read the webhook subscription identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetWebhooksByIdResponse>> {
			return toResult(getWebhooksById({ path: { id }, client }), 'octoja.webhooks.get')
		},
		/**
		 * Create a new webhook subscription.
		 */
		async create(body: CreateWebhookBody): Promise<OctojaResult<PostWebhooksResponse>> {
			return toResult(postWebhooks({ body, client }), 'octoja.webhooks.create')
		},
		/**
		 * Update the webhook subscription identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateWebhookBody,
		): Promise<OctojaResult<PostWebhooksByIdResponse>> {
			return toResult(
				postWebhooksById({ path: { id }, body, client }),
				'octoja.webhooks.update',
			)
		},
		/**
		 * Delete the webhook subscription identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteWebhooksById({ path: { id }, client }),
				'octoja.webhooks.remove',
			)
		},
		/**
		 * Delivery histogram buckets for the webhook identified by `id`.
		 */
		async deliveryHistogram(
			id: string,
		): Promise<OctojaResult<GetWebhooksByIdDeliveryHistogramResponse>> {
			return toResult(
				getWebhooksByIdDeliveryHistogram({ path: { id }, client }),
				'octoja.webhooks.deliveryHistogram',
			)
		},
		/**
		 * Sample payloads for the available webhook event types.
		 */
		async samplePayloads(): Promise<OctojaResult<GetWebhooksSamplePayloadsResponse>> {
			return toResult(getWebhooksSamplePayloads({ client }), 'octoja.webhooks.samplePayloads')
		},
		/**
		 * List the delivery history of the webhook identified by `id`.
		 */
		async deliveries(
			id: string,
			query?: WebhookDeliveriesQuery,
		): Promise<OctojaResult<GetWebhooksByIdDeliveriesResponse>> {
			return toResult(
				getWebhooksByIdDeliveries({ path: { id }, query, client }),
				'octoja.webhooks.deliveries',
			)
		},
		/**
		 * Replay the delivery identified by `id`.
		 */
		async replayDelivery(
			id: string,
			body: ReplayWebhookDeliveryBody,
		): Promise<OctojaResult<PostWebhooksDeliveriesByIdReplayResponse>> {
			return toResult(
				postWebhooksDeliveriesByIdReplay({ path: { id }, body, client }),
				'octoja.webhooks.replayDelivery',
			)
		},
		/**
		 * Rotate the signing secret of the webhook identified by `id`.
		 */
		async rotateSecret(
			id: string,
			body: RotateWebhookSecretBody,
		): Promise<OctojaResult<PostWebhooksByIdRotateSecretResponse>> {
			return toResult(
				postWebhooksByIdRotateSecret({ path: { id }, body, client }),
				'octoja.webhooks.rotateSecret',
			)
		},
		/**
		 * Send a test delivery to the webhook identified by `id`.
		 */
		async test(id: string): Promise<OctojaResult<PostWebhooksByIdTestResponse>> {
			return toResult(postWebhooksByIdTest({ path: { id }, client }), 'octoja.webhooks.test')
		},
	}
}

export type WebhooksResource = ReturnType<typeof createWebhooksResource>
