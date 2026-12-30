/**
 * Outlets API wrapper: read-only list of patch-panel rear ports with a
 * location, with their panel and the port cabled to them.
 */
import type { Result } from 'better-result'
import type { OutletJson, OutletListQuery, Page } from 'shared/src/types'
import { client, failed, getPage, to_query } from './client'

export type { OutletJson }
export type OutletSort = OutletListQuery['sort']

export async function fetch_outlets(
	filters?: Partial<OutletListQuery>,
): Promise<Result<Page<OutletJson>, Error>> {
	return getPage<OutletJson>(
		filters,
		(paged) =>
			client.outlets.$get({
				query: to_query({
					...paged,
					site: filters?.site,
					location: filters?.location,
					connected: filters?.connected,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'panel',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.outlet'),
	)
}
