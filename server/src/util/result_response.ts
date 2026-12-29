import { Result } from 'better-result'
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { DeleteImpactErrorJson, StaleDrawingErrorJson } from 'shared/src/schemas'
import {
	AbortedError,
	ConflictError,
	DeleteImpactError,
	DuplicateError,
	ExternalServiceError,
	ForbiddenError,
	NotFoundError,
	RateLimitedError,
	ServiceUnavailableError,
	StaleDrawingError,
	ValidationError,
} from '../db/errors'
import { jsonError } from './http'

/**
 * Sends a service `Result` as JSON. Success serializes the value; known
 * domain errors map to 404/409/422/429/502/503 through the shared `{ error }` shape and
 * unexpected failures stay a 500 (logged server-side).
 */
export function sendResult<T>(
	c: Context,
	result: Result<T, Error>,
	status: ContentfulStatusCode = 200,
): Response {
	if (Result.isOk(result)) {
		return c.json(result.value, status)
	}
	const err = result.error
	if (err instanceof NotFoundError) {
		return jsonError(c, err.message, 404)
	}
	if (err instanceof ForbiddenError) {
		return jsonError(c, err.message, 403)
	}
	if (err instanceof DeleteImpactError) {
		const body: DeleteImpactErrorJson = {
			error: err.message,
			floorplan: err.floorplan,
			...(err.contents && { contents: err.contents }),
		}
		return c.json(body, 409)
	}
	if (err instanceof StaleDrawingError) {
		const body: StaleDrawingErrorJson = {
			error: err.message,
			stale: {
				updated_at: err.updated_at,
				...(err.updated_by && { updated_by: err.updated_by }),
			},
		}
		return c.json(body, 409)
	}
	if (err instanceof DuplicateError || err instanceof ConflictError) {
		return jsonError(c, err.message, 409)
	}
	if (err instanceof ValidationError) {
		return jsonError(c, err.message, 422)
	}
	if (err instanceof RateLimitedError) {
		return jsonError(c, err.message, 429)
	}
	if (err instanceof ExternalServiceError) {
		return jsonError(c, err.message, 502)
	}
	if (err instanceof ServiceUnavailableError) {
		return jsonError(c, err.message, 503)
	}
	if (err instanceof AbortedError) {
		return jsonError(c, err.message, 400)
	}
	console.error(err)
	return jsonError(c, 'Internal server error', 500)
}

/** Created (201) or mapped error. */
export function sendCreated<T>(c: Context, result: Result<T, Error>): Response {
	return sendResult(c, result, 201)
}
