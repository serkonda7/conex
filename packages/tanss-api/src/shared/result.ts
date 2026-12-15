import { Result } from 'better-result'
import { TanssApiError } from './errors'

/**
 * Outcome of a facade method: `Ok` with the response body, or `Err` with a
 * {@link TanssApiError}.
 *
 * ```ts
 * const result = await tanss.tickets.get(42)
 * if (result.isErr()) {
 *   console.error(result.error.status, result.error.body)
 * } else {
 *   console.log(result.value.content)
 * }
 * ```
 */
export type TanssResult<T> = Result<T, TanssApiError>

type ApiResult<TData, TError> = {
	data: TData | undefined
	error: TError | undefined
	request?: Request
	response?: Response
}

function apiError<TError>(
	result: { error: TError; request?: Request; response?: Response },
	context: string,
): TanssApiError {
	const status = result.response?.status
	return new TanssApiError(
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
 * Turn a generated-SDK call into a {@link TanssResult}: `Ok(data)` on
 * success, `Err(TanssApiError)` (with HTTP status when available) otherwise.
 *
 * Never rejects: a call that throws (e.g. because `throwOnError` was enabled
 * on the client config) also ends up as an `Err`.
 */
export async function toResult<TData, TError>(
	request: Promise<ApiResult<TData, TError>>,
	context: string,
): Promise<TanssResult<TData>> {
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
): Promise<TanssResult<void>> {
	return (await toResult(request, context)).map(() => undefined)
}
