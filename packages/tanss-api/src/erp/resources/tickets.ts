import type { Client } from '../../generated/client/types.gen'
import {
	getApiErpV1TicketsStatus,
	getApiErpV1TicketsTypes,
	postApiErpV1Tickets,
	postApiErpV1TicketsTicketIdUpload,
} from '../../generated/sdk.gen'
import type {
	GetApiErpV1TicketsStatusResponse,
	GetApiErpV1TicketsTypesResponse,
	PostApiErpV1TicketsData,
	PostApiErpV1TicketsResponse,
	PostApiErpV1TicketsTicketIdUploadData,
	PostApiErpV1TicketsTicketIdUploadResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'
import {
	type TicketUploadInput,
	type TicketUploadOptions,
	toTicketUploadBody,
} from '../../shared/upload'

export type {
	TicketUploadFile,
	TicketUploadInput,
	TicketUploadOptions,
} from '../../shared/upload'

export type CreateErpTicketBody = PostApiErpV1TicketsData['body']
export type UploadTicketFileBody = NonNullable<PostApiErpV1TicketsTicketIdUploadData['body']>

/**
 * Tickets as seen by ERP integrations: create tickets, resolve status/type
 * mappings, and upload documents or images into a ticket.
 */
export function createTicketsResource(client: Client) {
	return {
		/**
		 * Create a new ticket in the database.
		 */
		async create(body: CreateErpTicketBody): Promise<TanssResult<PostApiErpV1TicketsResponse>> {
			return toResult(postApiErpV1Tickets({ body, client }), 'erp.tickets.create')
		},
		/**
		 * List all ticket states configured in TANSS (for status mapping).
		 */
		async statuses(): Promise<TanssResult<GetApiErpV1TicketsStatusResponse>> {
			return toResult(getApiErpV1TicketsStatus({ client }), 'erp.tickets.statuses')
		},
		/**
		 * List all active ticket types configured in TANSS.
		 */
		async types(): Promise<TanssResult<GetApiErpV1TicketsTypesResponse>> {
			return toResult(getApiErpV1TicketsTypes({ client }), 'erp.tickets.types')
		},
		/**
		 * Upload one or more documents or images into the given ticket.
		 *
		 * Accepts plain `Blob`/`File`s, `{ file, description }` entries, or a
		 * raw `{ files, descriptions?, internal? }` body. With several files,
		 * one `descriptions` part per file is sent (empty where none is given)
		 * since TANSS answers `400` otherwise.
		 *
		 * ```ts
		 * await erp.tickets.upload(42, [{ file: pdf, description: 'Invoice' }, screenshot])
		 * ```
		 */
		async upload(
			ticketId: number,
			files: TicketUploadInput | UploadTicketFileBody,
			options: TicketUploadOptions = {},
		): Promise<TanssResult<PostApiErpV1TicketsTicketIdUploadResponse>> {
			return toResult(
				postApiErpV1TicketsTicketIdUpload({
					path: { ticketId },
					body: toTicketUploadBody(files, options),
					client,
				}),
				'erp.tickets.upload',
			)
		},
	}
}

export type TicketsResource = ReturnType<typeof createTicketsResource>
