import { Result } from 'better-result'
import type { UnifiResult } from './result'

/** One page of a token-paginated Site Manager endpoint. */
export interface Page<T> {
	/** Items contained in this page. */
	data: T[]
	/** Token to pass to the next request, if more results are available. */
	nextToken?: string
}

/**
 * Yield every item of a token-paginated endpoint as `Ok(item)`, following
 * `nextToken` until the server stops returning one. A failed page yields one
 * `Err` and ends the iteration.
 *
 * An empty token, a missing token, or a token identical to the one just sent
 * ends the iteration; the last case guards against servers that echo the
 * token back forever and would otherwise cause an infinite loop.
 */
export async function* paginate<T>(
	fetchPage: (nextToken: string | undefined) => Promise<UnifiResult<Page<T>>>,
): AsyncGenerator<UnifiResult<T>, void, undefined> {
	let nextToken: string | undefined
	while (true) {
		const page = await fetchPage(nextToken)
		if (page.isErr()) {
			yield Result.err(page.error)
			return
		}
		for (const item of page.value.data) {
			yield Result.ok(item)
		}
		const upcoming = page.value.nextToken
		if (upcoming === undefined || upcoming === '' || upcoming === nextToken) {
			return
		}
		nextToken = upcoming
	}
}

/**
 * Collect the items of {@link paginate} into an array, or the first `Err`.
 */
export async function collect<T>(
	iterable: AsyncIterable<UnifiResult<T>>,
): Promise<UnifiResult<T[]>> {
	const items: T[] = []
	for await (const item of iterable) {
		if (item.isErr()) {
			return Result.err(item.error)
		}
		items.push(item.value)
	}
	return Result.ok(items)
}
