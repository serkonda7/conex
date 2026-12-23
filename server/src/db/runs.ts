import { and, eq, lte, max, notInArray, type SQL } from 'drizzle-orm'
import { calendar_sync_runs, sync_runs } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { deleteCounted } from './list'

/** Runs older than this are dropped by the periodic session sweep. */
const RUN_RETENTION_S = 90 * 24 * 60 * 60

/**
 * Marks runs interrupted by a server restart as failed. Called once at
 * startup for both run tables; only rows still `running` are affected.
 */
export async function failInterruptedRuns(
	table: typeof sync_runs | typeof calendar_sync_runs,
): Promise<void> {
	await getDb()
		.update(table)
		.set({ state: 'error', finished_at: nowSeconds(), error: 'Interrupted by server restart' })
		.where(eq(table.state, 'running'))
}

/**
 * Drops integration and calendar sync runs past the retention window; returns
 * the number removed. Each provider's latest successful run stays: it is the
 * "last synced" time and the cursor of the next incremental sync.
 */
export async function pruneRuns(now: number): Promise<number> {
	const cutoff = now - RUN_RETENTION_S
	const lastOk = getDb()
		.select({ id: max(sync_runs.id) })
		.from(sync_runs)
		.where(eq(sync_runs.state, 'ok'))
		.groupBy(sync_runs.provider)
	const syncs = await deleteCounted(
		sync_runs,
		and(lte(sync_runs.started_at, cutoff), notInArray(sync_runs.id, lastOk)) as SQL,
	)
	return (
		syncs +
		(await deleteCounted(calendar_sync_runs, lte(calendar_sync_runs.started_at, cutoff)))
	)
}
