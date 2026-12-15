import { Result } from 'better-result'
import { OctojaApiError } from './errors'

/**
 * Outcome of a facade method: `Ok` with the response body, or `Err` with an
 * {@link OctojaApiError}.
 *
 * ```ts
 * const result = await octoja.customers.list()
 * if (result.isErr()) {
 *   console.error(result.error.status, result.error.body)
 * } else {
 *   console.log(result.value)
 * }
 * ```
 */
export type OctojaResult<T> = Result<T, OctojaApiError>

type ApiResult<TData, TError> = {
	data: TData | undefined
	error: TError | undefined
	request?: Request
	response?: Response
}

function apiError<TError>(
	result: { error: TError; request?: Request; response?: Response },
	context: string,
): OctojaApiError {
	const status = result.response?.status
	return new OctojaApiError(
		status !== undefined ? `${context} failed with status ${status}` : `${context} failed`,
		{
			status,
			body: result.error,
			request: result.request,
			response: result.response,
			cause: result.error instanceof Error ? result.error : undefined,
		},
	)
}

/**
 * Turn a generated-SDK call into an {@link OctojaResult}: `Ok(data)` on
 * success, `Err(OctojaApiError)` (with HTTP status when available) otherwise.
 *
 * Never rejects: a call that throws (network error, or `throwOnError` enabled
 * on the client config) also ends up as an `Err`.
 */
export async function toResult<TData, TError>(
	request: Promise<ApiResult<TData, TError>>,
	context: string,
): Promise<OctojaResult<TData>> {
	let result: ApiResult<TData, TError>
	try {
		result = await request
	} catch (error) {
		return Result.err(apiError({ error }, context))
	}
	if (result.error !== undefined) {
		return Result.err(apiError({ ...result, error: result.error }, context))
	}
	return Result.ok(result.data as TData)
}

/**
 * Like {@link toResult}, but discards the response body (for 204 No Content
 * endpoints).
 */
export async function toVoidResult<TError>(
	request: Promise<ApiResult<unknown, TError>>,
	context: string,
): Promise<OctojaResult<void>> {
	return (await toResult(request, context)).map(() => undefined)
}
