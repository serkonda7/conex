import { Result } from 'better-result'
import { UnifiApiError } from './errors'

/**
 * Outcome of a facade method: `Ok` with the payload, or `Err` with a
 * {@link UnifiApiError}.
 *
 * ```ts
 * const result = await unifi.hosts.get(id)
 * if (result.isErr()) {
 *   console.error(result.error.status, result.error.code)
 * } else {
 *   console.log(result.value)
 * }
 * ```
 */
export type UnifiResult<T> = Result<T, UnifiApiError>

type ApiResult<TData, TError> = {
	data: TData | undefined
	error: TError | undefined
	request?: Request
	response?: Response
}

/**
 * Turn a generated-SDK call into a {@link UnifiResult}: `Ok(data)` on
 * success, `Err(UnifiApiError)` (with HTTP status when available) otherwise.
 *
 * Never rejects: a call that throws (network error, or `throwOnError` enabled
 * on the client config) also ends up as an `Err`.
 */
export async function toResult<TData, TError>(
	request: Promise<ApiResult<TData, TError>>,
	context: string,
): Promise<UnifiResult<TData>> {
	let result: ApiResult<TData, unknown>
	try {
		result = await request
	} catch (error) {
		result = { data: undefined, error }
	}
	if (result.error !== undefined) {
		return Result.err(
			new UnifiApiError(context, {
				status: result.response?.status,
				body: result.error,
				request: result.request,
				response: result.response,
				cause: result.error instanceof Error ? result.error : undefined,
			}),
		)
	}
	return Result.ok(result.data as TData)
}

/**
 * Like {@link toResult}, but unwraps the Site Manager envelope and returns
 * its `data` field (the part that actually carries the endpoint payload).
 */
export async function toEnvelopeResult<TData extends { data?: unknown }, TError>(
	request: Promise<ApiResult<TData, TError>>,
	context: string,
): Promise<UnifiResult<NonNullable<TData['data']>>> {
	return (await toResult(request, context)).map((body) => body.data as NonNullable<TData['data']>)
}
