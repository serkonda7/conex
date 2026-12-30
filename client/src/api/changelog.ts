/**
 * Changelog API wrapper: read-only history of inventory changes, newest
 * first. Tenant-scoped users get their own tenant's changes only.
 */
import type { Result } from 'better-result'
import type {
	ChangelogListQuery,
	ObjectChangeJson,
	ObjectChangeListItem,
	Page,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { ObjectChangeJson, ObjectChangeListItem }
export type ChangelogSort = ChangelogListQuery['sort']

export async function fetch_changelog(
	filters?: Partial<ChangelogListQuery>,
): Promise<Result<Page<ObjectChangeListItem>, Error>> {
	return getPage<ObjectChangeListItem>(
		filters,
		(paged) =>
			client.changelog.$get({
				query: to_query({
					...paged,
					action: filters?.action,
					object_type: filters?.object_type,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'created_at',
					order: filters?.order ?? 'desc',
				}),
			}),
		failed.list('noun.change'),
	)
}

export async function fetch_object_change(id: number): Promise<Result<ObjectChangeJson, Error>> {
	const res = await client.changelog[':id'].$get(by_id(id))
	return to_result<ObjectChangeJson>(res, failed.load('noun.change'))
}
