import { Result } from 'better-result'
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import type { VlanCreate, VlanUpdate } from 'shared/src/schemas'
import { sites, subnets, tenants, vlans } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { ConflictError, NotFoundError, ValidationError } from './errors'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	checkNoDependents,
	countWhere,
	exists,
	findById,
	insertedId,
	isPatchEmpty,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	tenantConditions,
	tryWrite,
} from './list'
import { siteTenant } from './owners'

export type VlanRow = typeof vlans.$inferSelect

/** A list row: the VLAN with its subnet count. */
export type VlanListRow = VlanRow & { subnets: number }

const VID_IN_USE = 'This VLAN ID already exists for the tenant and site'

const counts = { subnets: countWhere(subnets.vlan_id, vlans.id) }

export interface VlanListParams extends ListParams, TenantFilterParams {
	site?: number[]
	sort: 'vid' | 'name' | 'site' | 'tenant' | 'subnets'
	order: 'asc' | 'desc'
}

export async function listVlans(params: VlanListParams): Promise<Page<VlanListRow>> {
	const where = and(
		searchCondition(params.search, [vlans.name, vlans.description, sql`${vlans.vid}::text`]),
		params.site ? inArray(vlans.site_id, params.site) : undefined,
		...tenantConditions(vlans.tenant_id, params),
	)
	const orderColumn = {
		vid: vlans.vid,
		name: vlans.name,
		site: sites.name,
		tenant: tenants.name,
		subnets: counts.subnets,
	}[params.sort]
	return await pageRows(
		vlans,
		where,
		[orderOf(orderColumn, params.order), asc(vlans.vid), asc(vlans.id)],
		params,
		counts,
		[
			[sites, eq(sites.id, vlans.site_id)],
			[tenants, eq(tenants.id, vlans.tenant_id)],
		],
	)
}

export function getVlan(id: number): Promise<Result<VlanRow, Error>> {
	return findById(vlans, id, 'VLAN not found')
}

/** The site must exist and belong to the tenant; null passes. */
export async function checkTenantSite(
	siteId: number | null | undefined,
	tenantId: number,
): Promise<Result<undefined, Error>> {
	if (siteId === null || siteId === undefined) {
		return Result.ok(undefined)
	}
	const tenant = await siteTenant(siteId)
	if (tenant === undefined) {
		return Result.err(new NotFoundError('Site not found'))
	}
	return tenant === tenantId
		? Result.ok(undefined)
		: Result.err(new ConflictError('The site belongs to another tenant'))
}

export async function createVlan(
	input: Omit<VlanCreate, 'tenant_id'> & { tenant_id?: number | null },
): Promise<Result<VlanRow, Error>> {
	const tenantId = input.tenant_id
	if (tenantId === undefined || tenantId === null) {
		return Result.err(new ValidationError('A VLAN needs a tenant'))
	}
	for (const guard of await Promise.all([
		checkExists(tenants, tenantId, 'Tenant not found'),
		checkTenantSite(input.site_id, tenantId),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const row: Omit<VlanRow, 'id'> = {
		tenant_id: tenantId,
		site_id: input.site_id ?? null,
		vid: input.vid,
		name: input.name,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	const id = await tryWrite(
		async () => insertedId(await getDb().insert(vlans).values(row).returning({ id: vlans.id })),
		VID_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('vlan', await getVlan(id.value))
}

export async function updateVlan(id: number, input: VlanUpdate): Promise<Result<VlanRow, Error>> {
	const current = await getVlan(id)
	if (Result.isError(current)) {
		return current
	}
	const site = await checkTenantSite(input.site_id, current.value.tenant_id)
	if (Result.isError(site)) {
		return site
	}
	if (
		input.site_id !== undefined &&
		input.site_id !== null &&
		(await exists(
			subnets,
			and(
				eq(subnets.vlan_id, id),
				or(isNull(subnets.site_id), ne(subnets.site_id, input.site_id)),
			),
		))
	) {
		return Result.err(new ConflictError('The VLAN has subnets outside this site'))
	}
	const patch = pickDefined(input, ['vid', 'name', 'site_id', 'description', 'comments'])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(vlans).set(patch).where(eq(vlans.id, id)),
			VID_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('vlan', current.value, await getVlan(id))
}

export async function deleteVlan(id: number): Promise<Result<VlanRow, Error>> {
	const current = await getVlan(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[subnets, eq(subnets.vlan_id, id), 'VLAN still has subnets; change or delete them first'],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() => getDb().delete(vlans).where(eq(vlans.id, id)))
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('vlan', current.value)
}
