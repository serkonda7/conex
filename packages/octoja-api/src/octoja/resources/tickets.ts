import type { Client } from '../../generated/client/types.gen'
import {
	deleteTicketsById,
	getTickets,
	getTicketsById,
	getTicketsByIdAttachmentsByAttachmentid,
	postTickets,
	postTicketsBulkClose,
	postTicketsById,
	postTicketsByIdComments,
} from '../../generated/sdk.gen'
import type {
	GetTicketsByIdAttachmentsByAttachmentidResponse,
	GetTicketsByIdResponse,
	GetTicketsData,
	GetTicketsResponse,
	PostTicketsBulkCloseData,
	PostTicketsBulkCloseResponse,
	PostTicketsByIdCommentsData,
	PostTicketsByIdCommentsResponse,
	PostTicketsByIdData,
	PostTicketsByIdResponse,
	PostTicketsData,
	PostTicketsResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type TicketsListQuery = GetTicketsData['query']
export type CreateTicketBody = PostTicketsData['body']
export type UpdateTicketBody = PostTicketsByIdData['body']
export type AddTicketCommentBody = PostTicketsByIdCommentsData['body']
export type BulkCloseTicketsBody = PostTicketsBulkCloseData['body']

/**
 * Tickets: CRUD, comments, bulk close and attachment downloads.
 */
export function createTicketsResource(client: Client) {
	return {
		/**
		 * List tickets with optional filters and pagination.
		 */
		async list(query?: TicketsListQuery): Promise<OctojaResult<GetTicketsResponse>> {
			return toResult(getTickets({ query, client }), 'octoja.tickets.list')
		},
		/**
		 * Read the ticket identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetTicketsByIdResponse>> {
			return toResult(getTicketsById({ path: { id }, client }), 'octoja.tickets.get')
		},
		/**
		 * Create a new ticket.
		 */
		async create(body: CreateTicketBody): Promise<OctojaResult<PostTicketsResponse>> {
			return toResult(postTickets({ body, client }), 'octoja.tickets.create')
		},
		/**
		 * Update the ticket identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateTicketBody,
		): Promise<OctojaResult<PostTicketsByIdResponse>> {
			return toResult(
				postTicketsById({ path: { id }, body, client }),
				'octoja.tickets.update',
			)
		},
		/**
		 * Delete the ticket identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteTicketsById({ path: { id }, client }),
				'octoja.tickets.remove',
			)
		},
		/**
		 * Add a comment to the ticket identified by `id`.
		 */
		async addComment(
			id: string,
			body: AddTicketCommentBody,
		): Promise<OctojaResult<PostTicketsByIdCommentsResponse>> {
			return toResult(
				postTicketsByIdComments({ path: { id }, body, client }),
				'octoja.tickets.addComment',
			)
		},
		/**
		 * Close multiple tickets in bulk.
		 */
		async bulkClose(
			body: BulkCloseTicketsBody,
		): Promise<OctojaResult<PostTicketsBulkCloseResponse>> {
			return toResult(postTicketsBulkClose({ body, client }), 'octoja.tickets.bulkClose')
		},
		/**
		 * Download the attachment identified by `attachmentId` of the ticket `id`.
		 */
		async attachment(
			id: string,
			attachmentId: string,
		): Promise<OctojaResult<GetTicketsByIdAttachmentsByAttachmentidResponse>> {
			return toResult(
				getTicketsByIdAttachmentsByAttachmentid({
					path: { id, attachmentId },
					client,
				}),
				'octoja.tickets.attachment',
			)
		},
	}
}

export type TicketsResource = ReturnType<typeof createTicketsResource>
