import { Result } from 'better-result'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { WIFI_KINDS } from 'shared/src/ports'
import type {
	WirelessLinkJson,
	WirelessMemberJson,
	WirelessMembership,
	WirelessNetworkCreate,
	WirelessNetworkUpdate,
	WirelessRole,
} from 'shared/src/schemas'
import {
	devices,
	interfaces,
	sites,
	tenants,
	wireless_memberships,
	wireless_networks,
} from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import { ConflictError, NotFoundError, ValidationError } from './errors'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	countWhere,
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

export type WirelessNetworkRow = typeof wireless_networks.$inferSelect

/** A list row: the network with its access point and client port counts. */
export type WirelessNetworkListRow = WirelessNetworkRow & { aps: number; clients: number }

const SSID_IN_USE = 'This SSID already exists for the tenant and site'

const memberCount = (role: WirelessRole): ReturnType<typeof countWhere> =>
	countWhere(
		wireless_memberships.wireless_network_id,
		wireless_networks.id,
		eq(wireless_memberships.role, role),
	)

const counts = { aps: memberCount('ap'), clients: memberCount('client') }

export interface WirelessNetworkListParams extends ListParams, TenantFilterParams {
	site?: number[]
	sort: 'name' | 'site' | 'security' | 'vlan' | 'tenant' | 'aps' | 'clients'
	order: 'asc' | 'desc'
}

export async function listWirelessNetworks(
	params: WirelessNetworkListParams,
): Promise<Page<WirelessNetworkListRow>> {
	const where = and(
		searchCondition(params.search, [wireless_networks.name, wireless_networks.description]),
		params.site ? inArray(wireless_networks.site_id, params.site) : undefined,
		...tenantConditions(wireless_networks.tenant_id, params),
	)
	const orderColumn = {
		name: wireless_networks.name,
		site: sites.name,
		security: wireless_networks.security,
		vlan: wireless_networks.vlan,
		tenant: tenants.name,
		aps: counts.aps,
		clients: counts.clients,
	}[params.sort]
	return await pageRows(
		wireless_networks,
		where,
		[
			orderOf(orderColumn, params.order),
			asc(wireless_networks.name),
			asc(wireless_networks.id),
		],
		params,
		counts,
		[
			[sites, eq(sites.id, wireless_networks.site_id)],
			[tenants, eq(tenants.id, wireless_networks.tenant_id)],
		],
	)
}

export function getWirelessNetwork(id: number): Promise<Result<WirelessNetworkRow, Error>> {
	return findById(wireless_networks, id, 'Wireless network not found')
}

/** The site must exist and belong to the network's tenant; null passes. */
async function checkSite(
	siteId: number | null | undefined,
	tenantId: number,
): Promise<Result<undefined, Error>> {
	if (siteId === null || siteId === undefined) {
		return Result.ok(undefined)
	}
	const [site] = await getDb()
		.select({ tenant_id: sites.tenant_id })
		.from(sites)
		.where(eq(sites.id, siteId))
	if (!site) {
		return Result.err(new NotFoundError('Site not found'))
	}
	return site.tenant_id === tenantId
		? Result.ok(undefined)
		: Result.err(new ConflictError('The site belongs to another tenant'))
}

export async function createWirelessNetwork(
	input: Omit<WirelessNetworkCreate, 'tenant_id'> & { tenant_id?: number | null },
): Promise<Result<WirelessNetworkRow, Error>> {
	const tenantId = input.tenant_id
	if (tenantId === undefined || tenantId === null) {
		return Result.err(new ValidationError('A wireless network needs a tenant'))
	}
	for (const guard of await Promise.all([
		checkExists(tenants, tenantId, 'Tenant not found'),
		checkSite(input.site_id, tenantId),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const row: Omit<WirelessNetworkRow, 'id'> = {
		tenant_id: tenantId,
		site_id: input.site_id ?? null,
		name: input.name,
		security: input.security,
		bands: input.bands,
		vlan: input.vlan,
		hidden: input.hidden,
		guest: input.guest,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb()
					.insert(wireless_networks)
					.values(row)
					.returning({ id: wireless_networks.id }),
			),
		SSID_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('wireless_network', await getWirelessNetwork(id.value))
}

/** A narrower site drops the members of devices elsewhere (`pruneWirelessMemberships`). */
export async function updateWirelessNetwork(
	id: number,
	input: WirelessNetworkUpdate,
): Promise<Result<WirelessNetworkRow, Error>> {
	const current = await getWirelessNetwork(id)
	if (Result.isError(current)) {
		return current
	}
	const site = await checkSite(input.site_id, current.value.tenant_id)
	if (Result.isError(site)) {
		return site
	}
	const patch = pickDefined(input, [
		'name',
		'site_id',
		'security',
		'bands',
		'vlan',
		'hidden',
		'guest',
		'description',
		'comments',
	])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					await getDb()
						.update(wireless_networks)
						.set(patch)
						.where(eq(wireless_networks.id, id))
					if (patch.site_id !== undefined && patch.site_id !== current.value.site_id) {
						await pruneWirelessMemberships()
					}
				}),
			SSID_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('wireless_network', current.value, await getWirelessNetwork(id))
}

/** Deleting a network removes its memberships (cascade); the ports stay. */
export async function deleteWirelessNetwork(
	id: number,
): Promise<Result<WirelessNetworkRow, Error>> {
	const current = await getWirelessNetwork(id)
	if (Result.isError(current)) {
		return current
	}
	const deleted = await tryWrite(() =>
		getDb().delete(wireless_networks).where(eq(wireless_networks.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('wireless_network', current.value)
}

/** Ports of a network with their devices, access points first. */
export async function listWirelessMembers(
	id: number,
): Promise<Result<WirelessMemberJson[], Error>> {
	const network = await getWirelessNetwork(id)
	if (Result.isError(network)) {
		return network
	}
	const rows = await getDb()
		.select({
			id: interfaces.id,
			interface_name: interfaces.name,
			device_id: devices.id,
			device_name: devices.name,
			role: wireless_memberships.role,
			mac: interfaces.mac,
			ip_mode: interfaces.ip_mode,
			ip_addresses: interfaces.ip_addresses,
		})
		.from(wireless_memberships)
		.innerJoin(interfaces, eq(interfaces.id, wireless_memberships.interface_id))
		.innerJoin(devices, eq(devices.id, interfaces.device_id))
		.where(eq(wireless_memberships.wireless_network_id, id))
		.orderBy(asc(wireless_memberships.role), asc(devices.name), asc(interfaces.id))
	return Result.ok(rows)
}

const WIFI_KIND_LIST: string[] = [...WIFI_KINDS]

/**
 * Removes memberships that no longer match: the port is no Wi-Fi port, or its
 * device left the network's tenant or site. Runs on the caller's `getDb()`
 * (its transaction), after a device, port or network change.
 */
export async function pruneWirelessMemberships(): Promise<void> {
	await getDb().execute(sql`
		delete from ${wireless_memberships} m
		using ${interfaces} i, ${devices} d, ${wireless_networks} n
		where i.id = m.interface_id
		and d.id = i.device_id
		and n.id = m.wireless_network_id
		and (
			i.side is not null
			or not (i.kind in (${sql.join(
				WIFI_KIND_LIST.map((kind) => sql`${kind}`),
				sql`, `,
			)}))
			or d.tenant_id is distinct from n.tenant_id
			or (n.site_id is not null and d.site_id is distinct from n.site_id)
		)
	`)
}

/** Memberships of a port, in a stable order (for change snapshots). */
export async function membershipsOf(interfaceId: number): Promise<WirelessMembership[]> {
	return await getDb()
		.select({
			wireless_network_id: wireless_memberships.wireless_network_id,
			role: wireless_memberships.role,
		})
		.from(wireless_memberships)
		.where(eq(wireless_memberships.interface_id, interfaceId))
		.orderBy(asc(wireless_memberships.wireless_network_id), asc(wireless_memberships.role))
}

/**
 * Checks a port's new memberships: only Wi-Fi ports (no patch-panel side)
 * take part, and only in networks of their device's tenant and, when the
 * network names one, site.
 */
export async function checkMemberships(
	port: { kind: string; side: string | null },
	device: { tenant_id: number | null; site_id: number | null },
	memberships: readonly WirelessMembership[],
): Promise<Result<undefined, Error>> {
	if (memberships.length === 0) {
		return Result.ok(undefined)
	}
	if (port.side !== null || !WIFI_KINDS.has(port.kind)) {
		return Result.err(new ConflictError('Only Wi-Fi ports take part in wireless networks'))
	}
	const ids = [...new Set(memberships.map((m) => m.wireless_network_id))]
	const networks = await getDb()
		.select({
			id: wireless_networks.id,
			tenant_id: wireless_networks.tenant_id,
			site_id: wireless_networks.site_id,
		})
		.from(wireless_networks)
		.where(inArray(wireless_networks.id, ids))
	if (networks.length !== ids.length) {
		return Result.err(new NotFoundError('Wireless network not found'))
	}
	for (const network of networks) {
		if (network.tenant_id !== device.tenant_id) {
			return Result.err(
				new ConflictError('The wireless network belongs to another tenant than the device'),
			)
		}
		if (network.site_id !== null && network.site_id !== device.site_id) {
			return Result.err(
				new ConflictError('The wireless network belongs to another site than the device'),
			)
		}
	}
	return Result.ok(undefined)
}

/** Replaces a port's memberships. Runs on the caller's `getDb()` (its transaction). */
export async function writeMemberships(
	interfaceId: number,
	memberships: readonly WirelessMembership[],
): Promise<void> {
	const db = getDb()
	await db.delete(wireless_memberships).where(eq(wireless_memberships.interface_id, interfaceId))
	if (memberships.length > 0) {
		await db.insert(wireless_memberships).values(
			memberships.map((m) => ({
				interface_id: interfaceId,
				wireless_network_id: m.wireless_network_id,
				role: m.role,
			})),
		)
	}
}

/**
 * Networks of the given ports of device `deviceId`, each with the devices on
 * the other role (other devices only): the access points a client sees, the
 * clients an access point serves.
 */
export async function wirelessLinksOf(
	deviceId: number,
	interfaceIds: readonly number[],
): Promise<Map<number, WirelessLinkJson[]>> {
	const out = new Map<number, WirelessLinkJson[]>()
	if (interfaceIds.length === 0) {
		return out
	}
	const db = getDb()
	const own = await db
		.select({
			interface_id: wireless_memberships.interface_id,
			wireless_network_id: wireless_memberships.wireless_network_id,
			role: wireless_memberships.role,
			name: wireless_networks.name,
		})
		.from(wireless_memberships)
		.innerJoin(
			wireless_networks,
			eq(wireless_networks.id, wireless_memberships.wireless_network_id),
		)
		.where(inArray(wireless_memberships.interface_id, [...interfaceIds]))
		.orderBy(asc(wireless_networks.name), asc(wireless_networks.id))
	if (own.length === 0) {
		return out
	}
	const others = await db
		.selectDistinct({
			wireless_network_id: wireless_memberships.wireless_network_id,
			role: wireless_memberships.role,
			device_id: devices.id,
			device_name: devices.name,
		})
		.from(wireless_memberships)
		.innerJoin(interfaces, eq(interfaces.id, wireless_memberships.interface_id))
		.innerJoin(devices, eq(devices.id, interfaces.device_id))
		.where(
			inArray(wireless_memberships.wireless_network_id, [
				...new Set(own.map((row) => row.wireless_network_id)),
			]),
		)
		.orderBy(asc(devices.name), asc(devices.id))
	for (const row of own) {
		const peers = others
			.filter(
				(other) =>
					other.wireless_network_id === row.wireless_network_id &&
					other.role !== row.role &&
					other.device_id !== deviceId,
			)
			.map(({ device_id, device_name }) => ({ device_id, device_name }))
		const list = out.get(row.interface_id) ?? []
		list.push({
			wireless_network_id: row.wireless_network_id,
			name: row.name,
			role: row.role,
			peers,
		})
		out.set(row.interface_id, list)
	}
	return out
}
