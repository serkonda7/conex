/**
 * Device-role scope of an integration (`integration_device_roles`): which
 * devices it is expected to know. A network controller only holds network
 * gear, an RMM only PCs and servers; patch panels or UPSs exist in none.
 * Devices outside the scope are left off the matching board, the report and
 * auto links, so they are neither listed nor reported as missing there.
 * Linked devices always stay (their link can still be seen and removed).
 *
 * Providers with the `periphery_roles` capability (TANSS) split the scope:
 * devices of periphery roles are created there as peripheries, the others
 * as PCs/servers. Both are matched.
 */
import { Result } from 'better-result'
import { and, eq } from 'drizzle-orm'
import type { IntegrationProvider as ProviderId } from 'shared/src/schemas'
import { getDb, withTransaction } from '../db/connection'
import { deviceRoleSubtrees } from '../db/device_roles'
import { NotFoundError, ValidationError } from '../db/errors'
import { allIdsExist, tryWrite } from '../db/list'
import { device_roles, integration_device_roles, integrations } from '../schema'
import { providerDefinition } from './registry'

/** Roles picked for the integration (not expanded), split by device kind. */
export interface DeviceRoleIds {
	/** PCs/servers, or every kind for providers without periphery roles. */
	role_ids: number[]
	periphery_role_ids: number[]
}

/** Roles picked for the integration; both empty = no device. */
export async function deviceRoleIds(integrationId: number): Promise<DeviceRoleIds> {
	const rows = await getDb()
		.select({
			id: integration_device_roles.device_role_id,
			periphery: integration_device_roles.periphery,
		})
		.from(integration_device_roles)
		.where(eq(integration_device_roles.integration_id, integrationId))
		.orderBy(integration_device_roles.device_role_id)
	return {
		role_ids: rows.filter((r) => !r.periphery).map((r) => r.id),
		periphery_role_ids: rows.filter((r) => r.periphery).map((r) => r.id),
	}
}

/** Role ids (descendants included) whose devices the provider creates as peripheries. */
export async function peripheryRoleScope(provider: ProviderId): Promise<Set<number>> {
	const rows = await getDb()
		.select({ id: integration_device_roles.device_role_id })
		.from(integration_device_roles)
		.innerJoin(integrations, eq(integrations.id, integration_device_roles.integration_id))
		.where(
			and(eq(integrations.provider, provider), eq(integration_device_roles.periphery, true)),
		)
	return new Set(await deviceRoleSubtrees(rows.map((r) => r.id)))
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
	peripheryRoleIds: readonly number[] = [],
): Promise<Result<DeviceRoleIds, Error>> {
	const [row] = await getDb()
		.select({ id: integrations.id })
		.from(integrations)
		.where(eq(integrations.provider, provider))
		.limit(1)
	if (!row) {
		return Result.err(new NotFoundError('Integration not configured'))
	}
	const peripheries = [...new Set(peripheryRoleIds)]
	if (peripheries.length > 0 && !providerDefinition(provider).capabilities.periphery_roles) {
		return Result.err(new ValidationError('The integration has no periphery roles'))
	}
	const others = [...new Set(roleIds)]
	if (others.some((id) => peripheries.includes(id))) {
		return Result.err(
			new ValidationError('A device role cannot be both a PC/server and a periphery role'),
		)
	}
	const rows = [
		...others.map((id) => ({ id, periphery: false })),
		...peripheries.map((id) => ({ id, periphery: true })),
	]
	const exist = await allIdsExist(
		device_roles,
		device_roles.id,
		rows.map((r) => r.id),
		'Device role not found',
	)
	if (Result.isError(exist)) {
		return exist
	}
	const integrationId = row.id
	const written = await tryWrite(() =>
		withTransaction(async () => {
			await getDb()
				.delete(integration_device_roles)
				.where(eq(integration_device_roles.integration_id, integrationId))
			if (rows.length > 0) {
				await getDb()
					.insert(integration_device_roles)
					.values(
						rows.map((r) => ({
							integration_id: integrationId,
							device_role_id: r.id,
							periphery: r.periphery,
						})),
					)
			}
		}),
	)
	if (Result.isError(written)) {
		return written
	}
	return Result.ok(await deviceRoleIds(integrationId))
}
