import { and, asc, eq, exists, or, type SQL, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import {
	clusters,
	devices,
	hasPortAddress,
	interfaces,
	racks,
	sites,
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

export interface GlobalSearchResponse {
	q: string
	tenants: SearchGroup<{ id: number; name: string }>
	sites: SearchGroup<TenantHit>
	racks: SearchGroup<TenantHit>
	devices: SearchGroup<TenantHit & { device_id: string | null }>
	virtual_machines: SearchGroup<TenantHit>
	clusters: SearchGroup<TenantHit>
}

const GROUP_LIMIT = 10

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

function groupOf<T>(items: T[]): SearchGroup<T> {
	return { items, total: items.length }
}

/**
 * Cross-entity substring search over name/device_id/serial columns, backing
 * the client's command palette. Only entities with a detail page are searched.
 * Tenants are documentation labels only, so one flat query spans every
 * group — no row-level isolation applies. Each group caps at 10 hits;
 * an empty query returns empty groups instead of the whole inventory.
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
		}
	}
	const db = getDb()
	const inScope = (column: PgColumn): SQL | undefined => scopeCondition(column, scopeTenantIds)

	// Independent groups: run them concurrently.
	const [tenantRows, siteRows, rackRows, deviceRows, vmRows, clusterRows] = await Promise.all([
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
	])

	return {
		q: query,
		tenants: groupOf(tenantRows),
		sites: groupOf(siteRows),
		racks: groupOf(rackRows),
		devices: groupOf(deviceRows),
		virtual_machines: groupOf(vmRows),
		clusters: groupOf(clusterRows),
	}
}
