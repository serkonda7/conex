/**
 * Restore plan API wrappers (`server/src/db/restore_plans.ts`): the restore
 * fields of a device or VM. Errors surface as `Result.err` with the server's
 * `{ error }` message.
 */
import type { Result } from 'better-result'
import type { RestorePlanRow, RestoreTarget } from 'server/src/db/restore_plans'
import type { RestorePlanInput } from 'shared/src/schemas'
import { t } from '../i18n'
import { by_id, client, to_result } from './client'

export type { RestorePlanRow }

/** The restore plan of the device or VM, `null` when none is set. */
export async function fetch_restore_plan(
	target: RestoreTarget,
	id: number,
): Promise<Result<RestorePlanRow | null, Error>> {
	const res =
		target === 'vm'
			? await client['virtual-machines'][':id']['restore-plan'].$get(by_id(id))
			: await client.devices[':id']['restore-plan'].$get(by_id(id))
	return to_result<RestorePlanRow | null>(res, t('restore.loadFailed'))
}

/** Sets the whole restore plan of the device or VM. */
export async function save_restore_plan(
	target: RestoreTarget,
	id: number,
	input: RestorePlanInput,
): Promise<Result<RestorePlanRow | null, Error>> {
	const res =
		target === 'vm'
			? await client['virtual-machines'][':id']['restore-plan'].$put({
					param: by_id(id).param,
					json: input,
				})
			: await client.devices[':id']['restore-plan'].$put({
					param: by_id(id).param,
					json: input,
				})
	// `null`: an empty plan was removed.
	return to_result<RestorePlanRow | null>(res, t('restore.saveFailed'))
}

/** Removes the restore plan of the device or VM. */
export async function clear_restore_plan(
	target: RestoreTarget,
	id: number,
): Promise<Result<RestorePlanRow | null, Error>> {
	const res =
		target === 'vm'
			? await client['virtual-machines'][':id']['restore-plan'].$delete(by_id(id))
			: await client.devices[':id']['restore-plan'].$delete(by_id(id))
	return to_result<RestorePlanRow | null>(res, t('restore.clearFailed'))
}
