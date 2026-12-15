import type { Client } from '../../../generated/client/types.gen'
import {
	deleteIntegrationsWoasi,
	getIntegrationsWoasi,
	getIntegrationsWoasiDeliveries,
	getIntegrationsWoasiDeliveriesById,
	postIntegrationsWoasi,
	postIntegrationsWoasiDeliveriesByIdReplay,
	postIntegrationsWoasiTest,
	postIntegrationsWoasiUpdate,
} from '../../../generated/sdk.gen'
import type {
	GetIntegrationsWoasiDeliveriesByIdResponse,
	GetIntegrationsWoasiDeliveriesData,
	GetIntegrationsWoasiDeliveriesResponse,
	GetIntegrationsWoasiResponse,
	PostIntegrationsWoasiData,
	PostIntegrationsWoasiDeliveriesByIdReplayData,
	PostIntegrationsWoasiDeliveriesByIdReplayResponse,
	PostIntegrationsWoasiTestData,
	PostIntegrationsWoasiTestResponse,
	PostIntegrationsWoasiUpdateData,
	PostIntegrationsWoasiUpdateResponse,
} from '../../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../../shared/result'

export type WoasiConnectBody = PostIntegrationsWoasiData['body']
export type WoasiDeliveriesQuery = GetIntegrationsWoasiDeliveriesData['query']
export type WoasiReplayDeliveryBody = PostIntegrationsWoasiDeliveriesByIdReplayData['body']
export type WoasiTestBody = PostIntegrationsWoasiTestData['body']
export type WoasiUpdateBody = PostIntegrationsWoasiUpdateData['body']

/**
 * WOASI integration: connection setup, settings, delivery history/replay and test messages.
 */
export function createWoasiIntegrationResource(client: Client) {
	return {
		/**
		 * Connect the WOASI integration with the supplied credentials.
		 */
		async connect(body: WoasiConnectBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postIntegrationsWoasi({ body, client }),
				'octoja.integrations.woasi.connect',
			)
		},
		/**
		 * Disconnect and remove the WOASI integration.
		 */
		async remove(): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteIntegrationsWoasi({ client }),
				'octoja.integrations.woasi.remove',
			)
		},
		/**
		 * Read the current WOASI integration settings.
		 */
		async settings(): Promise<OctojaResult<GetIntegrationsWoasiResponse>> {
			return toResult(getIntegrationsWoasi({ client }), 'octoja.integrations.woasi.settings')
		},
		/**
		 * Read a single WOASI delivery by `id`.
		 */
		async delivery(
			id: string,
		): Promise<OctojaResult<GetIntegrationsWoasiDeliveriesByIdResponse>> {
			return toResult(
				getIntegrationsWoasiDeliveriesById({ path: { id }, client }),
				'octoja.integrations.woasi.delivery',
			)
		},
		/**
		 * List WOASI delivery history.
		 */
		async deliveries(
			query?: WoasiDeliveriesQuery,
		): Promise<OctojaResult<GetIntegrationsWoasiDeliveriesResponse>> {
			return toResult(
				getIntegrationsWoasiDeliveries({ query, client }),
				'octoja.integrations.woasi.deliveries',
			)
		},
		/**
		 * Replay the WOASI delivery identified by `id`.
		 */
		async replayDelivery(
			id: string,
			body: WoasiReplayDeliveryBody,
		): Promise<OctojaResult<PostIntegrationsWoasiDeliveriesByIdReplayResponse>> {
			return toResult(
				postIntegrationsWoasiDeliveriesByIdReplay({ path: { id }, body, client }),
				'octoja.integrations.woasi.replayDelivery',
			)
		},
		/**
		 * Send a test message through the WOASI integration.
		 */
		async test(body: WoasiTestBody): Promise<OctojaResult<PostIntegrationsWoasiTestResponse>> {
			return toResult(
				postIntegrationsWoasiTest({ body, client }),
				'octoja.integrations.woasi.test',
			)
		},
		/**
		 * Update the WOASI integration.
		 */
		async update(
			body: WoasiUpdateBody,
		): Promise<OctojaResult<PostIntegrationsWoasiUpdateResponse>> {
			return toResult(
				postIntegrationsWoasiUpdate({ body, client }),
				'octoja.integrations.woasi.update',
			)
		},
	}
}

export type WoasiIntegrationResource = ReturnType<typeof createWoasiIntegrationResource>
