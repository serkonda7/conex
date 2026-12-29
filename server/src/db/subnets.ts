import { Result } from 'better-result'
import { and, asc, eq, inArray, or, type SQL, sql } from 'drizzle-orm'
import {
	type Cidr,
	cidrContains,
	type Ip,
	type IpRangeInput,
	type IpReservationInput,
	parseCidr,
	parseIp,
	type SubnetCreate,
	type SubnetDetailJson,
	type SubnetStatus,
	type SubnetUpdate,
	type SubnetUsageJson,
	usableSpan,
} from 'shared/src/schemas'
import { ip_ranges, ip_reservations, sites, subnets, tenants, vlans } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import { ConflictError, NotFoundError, ValidationError } from './errors'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	findById,
	findOne,
	insertedId,
	insertedRow,
	isPatchEmpty,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	tenantConditions,
	tryWrite,
} from './list'
import { depthOf, detailOf, loadAddressPlan, netOf, nextAddress, usageOf } from './subnet_usage'
import { checkTenantSite, getVlan } from './vlans'

export type SubnetRow = typeof subnets.$inferSelect
export type IpRangeRow = typeof ip_ranges.$inferSelect
export type IpReservationRow = typeof ip_reservations.$inferSelect

/** A list row: the subnet with its VLAN, nesting depth and occupancy. */
export type SubnetListRow = SubnetRow & {
	vlan_vid: number | null
	vlan_name: string | null
	depth: number
	usage: SubnetUsageJson
}

const CIDR_IN_USE = 'This subnet already exists for the tenant and site'
const ADDRESS_RESERVED = 'This address is already reserved'

/** Matches name, description and CIDR text; an IP address or subnet also finds what contains it. */
export function subnetSearch(search: string): SQL | undefined {
	const term = search.trim()
	const net = parseCidr(term) ?? parseIp(term)
	return or(
		searchCondition(term, [
			subnets.name,
			subnets.description,
			// `text(inet)` always appends the prefix length.
			sql`${subnets.cidr}::text`,
		]),
		net === null ? undefined : sql`${subnets.cidr} >>= ${term}::inet`,
	)
}

export interface SubnetListParams extends ListParams, TenantFilterParams {
	site?: number[]
	vlan?: number[]
	status?: SubnetStatus[]
	sort: 'cidr' | 'name' | 'vlan' | 'site' | 'status' | 'tenant'
	order: 'asc' | 'desc'
}

export async function listSubnets(params: SubnetListParams): Promise<Page<SubnetListRow>> {
	const where = and(
		subnetSearch(params.search),
		params.site ? inArray(subnets.site_id, params.site) : undefined,
		params.vlan ? inArray(subnets.vlan_id, params.vlan) : undefined,
		params.status ? inArray(subnets.status, params.status) : undefined,
		...tenantConditions(subnets.tenant_id, params),
	)
	const orderColumn = {
		cidr: subnets.cidr,
		name: subnets.name,
		vlan: vlans.vid,
		site: sites.name,
		status: subnets.status,
		tenant: tenants.name,
	}[params.sort]
	const page = await pageRows(
		subnets,
		where,
		[
			// Keeps the subnets of one tenant together, so nested ones follow their parent.
			...(params.sort === 'cidr' ? [asc(tenants.name), asc(subnets.tenant_id)] : []),
			orderOf(orderColumn, params.order),
			asc(subnets.cidr),
			asc(subnets.id),
		],
		params,
		{},
		[
			[vlans, eq(vlans.id, subnets.vlan_id)],
			[sites, eq(sites.id, subnets.site_id)],
			[tenants, eq(tenants.id, subnets.tenant_id)],
		],
	)
	const vlanIds = page.items.flatMap((row) => row.vlan_id ?? [])
	const [plan, vlanRows] = await Promise.all([
		loadAddressPlan(page.items.map((row) => row.tenant_id)),
		vlanIds.length === 0
			? []
			: getDb()
					.select({ id: vlans.id, vid: vlans.vid, name: vlans.name })
					.from(vlans)
					.where(inArray(vlans.id, vlanIds)),
	])
	return {
		...page,
		items: page.items.flatMap((row) => {
			// Deleted since the page was read.
			const net = netOf(plan, row.id)
			if (!net) {
				return []
			}
			const vlan = vlanRows.find(({ id }) => id === row.vlan_id)
			return {
				...row,
				vlan_vid: vlan?.vid ?? null,
				vlan_name: vlan?.name ?? null,
				depth: depthOf(plan, net),
				usage: usageOf(plan, net),
			}
		}),
	}
}

export function getSubnet(id: number): Promise<Result<SubnetRow, Error>> {
	return findById(subnets, id, 'Subnet not found')
}

export async function getSubnetDetail(subnet: SubnetRow): Promise<Result<SubnetDetailJson, Error>> {
	const plan = await loadAddressPlan([subnet.tenant_id])
	const net = netOf(plan, subnet.id)
	return net ? Result.ok(detailOf(plan, net)) : Result.err(new NotFoundError('Subnet not found'))
}

/** The next free address with the subnet's prefix length. */
export async function getNextAddress(
	subnet: SubnetRow,
	exclude: readonly string[],
): Promise<Result<{ address: string }, Error>> {
	if (subnet.status === 'container') {
		return Result.err(new ConflictError('A container holds subnets, not addresses'))
	}
	const plan = await loadAddressPlan([subnet.tenant_id])
	const net = netOf(plan, subnet.id)
	const address = net ? nextAddress(plan, net, exclude) : null
	return net && address !== null
		? Result.ok({ address: `${address}/${net.cidr.prefix}` })
		: Result.err(new ConflictError('No free address in this subnet'))
}

/** The VLAN must exist, belong to the tenant and, when it has a site, to the subnet's site. */
async function checkVlan(
	vlanId: number | null,
	tenantId: number,
	siteId: number | null,
): Promise<Result<undefined, Error>> {
	if (vlanId === null) {
		return Result.ok(undefined)
	}
	const vlan = await getVlan(vlanId)
	if (Result.isError(vlan)) {
		return vlan
	}
	if (vlan.value.tenant_id !== tenantId) {
		return Result.err(new ConflictError('The VLAN belongs to another tenant'))
	}
	return vlan.value.site_id === null || vlan.value.site_id === siteId
		? Result.ok(undefined)
		: Result.err(new ConflictError('The VLAN belongs to another site'))
}

function isUsable(cidr: Cidr, ip: Ip | null): boolean {
	const usable = usableSpan(cidr)
	return (
		ip !== null &&
		ip.family === cidr.family &&
		usable.start <= ip.value &&
		ip.value <= usable.end
	)
}

function checkGateway(cidrText: string, gateway: string | null): Result<undefined, Error> {
	const cidr = parseCidr(cidrText)
	return gateway === null || (cidr && isUsable(cidr, parseIp(gateway)))
		? Result.ok(undefined)
		: Result.err(new ValidationError('The gateway is not a usable address of the subnet'))
}

export async function createSubnet(
	input: Omit<SubnetCreate, 'tenant_id'> & { tenant_id?: number | null },
): Promise<Result<SubnetRow, Error>> {
	const tenantId = input.tenant_id
	if (tenantId === undefined || tenantId === null) {
		return Result.err(new ValidationError('A subnet needs a tenant'))
	}
	const row: Omit<SubnetRow, 'id'> = {
		tenant_id: tenantId,
		site_id: input.site_id ?? null,
		vlan_id: input.vlan_id ?? null,
		cidr: input.cidr,
		name: input.name || null,
		status: input.status,
		gateway: input.gateway,
		dns_servers: input.dns_servers,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	for (const guard of await Promise.all([
		checkGateway(row.cidr, row.gateway),
		checkExists(tenants, tenantId, 'Tenant not found'),
		checkTenantSite(row.site_id, tenantId),
		checkVlan(row.vlan_id, tenantId, row.site_id),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const id = await tryWrite(
		async () =>
			insertedId(await getDb().insert(subnets).values(row).returning({ id: subnets.id })),
		CIDR_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('subnet', await getSubnet(id.value))
}

/**
 * Runs `write` with the subnet row locked, so concurrent changes of its
 * address space, ranges and reservations cannot contradict each other.
 */
async function withSubnet<T>(
	id: number,
	write: (subnet: SubnetRow, cidr: Cidr) => Promise<Result<T, Error>>,
	onUnique?: string,
): Promise<Result<T, Error>> {
	const written = await tryWrite(
		() =>
			withTransaction(async () => {
				const [subnet] = await getDb()
					.select()
					.from(subnets)
					.where(eq(subnets.id, id))
					.for('update')
				const cidr = subnet && parseCidr(subnet.cidr)
				return subnet && cidr
					? await write(subnet, cidr)
					: Result.err(new NotFoundError('Subnet not found'))
			}),
		onUnique,
	)
	return Result.isError(written) ? written : (written.value as Result<T, Error>)
}

/** Ranges and reservations must stay inside a changed address space. */
async function checkContents(id: number, cidr: Cidr): Promise<Result<undefined, Error>> {
	const [ranges, reservations] = await Promise.all([
		getDb().select().from(ip_ranges).where(eq(ip_ranges.subnet_id, id)),
		getDb().select().from(ip_reservations).where(eq(ip_reservations.subnet_id, id)),
	])
	const inside = (text: string): boolean => {
		const ip = parseIp(text)
		return ip !== null && cidrContains(cidr, ip)
	}
	return ranges.every((r) => inside(r.start_ip) && inside(r.end_ip)) &&
		reservations.every((r) => isUsable(cidr, parseIp(r.address)))
		? Result.ok(undefined)
		: Result.err(new ConflictError('Ranges or reservations lie outside the new subnet'))
}

export async function updateSubnet(
	id: number,
	input: SubnetUpdate,
): Promise<Result<SubnetRow, Error>> {
	const saved = await withSubnet(
		id,
		async (current): Promise<Result<SubnetRow, Error>> => {
			const patch = pickDefined({ ...input, name: input.name === '' ? null : input.name }, [
				'cidr',
				'name',
				'site_id',
				'vlan_id',
				'status',
				'gateway',
				'dns_servers',
				'description',
				'comments',
			])
			const next: SubnetRow = { ...current, ...patch }
			const cidr = parseCidr(next.cidr)
			for (const check of [
				(): Result<undefined, Error> => checkGateway(next.cidr, next.gateway),
				(): Promise<Result<undefined, Error>> =>
					checkTenantSite(input.site_id, current.tenant_id),
				(): Promise<Result<undefined, Error>> =>
					checkVlan(next.vlan_id, current.tenant_id, next.site_id),
				(): Promise<Result<undefined, Error>> | Result<undefined, Error> =>
					cidr && next.cidr !== current.cidr
						? checkContents(id, cidr)
						: Result.ok(undefined),
			]) {
				const valid = await check()
				if (Result.isError(valid)) {
					return valid
				}
			}
			if (!isPatchEmpty(patch)) {
				await getDb().update(subnets).set(patch).where(eq(subnets.id, id))
			}
			return await logUpdate('subnet', current, await getSubnet(id))
		},
		CIDR_IN_USE,
	)
	return saved
}

/** Ranges and reservations go with the subnet; smaller subnets stay. */
export async function deleteSubnet(id: number): Promise<Result<SubnetRow, Error>> {
	const current = await getSubnet(id)
	if (Result.isError(current)) {
		return current
	}
	const deleted = await tryWrite(() => getDb().delete(subnets).where(eq(subnets.id, id)))
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('subnet', current.value)
}

/** The range lies in the subnet and overlaps none of the others. */
async function checkRange(
	cidr: Cidr,
	subnetId: number,
	input: IpRangeInput,
	itemId?: number,
): Promise<Result<undefined, Error>> {
	const start = parseIp(input.start_ip)
	const end = parseIp(input.end_ip)
	if (!(start && end && cidrContains(cidr, start) && cidrContains(cidr, end))) {
		return Result.err(new ValidationError('The range lies outside the subnet'))
	}
	if (start.value > end.value) {
		return Result.err(new ValidationError('The range ends before it starts'))
	}
	const others = await getDb().select().from(ip_ranges).where(eq(ip_ranges.subnet_id, subnetId))
	const overlap = others.find((other) => {
		const from = parseIp(other.start_ip)
		const to = parseIp(other.end_ip)
		return (
			other.id !== itemId && from && to && from.value <= end.value && start.value <= to.value
		)
	})
	return overlap
		? Result.err(
				new ConflictError(`Overlaps the range ${overlap.start_ip} – ${overlap.end_ip}`),
			)
		: Result.ok(undefined)
}

const RANGE_NOT_FOUND = 'IP range not found'
const RESERVATION_NOT_FOUND = 'Reservation not found'

/** Creates a range, or replaces `itemId`. */
export function saveRange(
	subnetId: number,
	input: IpRangeInput,
	itemId?: number,
): Promise<Result<IpRangeRow, Error>> {
	return withSubnet(subnetId, async (_, cidr): Promise<Result<IpRangeRow, Error>> => {
		const db = getDb()
		const valid = await checkRange(cidr, subnetId, input, itemId)
		if (Result.isError(valid)) {
			return valid
		}
		const values = { ...input, description: input.description ?? null }
		if (itemId === undefined) {
			const rows = await db
				.insert(ip_ranges)
				.values({ ...values, subnet_id: subnetId })
				.returning()
			return await logCreate('ip_range', Result.ok(insertedRow(rows)))
		}
		const own = and(eq(ip_ranges.id, itemId), eq(ip_ranges.subnet_id, subnetId))
		const current = await findOne(ip_ranges, own)
		if (!current) {
			return Result.err(new NotFoundError(RANGE_NOT_FOUND))
		}
		const rows = await db.update(ip_ranges).set(values).where(own).returning()
		return await logUpdate('ip_range', current, Result.ok(insertedRow(rows)))
	})
}

export async function deleteRange(
	subnetId: number,
	itemId: number,
): Promise<Result<IpRangeRow, Error>> {
	const deleted = await tryWrite(() =>
		getDb()
			.delete(ip_ranges)
			.where(and(eq(ip_ranges.id, itemId), eq(ip_ranges.subnet_id, subnetId)))
			.returning(),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	const [row] = deleted.value
	return row ? await logDelete('ip_range', row) : Result.err(new NotFoundError(RANGE_NOT_FOUND))
}

/** Creates a reservation, or replaces `itemId`. */
export function saveReservation(
	subnetId: number,
	input: IpReservationInput,
	itemId?: number,
): Promise<Result<IpReservationRow, Error>> {
	return withSubnet(
		subnetId,
		async (_, cidr): Promise<Result<IpReservationRow, Error>> => {
			const db = getDb()
			if (!isUsable(cidr, parseIp(input.address))) {
				return Result.err(new ValidationError('Not a usable address of the subnet'))
			}
			const values = {
				...input,
				mac: input.mac ?? null,
				description: input.description ?? null,
			}
			if (itemId === undefined) {
				const rows = await db
					.insert(ip_reservations)
					.values({ ...values, subnet_id: subnetId })
					.returning()
				return await logCreate('ip_reservation', Result.ok(insertedRow(rows)))
			}
			const own = and(eq(ip_reservations.id, itemId), eq(ip_reservations.subnet_id, subnetId))
			const current = await findOne(ip_reservations, own)
			if (!current) {
				return Result.err(new NotFoundError(RESERVATION_NOT_FOUND))
			}
			const rows = await db.update(ip_reservations).set(values).where(own).returning()
			return await logUpdate('ip_reservation', current, Result.ok(insertedRow(rows)))
		},
		ADDRESS_RESERVED,
	)
}

export async function deleteReservation(
	subnetId: number,
	itemId: number,
): Promise<Result<IpReservationRow, Error>> {
	const deleted = await tryWrite(() =>
		getDb()
			.delete(ip_reservations)
			.where(and(eq(ip_reservations.id, itemId), eq(ip_reservations.subnet_id, subnetId)))
			.returning(),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	const [row] = deleted.value
	return row
		? await logDelete('ip_reservation', row)
		: Result.err(new NotFoundError(RESERVATION_NOT_FOUND))
}
