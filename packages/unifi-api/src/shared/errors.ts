import { TaggedError } from 'better-result'

/** Context captured when an API response turns out to be an error. */
export interface UnifiApiErrorDetails {
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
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

function retryAfterSeconds(response: Response | undefined): number | undefined {
	const header = response?.headers.get('Retry-After')
	if (header === null || header === undefined) {
		return undefined
	}
	const seconds = Number(header)
	return Number.isNaN(seconds) ? undefined : seconds
}

/**
 * Error returned by the client facades (`UnifiClient` and its resources) when
 * a request fails: the Site Manager API answered with a non-2xx status, or the
 * request did not complete at all (network error, then `status` is
 * `undefined`).
 *
 * The facades never throw it; it is the error branch of the `UnifiResult`
 * every facade method resolves to. It is a `better-result` `TaggedError`
 * (`_tag: 'UnifiApiError'`), so it works with `Result.gen`, `matchError` and
 * plain `instanceof` checks. `code`, `traceId` and `retryAfter` are lifted out
 * of the standardized UniFi error body / response headers.
 */
export class UnifiApiError extends TaggedError('UnifiApiError')<{
	message: string
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
	code?: string
	traceId?: string
	retryAfter?: number
}> {
	constructor(context: string, details: UnifiApiErrorDetails) {
		const code = bodyField(details.body, 'code')
		const traceId = bodyField(details.body, 'traceId')
		super({
			message: buildMessage(context, details.status, details.body),
			...details,
			code: code === undefined ? undefined : String(code),
			traceId: typeof traceId === 'string' ? traceId : undefined,
			retryAfter: retryAfterSeconds(details.response),
		})
	}
}
