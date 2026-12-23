import { Result } from 'better-result'
import { sql } from 'drizzle-orm'
import { devices, global_settings } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { errOf } from './list'

/** Counter while none is saved: IDs start at `100 000`. */
export const DEVICE_ID_START = 100_000

const DEVICE_ID_MAX = 999_999

const SETTINGS_ID = 1

const asDeviceId = (n: number): string => String(n).padStart(6, '0')

/**
 * Lowest device ID at or above the counter that no device holds; null when
 * none is left up to `999 999`.
 */
export async function nextFreeDeviceId(): Promise<Result<string | null, Error>> {
	try {
		const rows = await getDb().execute<{ next: number | null }>(sql`
			with start as (
				select coalesce(
					(select ${global_settings.next_device_id} from ${global_settings} where ${global_settings.id} = ${SETTINGS_ID}),
					${DEVICE_ID_START}
				) as n
			), used as (
				select ${devices.device_id}::integer as n from ${devices}
				where ${devices.device_id} is not null
					and ${devices.device_id}::integer >= (select n from start)
			)
			select min(c.n) as next
			from (select n from start union all select n + 1 from used) c
			where c.n <= ${DEVICE_ID_MAX} and not exists (select 1 from used u where u.n = c.n)
		`)
		const next = [...rows][0]?.next
		return Result.ok(next === null || next === undefined ? null : asDeviceId(Number(next)))
	} catch (err) {
		return Result.err(errOf(err))
	}
}

/**
 * Moves the counter past `deviceId` when it is at or above it, so a freed ID
 * is not handed out again. Runs on the caller's `getDb()` (its transaction).
 */
export async function claimDeviceId(deviceId: string | null | undefined): Promise<void> {
	if (!deviceId) {
		return
	}
	const after = Number(deviceId) + 1
	await getDb()
		.insert(global_settings)
		.values({
			id: SETTINGS_ID,
			next_device_id: after > DEVICE_ID_START ? after : null,
			updated_at: nowSeconds(),
		})
		.onConflictDoUpdate({
			target: global_settings.id,
			set: { next_device_id: after },
			where: sql`coalesce(${global_settings.next_device_id}, ${DEVICE_ID_START}) <= ${Number(deviceId)}`,
		})
}
