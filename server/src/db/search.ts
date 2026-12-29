import { and, asc, eq, exists, or, type SQL, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import type { ModuleKey, ModuleTarget } from 'shared/src/schemas'
import {
	clusters,
	devices,
	hasPortAddress,
	interfaces,
	object_modules,
	racks,
	sites,
	subnets,
	tenants,
	virtual_machines,
	vm_interfaces,
} from '../schema'
import { getDb } from './connection'
import {
	deviceIdSearchCondition,
	macSearchCondition,
	scopeCondition,
	searchCondition,
} from './list'
import { installedSoftware, moduleTextMatch } from './object_modules'
import { subnetSearch } from './subnets'

interface SearchGroup<T> {
	items: T[]
	total: number
}

/** A hit that belongs to a tenant; `tenant_name` is null for shared rows. */
interface TenantHit {
	id: number
	name: string
	tenant_name: string | null
}

/** Object with matching module data; `match` is the matched text. */
export interface ModuleHit {
	kind: ModuleTarget
	/** Device or VM id. */
	id: number
	name: string
	module: ModuleKey
	match: string
	tenant_name: string | null
}

export interface GlobalSearchResponse {
	q: string
	tenants: SearchGroup<{ id: number; name: string }>
	sites: SearchGroup<TenantHit>
	racks: SearchGroup<TenantHit>
	devices: SearchGroup<TenantHit & { device_id: string | null }>
	virtual_machines: SearchGroup<TenantHit>
	clusters: SearchGroup<TenantHit>
	/** Distinct names of installed software, most widespread first. */
	software: SearchGroup<{ name: string }>
	/** One hit per object and module. */
	modules: SearchGroup<ModuleHit>
	/** Named by their CIDR; `label` is their own name. */
	subnets: SearchGroup<TenantHit & { label: string | null }>
}

const GROUP_LIMIT = 10
const SOFTWARE_LIMIT = 5
const MATCH_LENGTH = 80

/** Matches a MAC or IP address of a port (`interfaces` / `vm_interfaces` columns). */
function addressCondition(
	query: string,
	port: typeof interfaces | typeof vm_interfaces,
): SQL | undefined {
	return and(
		hasPortAddress(port),
		or(
			searchCondition(query, [port.mac, sql`array_to_string(${port.ip_addresses}, ' ')`]),
			macSearchCondition(query, port.mac),
		),
	)
}

/** One line of at most `MATCH_LENGTH` characters around the match, cuts marked `…`. */
function excerpt(text: string, query: string): string {
	const line = text.replace(/[\r\n\t]+/g, ' ').trim()
	if (line.length <= MATCH_LENGTH) {
		return line
	}
	const width = MATCH_LENGTH - 2
	const at = Math.max(line.toLowerCase().indexOf(query.toLowerCase()), 0)
	// Center the match, never starting past it.
	const before = Math.max(Math.floor((width - query.length) / 2), 0)
	const start = Math.max(Math.min(at - before, line.length - width), 0)
	const end = start + width
	return `${start > 0 ? '…' : ''}${line.slice(start, end)}${end < line.length ? '…' : ''}`
}

function groupOf<T>(items: T[]): SearchGroup<T> {
	return { items, total: items.length }
}

/**
 * Tenant of the object an `object_modules` row (`"om"`) belongs to; both
 * queries below join `devices` and `virtual_machines` for it.
 */
const moduleTenant: SQL = sql`case when "om"."device_id" is not null
	then ${devices.tenant_id} else ${virtual_machines.tenant_id} end`

/** Names of installed software matching `query`, grouped ignoring case. */
function searchSoftware(
	query: string,
	scopeTenantIds: readonly number[] | undefined,
): Promise<{ name: string }[]> {
	return getDb()
		.select({ name: sql<string>`mode() within group (order by "app"."name")` })
		.from(sql`${object_modules} as "om" cross join ${installedSoftware()} as "app"`)
		.leftJoin(devices, eq(devices.id, sql`"om"."device_id"`))
		.leftJoin(virtual_machines, eq(virtual_machines.id, sql`"om"."virtual_machine_id"`))
		.where(
			and(
				searchCondition(query, [sql`"app"."name"`]),
				scopeCondition(moduleTenant, scopeTenantIds),
			),
		)
		.groupBy(sql`lower("app"."name")`)
		.orderBy(
			sql`count(distinct ("om"."device_id", "om"."virtual_machine_id")) desc`,
			sql`lower("app"."name")`,
		)
		.limit(SOFTWARE_LIMIT)
}

/** Devices and VMs with module text matching `query`. */
async function searchModules(
	query: string,
	scopeTenantIds: readonly number[] | undefined,
): Promise<ModuleHit[]> {
	const name = sql<string>`coalesce(${devices.name}, ${virtual_machines.name})`
	const id = sql<number>`coalesce("om"."device_id", "om"."virtual_machine_id")`
	const rows = await getDb()
		.select({
			kind: sql<ModuleTarget>`case when "om"."device_id" is not null then 'device' else 'vm' end`,
			id,
			name,
			module: sql<ModuleKey>`"om"."module"`,
			match: sql<string>`"hit"."value"`,
			tenant_name: tenants.name,
		})
		.from(sql`${object_modules} as "om" cross join ${moduleTextMatch(query)} as "hit"`)
		.leftJoin(devices, eq(devices.id, sql`"om"."device_id"`))
		.leftJoin(virtual_machines, eq(virtual_machines.id, sql`"om"."virtual_machine_id"`))
		.leftJoin(tenants, eq(tenants.id, moduleTenant))
		.where(scopeCondition(moduleTenant, scopeTenantIds))
		.orderBy(asc(name), asc(id), sql`"om"."device_id"`, sql`"om"."module"`)
		.limit(GROUP_LIMIT)
	return rows.map((row) => ({ ...row, match: excerpt(row.match, query) }))
}

/**
 * Cross-entity substring search over name/device_id/serial columns, port
 * addresses and module data of devices and VMs, backing the client's command
 * palette. Only entities with a detail page are searched; `software` lists
 * installed application names instead.
 * Tenants are documentation labels only, so one flat query spans every
 * group — no row-level isolation applies. Each group caps at 10 hits
 * (`software` at 5); an empty query returns empty groups instead of the whole
 * inventory.
 *
 * `scopeTenantIds` limits scoped editors/viewers to their tenants, strictly:
 * the tenants group returns only the scope tenants, the other groups return
 * scope rows only (shared `NULL` rows excluded).
 */
export async function globalSearch(
	q: string,
	scopeTenantIds?: readonly number[],
): Promise<GlobalSearchResponse> {
	const query = q.trim()
	if (!query) {
		return {
			q: '',
			tenants: groupOf([]),
			sites: groupOf([]),
			racks: groupOf([]),
			devices: groupOf([]),
			virtual_machines: groupOf([]),
			clusters: groupOf([]),
			software: groupOf([]),
			modules: groupOf([]),
			subnets: groupOf([]),
		}
	}
	const db = getDb()
	const inScope = (column: PgColumn): SQL | undefined => scopeCondition(column, scopeTenantIds)

	// Independent groups: run them concurrently.
	const [
		tenantRows,
		siteRows,
		rackRows,
		deviceRows,
		vmRows,
		clusterRows,
		softwareRows,
		moduleRows,
		subnetRows,
	] = await Promise.all([
		db
			.select({ id: tenants.id, name: tenants.name })
			.from(tenants)
			.where(
				and(
					searchCondition(query, [tenants.name, tenants.customer_number]),
					inScope(tenants.id),
				),
			)
			.orderBy(asc(tenants.name), asc(tenants.id))
			.limit(GROUP_LIMIT),
		db
			.select({ id: sites.id, name: sites.name, tenant_name: tenants.name })
			.from(sites)
			.leftJoin(tenants, eq(tenants.id, sites.tenant_id))
			.where(and(searchCondition(query, [sites.name]), inScope(sites.tenant_id)))
			.orderBy(asc(sites.name), asc(sites.id))
			.limit(GROUP_LIMIT),
		db
			.select({ id: racks.id, name: racks.name, tenant_name: tenants.name })
			.from(racks)
			.leftJoin(tenants, eq(tenants.id, racks.tenant_id))
			.where(and(searchCondition(query, [racks.name]), inScope(racks.tenant_id)))
			.orderBy(asc(racks.name), asc(racks.id))
			.limit(GROUP_LIMIT),
		db
			.select({
				id: devices.id,
				name: devices.name,
				device_id: devices.device_id,
				tenant_name: tenants.name,
			})
			.from(devices)
			.leftJoin(tenants, eq(tenants.id, devices.tenant_id))
			.where(
				and(
					or(
						searchCondition(query, [devices.name, devices.device_id, devices.serial]),
						deviceIdSearchCondition(query, devices.device_id),
						exists(
							db
								.select({ one: sql`1` })
								.from(interfaces)
								.where(
									and(
										eq(interfaces.device_id, devices.id),
										addressCondition(query, interfaces),
									),
								),
						),
					),
					inScope(devices.tenant_id),
				),
			)
			.orderBy(asc(devices.name), asc(devices.id))
			.limit(GROUP_LIMIT),
		db
			.select({
				id: virtual_machines.id,
				name: virtual_machines.name,
				tenant_name: tenants.name,
			})
			.from(virtual_machines)
			.leftJoin(tenants, eq(tenants.id, virtual_machines.tenant_id))
			.where(
				and(
					or(
						searchCondition(query, [virtual_machines.name]),
						exists(
							db
								.select({ one: sql`1` })
								.from(vm_interfaces)
								.where(
									and(
										eq(vm_interfaces.vm_id, virtual_machines.id),
										addressCondition(query, vm_interfaces),
									),
								),
						),
					),
					inScope(virtual_machines.tenant_id),
				),
			)
			.orderBy(asc(virtual_machines.name), asc(virtual_machines.id))
			.limit(GROUP_LIMIT),
		db
			.select({ id: clusters.id, name: clusters.name, tenant_name: tenants.name })
			.from(clusters)
			.leftJoin(tenants, eq(tenants.id, clusters.tenant_id))
			.where(and(searchCondition(query, [clusters.name]), inScope(clusters.tenant_id)))
			.orderBy(asc(clusters.name), asc(clusters.id))
			.limit(GROUP_LIMIT),
		searchSoftware(query, scopeTenantIds),
		searchModules(query, scopeTenantIds),
		db
			.select({
				id: subnets.id,
				name: subnets.cidr,
				label: subnets.name,
				tenant_name: tenants.name,
			})
			.from(subnets)
			.leftJoin(tenants, eq(tenants.id, subnets.tenant_id))
			.where(and(subnetSearch(query), inScope(subnets.tenant_id)))
			.orderBy(asc(subnets.cidr), asc(subnets.id))
			.limit(GROUP_LIMIT),
	])

	return {
		q: query,
		tenants: groupOf(tenantRows),
		sites: groupOf(siteRows),
		racks: groupOf(rackRows),
		devices: groupOf(deviceRows),
		virtual_machines: groupOf(vmRows),
		clusters: groupOf(clusterRows),
		software: groupOf(softwareRows),
		modules: groupOf(moduleRows),
		subnets: groupOf(subnetRows),
	}
}
