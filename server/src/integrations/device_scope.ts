/**
 * Device-role scope of an integration (`integration_device_roles`): which
 * devices it is expected to know. A network controller only holds network
 * gear, an RMM only PCs and servers; patch panels or UPSs exist in none.
 * Devices outside the scope are left off the matching board, the report and
 * auto links, so they are neither listed nor reported as missing there.
 * Linked devices always stay (their link can still be seen and removed).
 */
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type { IntegrationProvider as ProviderId } from 'shared/src/schemas'
import { getDb, withTransaction } from '../db/connection'
import { deviceRoleSubtrees } from '../db/device_roles'
import { NotFoundError } from '../db/errors'
import { allIdsExist, tryWrite } from '../db/list'
import { device_roles, integration_device_roles, integrations } from '../schema'

/** Roles picked for the integration (not expanded); empty = no device. */
export async function deviceRoleIds(integrationId: number): Promise<number[]> {
	const rows = await getDb()
		.select({ id: integration_device_roles.device_role_id })
		.from(integration_device_roles)
		.where(eq(integration_device_roles.integration_id, integrationId))
		.orderBy(integration_device_roles.device_role_id)
	return rows.map((r) => r.id)
}

/** Role ids (descendants included) whose devices the provider matches; none picked: no device. */
export async function deviceRoleScope(provider: ProviderId): Promise<Set<number>> {
	const rows = await getDb()
		.select({ id: integration_device_roles.device_role_id })
		.from(integration_device_roles)
		.innerJoin(integrations, eq(integrations.id, integration_device_roles.integration_id))
		.where(eq(integrations.provider, provider))
	return new Set(await deviceRoleSubtrees(rows.map((r) => r.id)))
}

/** Whether a device of `roleId` is in `scope`. */
export function inDeviceScope(scope: Set<number>, roleId: number): boolean {
	return scope.has(roleId)
}

/** Replaces the integration's role scope; returns the stored role ids. */
export async function setDeviceRoleIds(
	provider: ProviderId,
	roleIds: readonly number[],
): Promise<Result<{ role_ids: number[] }, Error>> {
	const [row] = await getDb()
		.select({ id: integrations.id })
		.from(integrations)
		.where(eq(integrations.provider, provider))
		.limit(1)
	if (!row) {
		return Result.err(new NotFoundError('Integration not configured'))
	}
	const ids = [...new Set(roleIds)]
	const exist = await allIdsExist(device_roles, device_roles.id, ids, 'Device role not found')
	if (Result.isError(exist)) {
		return exist
	}
	const integrationId = row.id
	const written = await tryWrite(() =>
		withTransaction(async () => {
			await getDb()
				.delete(integration_device_roles)
				.where(eq(integration_device_roles.integration_id, integrationId))
			if (ids.length > 0) {
				await getDb()
					.insert(integration_device_roles)
					.values(
						ids.map((id) => ({ integration_id: integrationId, device_role_id: id })),
					)
			}
		}),
	)
	if (Result.isError(written)) {
		return written
	}
	return Result.ok({ role_ids: await deviceRoleIds(integrationId) })
}
