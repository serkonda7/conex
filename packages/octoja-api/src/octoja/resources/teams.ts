import type { Client } from '../../generated/client/types.gen'
import {
	deleteTeamsChannelsById,
	getTeamsChannels,
	getTeamsChannelsById,
	getTeamsChannelsByIdDeliveries,
	postTeamsChannels,
	postTeamsChannelsById,
	postTeamsChannelsByIdTest,
	postTeamsChannelsDeliveriesByIdReplay,
} from '../../generated/sdk.gen'
import type {
	GetTeamsChannelsByIdDeliveriesData,
	GetTeamsChannelsByIdDeliveriesResponse,
	GetTeamsChannelsByIdResponse,
	GetTeamsChannelsResponse,
	PostTeamsChannelsByIdData,
	PostTeamsChannelsByIdResponse,
	PostTeamsChannelsByIdTestResponse,
	PostTeamsChannelsData,
	PostTeamsChannelsDeliveriesByIdReplayData,
	PostTeamsChannelsDeliveriesByIdReplayResponse,
	PostTeamsChannelsResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateTeamsChannelBody = PostTeamsChannelsData['body']
export type UpdateTeamsChannelBody = PostTeamsChannelsByIdData['body']
export type TeamsDeliveriesQuery = GetTeamsChannelsByIdDeliveriesData['query']
export type ReplayTeamsDeliveryBody = PostTeamsChannelsDeliveriesByIdReplayData['body']

/**
 * Microsoft Teams channels: CRUD, delivery history/replay and test messages.
 */
export function createTeamsResource(client: Client) {
	return {
		/**
		 * List all Teams channels.
		 */
		async list(): Promise<OctojaResult<GetTeamsChannelsResponse>> {
			return toResult(getTeamsChannels({ client }), 'octoja.teams.list')
		},
		/**
		 * Read the Teams channel identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetTeamsChannelsByIdResponse>> {
			return toResult(getTeamsChannelsById({ path: { id }, client }), 'octoja.teams.get')
		},
		/**
		 * Create a new Teams channel.
		 */
		async create(
			body: CreateTeamsChannelBody,
		): Promise<OctojaResult<PostTeamsChannelsResponse>> {
			return toResult(postTeamsChannels({ body, client }), 'octoja.teams.create')
		},
		/**
		 * Update the Teams channel identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateTeamsChannelBody,
		): Promise<OctojaResult<PostTeamsChannelsByIdResponse>> {
			return toResult(
				postTeamsChannelsById({ path: { id }, body, client }),
				'octoja.teams.update',
			)
		},
		/**
		 * Delete the Teams channel identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteTeamsChannelsById({ path: { id }, client }),
				'octoja.teams.remove',
			)
		},
		/**
		 * List the delivery history of the channel identified by `id`.
		 */
		async deliveries(
			id: string,
			query?: TeamsDeliveriesQuery,
		): Promise<OctojaResult<GetTeamsChannelsByIdDeliveriesResponse>> {
			return toResult(
				getTeamsChannelsByIdDeliveries({ path: { id }, query, client }),
				'octoja.teams.deliveries',
			)
		},
		/**
		 * Replay the delivery identified by `id`.
		 */
		async replayDelivery(
			id: string,
			body: ReplayTeamsDeliveryBody,
		): Promise<OctojaResult<PostTeamsChannelsDeliveriesByIdReplayResponse>> {
			return toResult(
				postTeamsChannelsDeliveriesByIdReplay({ path: { id }, body, client }),
				'octoja.teams.replayDelivery',
			)
		},
		/**
		 * Send a test message to the channel identified by `id`.
		 */
		async test(id: string): Promise<OctojaResult<PostTeamsChannelsByIdTestResponse>> {
			return toResult(
				postTeamsChannelsByIdTest({ path: { id }, client }),
				'octoja.teams.test',
			)
		},
	}
}

export type TeamsResource = ReturnType<typeof createTeamsResource>
