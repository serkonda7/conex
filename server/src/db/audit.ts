import { Result } from 'better-result'
import { and, inArray, lte, sql } from 'drizzle-orm'
import type {
	AuditDetail,
	AuditEvent,
	AuditLogEntryJson,
	AuditLogListQuery,
} from 'shared/src/schemas'
import { audit_log } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import {
	deleteCounted,
	type ListParams,
	orderOf,
	type Page,
	pageRows,
	searchCondition,
	tryWrite,
} from './list'

/** Entries older than this are dropped by the periodic session sweep. */
const AUDIT_RETENTION_S = 365 * 24 * 60 * 60

/** Caps on client-supplied text so a hostile request cannot bloat rows. */
const MAX_TEXT = 512

function clip(value: string | null): string | null {
	return value === null ? null : value.slice(0, MAX_TEXT)
}

/**
 * Clips the client-derived target username; role and device details come
 * from the DB, ticket titles are length-checked on input.
 */
function clipDetail(detail: AuditDetail | null): AuditDetail | null {
	return detail !== null && 'target_username' in detail
		? { ...detail, target_username: clip(detail.target_username) ?? '' }
		: detail
}

export interface AuditRecord {
	event: AuditEvent
	username: string
	user_id: number | null
	detail?: AuditDetail | null
	ip: string
	forwarded_for: string | null
	user_agent: string | null
}

export async function recordAudit(entry: AuditRecord): Promise<Result<unknown, Error>> {
	return tryWrite(() =>
		getDb()
			.insert(audit_log)
			.values({
				created_at: nowSeconds(),
				event: entry.event,
				username: clip(entry.username) ?? '',
				user_id: entry.user_id,
				detail: clipDetail(entry.detail ?? null),
				ip: clip(entry.ip) ?? 'unknown',
				forwarded_for: clip(entry.forwarded_for),
				user_agent: clip(entry.user_agent),
			}),
	)
}

export interface AuditListParams extends ListParams {
	event?: AuditEvent[]
	sort: AuditLogListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listAuditLog(
	params: AuditListParams,
): Promise<Result<Page<AuditLogEntryJson>, Error>> {
	const where = and(
		searchCondition(params.search, [
			audit_log.username,
			sql`${audit_log.detail}->>'target_username'`,
			sql`${audit_log.detail}->>'role_name'`,
			sql`${audit_log.detail}->>'device_name'`,
			sql`${audit_log.detail}->>'title'`,
			sql`${audit_log.detail}->>'tenant_name'`,
			sql`${audit_log.detail}->>'token_name'`,
			sql`${audit_log.detail}->>'passkey_name'`,
			audit_log.ip,
			audit_log.forwarded_for,
		]),
		params.event ? inArray(audit_log.event, params.event) : undefined,
	)
	const orderColumn = {
		created_at: audit_log.created_at,
		event: audit_log.event,
		username: audit_log.username,
		ip: audit_log.ip,
		user_agent: audit_log.user_agent,
	}[params.sort]
	const page = await pageRows(
		audit_log,
		where,
		[orderOf(orderColumn, params.order), orderOf(audit_log.id, params.order)],
		params,
	)
	return Result.ok(page as Page<AuditLogEntryJson>)
}

/** Drops entries past the retention window; returns the number removed. */
export async function pruneAuditLog(now: number): Promise<number> {
	return await deleteCounted(audit_log, lte(audit_log.created_at, now - AUDIT_RETENTION_S))
}
