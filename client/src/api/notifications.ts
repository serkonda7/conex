/**
 * Notification queue API wrapper: results of background actions (syncs, …)
 * to verify. The server returns only those the user may act on.
 */
import type { Result } from 'better-result'
import type {
	NotificationCountJson,
	NotificationJson,
	NotificationListQuery,
	NotificationState,
	NotificationStateResultJson,
	Page,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { NotificationJson }
export type NotificationSort = NotificationListQuery['sort']

export async function fetch_notifications(
	filters?: Partial<NotificationListQuery>,
): Promise<Result<Page<NotificationJson>, Error>> {
	return getPage<NotificationJson>(
		filters,
		(paged) =>
			client.notifications.$get({
				query: to_query({
					...paged,
					state: filters?.state,
					kind: filters?.kind,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'created_at',
					order: filters?.order ?? 'desc',
				}),
			}),
		failed.list('noun.notification'),
	)
}

export async function fetch_notification(id: number): Promise<Result<NotificationJson, Error>> {
	const res = await client.notifications[':id'].$get(by_id(id))
	return to_result<NotificationJson>(res, failed.load('noun.notification'))
}

export async function fetch_notification_count(): Promise<Result<NotificationCountJson, Error>> {
	const res = await client.notifications.count.$get()
	return to_result<NotificationCountJson>(res, failed.load('noun.notification'))
}

/** Marks the notifications done or reopens them. */
export async function set_notification_state(
	ids: number[],
	state: NotificationState,
): Promise<Result<NotificationStateResultJson, Error>> {
	const res = await client.notifications.state.$post({ json: { ids, state } })
	return to_result<NotificationStateResultJson>(res, failed.update('noun.notification'))
}
