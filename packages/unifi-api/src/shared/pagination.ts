/** One page of a token-paginated Site Manager endpoint. */
export interface Page<T> {
	/** Items contained in this page. */
	data: T[]
	/** Token to pass to the next request, if more results are available. */
	nextToken?: string
}

/**
 * Yield every item of a token-paginated endpoint, following `nextToken`
 * until the server stops returning one.
 *
 * An empty token, a missing token, or a token identical to the one just sent
 * ends the iteration; the last case guards against servers that echo the
 * token back forever and would otherwise cause an infinite loop.
 */
export async function* paginate<T>(
	fetchPage: (nextToken: string | undefined) => Promise<Page<T>>,
): AsyncGenerator<T, void, undefined> {
	let nextToken: string | undefined
	while (true) {
		const page = await fetchPage(nextToken)
		for (const item of page.data) {
			yield item
		}
		const upcoming = page.nextToken
		if (upcoming === undefined || upcoming === '' || upcoming === nextToken) {
			return
		}
		nextToken = upcoming
	}
}

/** Collect an async iterable (for example {@link paginate}) into an array. */
export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
	const result: T[] = []
	for await (const item of iterable) {
		result.push(item)
	}
	return result
}
