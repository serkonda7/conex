import type { Client } from '../../generated/client/types.gen'
import {
	getApiV1TicketsTicketId,
	getApiV1TicketsTicketIdDocuments,
	getApiV1TicketsTicketIdDocumentsDocumentId,
	getApiV1TicketsTicketIdScreenshots,
	getApiV1TicketsTicketIdScreenshotsImageId,
	postApiV1Tickets,
	postApiV1TicketsTicketIdUpload,
	putApiV1Tickets,
} from '../../generated/sdk.gen'
import type {
	GetApiV1TicketsTicketIdDocumentsDocumentIdResponse,
	GetApiV1TicketsTicketIdDocumentsResponse,
	GetApiV1TicketsTicketIdResponse,
	GetApiV1TicketsTicketIdScreenshotsImageIdResponse,
	GetApiV1TicketsTicketIdScreenshotsResponse,
	PostApiV1TicketsData,
	PostApiV1TicketsResponse,
	PostApiV1TicketsTicketIdUploadResponse,
	PutApiV1TicketsData,
	PutApiV1TicketsResponse,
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

export type CreateTicketBody = PostApiV1TicketsData['body']
export type TicketsListBody = PutApiV1TicketsData['body']

export interface CreateTicketOptions {
	/**
	 * When `false`, skips the server-side check that a remitter is present
	 * (e.g. for imports where the reporting contact is unknown).
	 * Defaults to `true`.
	 */
	remitterCheck?: boolean
}

/**
 * Tickets (`/api/v1/tickets/...`): create, read and list tickets, upload
 * files into a ticket and resolve download links for its documents and
 * images.
 */
export function createTicketsResource(client: Client) {
	return {
		/**
		 * Create a ticket. The body needs at least `companyId`, `subject` and a
		 * `remitterId` (unless `remitterCheck: false`). Projects may carry
		 * `subTickets[]`, and tag assignments can be sent under `tags[]`.
		 * Returns the fully saved ticket including its new `id`.
		 */
		async create(
			body: CreateTicketBody,
			options: CreateTicketOptions = {},
		): Promise<TanssResult<PostApiV1TicketsResponse>> {
			return toResult(
				postApiV1Tickets({
					body,
					query:
						options.remitterCheck !== undefined
							? { remitterCheck: options.remitterCheck }
							: undefined,
					client,
				}),
				'tanss.tickets.create',
			)
		},
		/**
		 * Read the ticket identified by `ticketId` with all its aspects.
		 */
		async get(ticketId: number): Promise<TanssResult<GetApiV1TicketsTicketIdResponse>> {
			return toResult(
				getApiV1TicketsTicketId({ path: { ticketId }, client }),
				'tanss.tickets.get',
			)
		},
		/**
		 * List tickets using arbitrary filter, sort and pagination criteria
		 * (`TicketConfiguration`).
		 */
		async list(body: TicketsListBody = {}): Promise<TanssResult<PutApiV1TicketsResponse>> {
			return toResult(putApiV1Tickets({ body, client }), 'tanss.tickets.list')
		},
		/**
		 * Upload one or more files into the ticket identified by `ticketId`.
		 *
		 * Images (`jpg`, `jpeg`, `png`, `gif`) end up as ticket screenshots,
		 * `eml` / `msg` as ticket e-mails, everything else as ticket documents.
		 *
		 * The request succeeds as soon as it was processed — check
		 * `content.files[].status` to see whether each file was stored.
		 *
		 * ```ts
		 * await tanss.tickets.upload(42, [
		 *   { file: pdf, description: 'Invoice' },
		 *   screenshot,
		 * ], { internal: true })
		 * ```
		 */
		async upload(
			ticketId: number,
			files: TicketUploadInput,
			options: TicketUploadOptions = {},
		): Promise<TanssResult<PostApiV1TicketsTicketIdUploadResponse>> {
			return toResult(
				postApiV1TicketsTicketIdUpload({
					path: { ticketId },
					body: toTicketUploadBody(files, options),
					client,
				}),
				'tanss.tickets.upload',
			)
		},
		documents: {
			/**
			 * List all documents attached to the ticket identified by `ticketId`.
			 */
			async list(
				ticketId: number,
			): Promise<TanssResult<GetApiV1TicketsTicketIdDocumentsResponse>> {
				return toResult(
					getApiV1TicketsTicketIdDocuments({ path: { ticketId }, client }),
					'tanss.tickets.documents.list',
				)
			},
			/**
			 * Create a direct download link for a ticket document. The returned
			 * `content.url` can be used once within 15 minutes.
			 */
			async downloadLink(
				ticketId: number,
				documentId: number,
			): Promise<TanssResult<GetApiV1TicketsTicketIdDocumentsDocumentIdResponse>> {
				return toResult(
					getApiV1TicketsTicketIdDocumentsDocumentId({
						path: { ticketId, documentId },
						client,
					}),
					'tanss.tickets.documents.downloadLink',
				)
			},
		},
		screenshots: {
			/**
			 * List all images attached to the ticket identified by `ticketId`.
			 */
			async list(
				ticketId: number,
			): Promise<TanssResult<GetApiV1TicketsTicketIdScreenshotsResponse>> {
				return toResult(
					getApiV1TicketsTicketIdScreenshots({ path: { ticketId }, client }),
					'tanss.tickets.screenshots.list',
				)
			},
			/**
			 * Create a direct download link for a ticket image. The returned
			 * `content.url` can be used once within 15 minutes.
			 */
			async downloadLink(
				ticketId: number,
				imageId: number,
			): Promise<TanssResult<GetApiV1TicketsTicketIdScreenshotsImageIdResponse>> {
				return toResult(
					getApiV1TicketsTicketIdScreenshotsImageId({
						path: { ticketId, imageId },
						client,
					}),
					'tanss.tickets.screenshots.downloadLink',
				)
			},
		},
	}
}

export type TicketsResource = ReturnType<typeof createTicketsResource>
