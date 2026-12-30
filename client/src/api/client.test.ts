import { describe, expect, test } from 'bun:test'
import { Result } from 'better-result'
import type { Page } from 'shared/src/types'
import { getPage, type PageFilters } from './client'

/** A list endpoint with `total` numbered rows; `failOn` answers that page with an error. */
function endpoint(
	total: number,
	failOn?: number,
): {
	asked: Required<PageFilters>[]
	load: (filters?: PageFilters) => Promise<Result<Page<number>, Error>>
} {
	const asked: Required<PageFilters>[] = []
	return {
		asked,
		load: (filters) =>
			getPage<number>(
				filters,
				async (query) => {
					asked.push(query)
					const { page, limit } = query
					if (page === failOn) {
						return Response.json({ error: 'page failed' }, { status: 500 })
					}
					const items = rows(total).slice((page - 1) * limit, page * limit)
					return Response.json({ items, total, page, limit })
				},
				'load failed',
			),
	}
}

function rows(count: number): number[] {
	return Array.from({ length: count }, (_, i) => i)
}

describe('getPage', () => {
	test('loads every row in order without a page or limit', async () => {
		for (const total of [0, 200, 201, 1050]) {
			const { asked, load } = endpoint(total)
			const page = (await load({ search: 'sw' })).unwrap()
			expect(page.items).toEqual(rows(total))
			expect(page.total).toBe(total)
			expect(asked).toHaveLength(Math.max(1, Math.ceil(total / 200)))
			expect(asked.every((query) => query.search === 'sw')).toBe(true)
		}
	})

	test('loads only the requested page', async () => {
		const { asked, load } = endpoint(1050)
		const page = (await load({ page: 2, limit: 50 })).unwrap()
		expect(page.items).toEqual(rows(100).slice(50))
		expect(page.total).toBe(1050)
		expect((await load({ limit: 1 })).unwrap().items).toEqual([0])
		expect(asked).toEqual([
			{ search: '', page: 2, limit: 50 },
			{ search: '', page: 1, limit: 1 },
		])
	})

	test('fails instead of returning partial rows', async () => {
		const result = await endpoint(1050, 3).load()
		expect(Result.isError(result) && result.error.message).toBe('page failed')
	})
})
