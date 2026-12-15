/**
 * A file to upload into a ticket, optionally with a description.
 */
export interface TicketUploadFile {
	file: Blob | File
	description?: string
}

/**
 * One or more files to upload: plain `Blob`/`File`s and/or
 * `{ file, description }` entries.
 */
export type TicketUploadInput =
	Blob | File | TicketUploadFile | ReadonlyArray<Blob | File | TicketUploadFile>

export interface TicketUploadOptions {
	/**
	 * Mark the uploaded file(s) as internal (not visible to customers).
	 */
	internal?: boolean
}

/**
 * Raw multipart body as accepted by the generated ticket upload endpoints.
 */
export interface TicketUploadBody {
	files: Array<Blob | File>
	descriptions?: Array<string>
	internal?: boolean
}

/**
 * TANSS rejects ticket uploads with `400` when the number of `descriptions`
 * parts does not match the number of `files`; omitting them is only allowed
 * for a single file. Fill in empty descriptions when several files are sent
 * without any.
 */
function withDescriptions(body: TicketUploadBody): TicketUploadBody {
	if (body.descriptions !== undefined || body.files.length <= 1) {
		return body
	}
	return { ...body, descriptions: body.files.map(() => '') }
}

function isUploadBody(value: TicketUploadInput | TicketUploadBody): value is TicketUploadBody {
	return (
		!(value instanceof Blob) &&
		!Array.isArray(value) &&
		Array.isArray((value as Partial<TicketUploadBody>).files)
	)
}

/**
 * Build the multipart body for the ticket upload endpoints
 * (`/api/v1/tickets/{ticketId}/upload`, `/api/erp/v1/tickets/{ticketId}/upload`).
 *
 * Descriptions are sent for every file (missing ones as empty strings)
 * whenever there is more than one file or any description is set. A raw
 * `{ files, descriptions?, internal? }` body is passed through, except that
 * missing descriptions are filled in for multi-file uploads.
 */
export function toTicketUploadBody(
	input: TicketUploadInput | TicketUploadBody,
	options: TicketUploadOptions = {},
): TicketUploadBody {
	if (isUploadBody(input)) {
		return withDescriptions(
			options.internal !== undefined ? { ...input, internal: options.internal } : input,
		)
	}
	const list = (Array.isArray(input) ? input : [input]) as Array<Blob | File | TicketUploadFile>
	const entries = list.map((f) => (f instanceof Blob ? { file: f } : f))
	const hasDescription = entries.some((e) => e.description !== undefined)
	return withDescriptions({
		files: entries.map((e) => e.file),
		descriptions: hasDescription ? entries.map((e) => e.description ?? '') : undefined,
		internal: options.internal,
	})
}
