import { Result } from 'better-result'
import { ensureIntegrationsLive } from '../config'

/** Trims `value`; empty and absent values become `null`. */
export function trimmedText(value: string | null | undefined): string | null {
	const trimmed = value?.trim() ?? ''
	return trimmed === '' ? null : trimmed
}

/**
 * Runs a facade call behind the offline guard. The API client facades return
 * a `Result` and never throw, so only their error needs a readable message.
 */
export async function externalCall<T, E>(
	system: string,
	run: () => Promise<Result<T, E>>,
	mapError: (error: E) => Error,
): Promise<Result<T, Error>> {
	const live = ensureIntegrationsLive(system)
	if (Result.isError(live)) {
		return live
	}
	const res = await run()
	return Result.isError(res) ? Result.err(mapError(res.error)) : Result.ok(res.value)
}
