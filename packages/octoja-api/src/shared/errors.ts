import { TaggedError } from 'better-result'

export interface OctojaApiErrorDetails {
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
}

/**
 * Error returned by the client facades (`OctojaClient`, `OctojaAgentClient`)
 * when a request fails: Octoja answered with a non-2xx status, or the request
 * did not complete at all (network error, then `status` is `undefined`).
 *
 * The facades never throw it; it is the error branch of the `OctojaResult`
 * every facade method resolves to. It is a `better-result` `TaggedError`
 * (`_tag: 'OctojaApiError'`), so it works with `Result.gen`, `matchError` and
 * plain `instanceof` checks.
 */
export class OctojaApiError extends TaggedError('OctojaApiError')<{
	message: string
	status?: number
	body: unknown
	request?: Request
	response?: Response
	cause?: unknown
}> {
	constructor(message: string, details: OctojaApiErrorDetails) {
		super({ message, ...details })
	}
}
