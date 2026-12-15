/** Context captured when an API response turns out to be an error. */
export interface UnifiApiErrorDetails {
	status?: number
	body: unknown
	request?: Request
	response?: Response
}

function bodyField(body: unknown, key: string): unknown {
	if (typeof body === 'object' && body !== null && key in body) {
		return (body as Record<string, unknown>)[key]
	}
	return undefined
}

function buildMessage(context: string, status: number | undefined, body: unknown): string {
	if (status === undefined) {
		return `${context} failed`
	}
	const message = bodyField(body, 'message')
	return typeof message === 'string'
		? `${context} failed with status ${status}: ${message}`
		: `${context} failed with status ${status}`
}

/**
 * Error thrown by the client facades (`UnifiClient` and its resources) when
 * the Site Manager API answers with a non-2xx status.
 *
 * The generated SDK returns `{ data } | { error }` unions; the facades turn
 * the error branch into this exception so callers can use plain `try/catch`
 * instead of checking every response. `code`, `traceId` and `retryAfter` are
 * lifted out of the standardized UniFi error body / response headers for
 * convenient access.
 */
export class UnifiApiError extends Error {
	readonly status?: number
	readonly body: unknown
	readonly request?: Request
	readonly response?: Response
	readonly code?: string
	readonly traceId?: string
	readonly retryAfter?: number

	constructor(context: string, details: UnifiApiErrorDetails) {
		super(buildMessage(context, details.status, details.body))
		this.name = 'UnifiApiError'
		this.status = details.status
		this.body = details.body
		this.request = details.request
		this.response = details.response

		const code = bodyField(details.body, 'code')
		if (code !== undefined) {
			this.code = String(code)
		}
		const traceId = bodyField(details.body, 'traceId')
		if (typeof traceId === 'string') {
			this.traceId = traceId
		}
		const retryAfter = details.response?.headers.get('Retry-After')
		if (retryAfter !== null && retryAfter !== undefined) {
			const seconds = Number(retryAfter)
			if (!Number.isNaN(seconds)) {
				this.retryAfter = seconds
			}
		}
	}
}

type ApiResult<TData, TError> = {
	data: TData | undefined
	error: TError | undefined
	request?: Request
	response?: Response
}

/**
 * Unwrap a generated-SDK result: return `data` on success, throw an
 * `UnifiApiError` (with HTTP status when available) otherwise.
 */
export function ensureData<TData, TError>(
	result: ApiResult<TData, TError>,
	context: string,
): TData {
	if (result.error !== undefined) {
		const status = result.response?.status
		throw new UnifiApiError(context, {
			status,
			body: result.error,
			request: result.request,
			response: result.response,
		})
	}
	return result.data as TData
}

/**
 * Unwrap a Site Manager envelope and return its `data` field (the part that
 * actually carries the endpoint payload). Throws an `UnifiApiError` on a
 * non-2xx response, just like {@link ensureData}.
 */
export function ensureEnvelopeData<TData extends { data?: unknown }, TError>(
	result: ApiResult<TData, TError>,
	context: string,
): NonNullable<TData['data']> {
	const body = ensureData(result, context)
	return body.data as NonNullable<TData['data']>
}
