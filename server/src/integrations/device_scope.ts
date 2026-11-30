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

/** Roles picked for the integration (not expanded); empty = every device. */
export async function deviceRoleIds(integrationId: number): Promise<number[]> {
	const rows = await getDb()
		.select({ id: integration_device_roles.device_role_id })
		.from(integration_device_roles)
		.where(eq(integration_device_roles.integration_id, integrationId))
	return rows.map((r) => r.id).sort((a, b) => a - b)
}

/**
 * Role ids (descendants included) whose devices the provider matches, or
 * null when it matches every device (no scope, or not configured).
 */
export async function deviceRoleScope(provider: ProviderId): Promise<Set<number> | null> {
	const rows = await getDb()
		.select({ id: integration_device_roles.device_role_id })
		.from(integration_device_roles)
		.innerJoin(integrations, eq(integrations.id, integration_device_roles.integration_id))
		.where(eq(integrations.provider, provider))
	if (rows.length === 0) {
		return null
	}
	return new Set(await deviceRoleSubtrees(rows.map((r) => r.id)))
}

/** Whether a device of `roleId` is in `scope` (null scope: every device). */
export function inDeviceScope(scope: Set<number> | null, roleId: number): boolean {
	return scope === null || scope.has(roleId)
}

/** Replaces the integration's role scope; returns the stored role ids. */
export async function setDeviceRoleIds(
	provider: ProviderId,
	roleIds: readonly number[],
): Promise<Result<number[], Error>> {
	const [row] = await getDb()
		.select({ id: integrations.id })
		.from(integrations)
		.where(eq(integrations.provider, provider))
		.limit(1)
	if (!row) {
		return Result.err(new NotFoundError('Integration not configured'))
	}
	const unique = [...new Set(roleIds)]
	const exist = await allIdsExist(device_roles, device_roles.id, unique, 'Device role not found')
	if (Result.isError(exist)) {
		return exist
	}
	const integrationId = row.id
	const written = await tryWrite(() =>
		withTransaction(async () => {
			await getDb()
				.delete(integration_device_roles)
				.where(eq(integration_device_roles.integration_id, integrationId))
			if (unique.length > 0) {
				await getDb()
					.insert(integration_device_roles)
					.values(
						unique.map((id) => ({ integration_id: integrationId, device_role_id: id })),
					)
			}
		}),
	)
	if (Result.isError(written)) {
		return written
	}
	return Result.ok(await deviceRoleIds(integrationId))
}
