/** Database figures for `GET /health/details`. */
import { Result } from 'better-result'
import { sql } from 'drizzle-orm'
import type { DatabaseHealthJson } from 'shared/src/schemas'
import { getDb } from './connection'

interface DbStatsRow extends Record<string, unknown> {
	version: string
	size_bytes: string | number
	connections: string | number
}

/**
 * Round trip of a trivial query plus version, size and connection count.
 * A failing database is reported in the value (`ok: false`), not as an
 * error, so the rest of the health details still reach the caller.
 */
export async function databaseHealth(): Promise<DatabaseHealthJson> {
	const db = getDb()
	const start = performance.now()
	const res = await Result.tryPromise({
		try: async () => {
			await db.execute(sql`select 1`)
			const latency_ms = Math.round((performance.now() - start) * 100) / 100
			const rows = await db.execute<DbStatsRow>(sql`
				select
					current_setting('server_version') as version,
					pg_database_size(current_database()) as size_bytes,
					(select count(*) from pg_stat_activity where datname = current_database()) as connections
			`)
			return { latency_ms, row: [...rows][0] }
		},
		catch: (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
	})
	if (Result.isError(res)) {
		return {
			ok: false,
			latency_ms: null,
			version: null,
			size_bytes: null,
			connections: null,
			error: res.error.message,
		}
	}
	const { latency_ms, row } = res.value
	return {
		ok: true,
		latency_ms,
		version: row?.version ?? null,
		size_bytes: row ? Number(row.size_bytes) : null,
		connections: row ? Number(row.connections) : null,
		error: null,
	}
}
