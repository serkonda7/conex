/**
 * Audit log API wrapper: admin-only, read-only list of security events
 * (login attempts, password changes, external device writes), newest first.
 */
import type { Result } from 'better-result'
import type { AuditLogEntryJson, AuditLogListQuery, Page } from 'shared/src/types'
import { client, failed, getPage, to_query } from './client'

export type { AuditLogEntryJson }
export type AuditLogSort = AuditLogListQuery['sort']

export async function fetch_audit_log(
	filters?: Partial<AuditLogListQuery>,
): Promise<Result<Page<AuditLogEntryJson>, Error>> {
	return getPage<AuditLogEntryJson>(
		filters,
		(paged) =>
			client['audit-log'].$get({
				query: to_query({
					...paged,
					event: filters?.event,
					sort: filters?.sort ?? 'created_at',
					order: filters?.order ?? 'desc',
				}),
			}),
		failed.list('noun.auditEntry'),
	)
}
