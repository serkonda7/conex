import { TaggedError } from 'better-result'

export interface TanssApiErrorDetails {
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
}

/**
 * Error returned by the client facades (`TanssClient`, `TanssErpClient`) when
 * a request fails: TANSS answered with a non-2xx status, or the request did
 * not complete at all (network error, then `status` is `undefined`).
 *
 * The facades never throw it; it is the error branch of the
 * `TanssResult` every facade method resolves to. It is a
 * `better-result` `TaggedError` (`_tag: 'TanssApiError'`), so it works with
 * `Result.gen`, `matchError` and plain `instanceof` checks.
 */
export class TanssApiError extends TaggedError('TanssApiError')<{
	message: string
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
}> {
	constructor(message: string, details: TanssApiErrorDetails) {
		super({ message, ...details })
	}
}

/**
 * @deprecated Use {@link TanssApiError}. Kept as an alias so existing
 * `instanceof ErpApiError` checks keep working.
 */
export const ErpApiError = TanssApiError
/** @deprecated Use {@link TanssApiError}. */
export type ErpApiError = TanssApiError
