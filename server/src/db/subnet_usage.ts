/**
 * Occupancy of subnets, derived from the addresses on device and VM ports
 * plus the ranges and reservations of the subnets. Computed in memory over
 * one tenant's rows: a tenant has at most a few thousand addresses.
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import {
	type Cidr,
	cidrContains,
	formatCidr,
	formatIp,
	freeSpans,
	type Ip,
	type IpIssue,
	ipBits,
	ipHost,
	parseCidr,
	parseIp,
	type Span,
	type SubnetAddressJson,
	type SubnetDetailJson,
	type SubnetRefJson,
	type SubnetUsageJson,
	spanCidrs,
	spanContains,
	spanSize,
	usableSpan,
} from 'shared/src/schemas'
import {
	devices,
	hasPortAddress,
	interfaces,
	ip_ranges,
	ip_reservations,
	subnets,
	virtual_machines,
	vm_interfaces,
} from '../schema'
import { getDb } from './connection'

type SubnetRow = typeof subnets.$inferSelect
type RangeRow = typeof ip_ranges.$inferSelect
type ReservationRow = typeof ip_reservations.$inferSelect

/** Free blocks listed on a subnet's page. */
const MAX_FREE_BLOCKS = 32

/** A subnet with its parsed address space. */
interface Net {
	row: SubnetRow
	cidr: Cidr
	ranges: RangeRow[]
	reservations: ReservationRow[]
}

/** A port with a MAC or static addresses. */
interface Port {
	tenant_id: number | null
	/** null: unknown (no site, or a VM without a host device); fits every site. */
	site_id: number | null
	mac: string | null
	ref: NonNullable<SubnetAddressJson['port']>
}

/** One address of a port as it is documented there. */
interface PortAddress {
	port: Port
	ip: Ip
	prefix: number | null
}

/** All address data of some tenants. */
export interface AddressPlan {
	nets: Net[]
	ports: Port[]
	addresses: PortAddress[]
}

/** Stored values are validated, so a failed parse is a broken row. */
function parsed<T>(value: T | null, text: string): T {
	if (value === null) {
		throw new Error(`Invalid stored address: ${text}`)
	}
	return value
}

const cidrOf = (text: string): Cidr => parsed(parseCidr(text), text)
const ipOf = (text: string): Ip => parsed(parseIp(text), text)
const spanOf = (range: RangeRow): Span => ({
	start: ipOf(range.start_ip).value,
	end: ipOf(range.end_ip).value,
})

export async function loadAddressPlan(tenantIds: readonly number[]): Promise<AddressPlan> {
	if (tenantIds.length === 0) {
		return { nets: [], ports: [], addresses: [] }
	}
	const db = getDb()
	const ids = [...new Set(tenantIds)]
	const ofTenants = inArray(subnets.tenant_id, ids)
	const [subnetRows, rangeRows, reservationRows, devicePorts, vmPorts] = await Promise.all([
		db.select().from(subnets).where(ofTenants).orderBy(asc(subnets.cidr), asc(subnets.id)),
		db
			.select({ row: ip_ranges })
			.from(ip_ranges)
			.innerJoin(subnets, eq(subnets.id, ip_ranges.subnet_id))
			.where(ofTenants)
			.orderBy(asc(ip_ranges.start_ip)),
		db
			.select({ row: ip_reservations })
			.from(ip_reservations)
			.innerJoin(subnets, eq(subnets.id, ip_reservations.subnet_id))
			.where(ofTenants)
			.orderBy(asc(ip_reservations.address)),
		db
			.select({
				tenant_id: devices.tenant_id,
				site_id: devices.site_id,
				owner_id: devices.id,
				owner_name: devices.name,
				name: interfaces.name,
				mac: interfaces.mac,
				ip_addresses: interfaces.ip_addresses,
			})
			.from(interfaces)
			.innerJoin(devices, eq(devices.id, interfaces.device_id))
			.where(and(hasPortAddress(interfaces), inArray(devices.tenant_id, ids)))
			.orderBy(asc(interfaces.id)),
		db
			.select({
				tenant_id: virtual_machines.tenant_id,
				site_id: devices.site_id,
				owner_id: virtual_machines.id,
				owner_name: virtual_machines.name,
				name: vm_interfaces.name,
				mac: vm_interfaces.mac,
				ip_addresses: vm_interfaces.ip_addresses,
			})
			.from(vm_interfaces)
			.innerJoin(virtual_machines, eq(virtual_machines.id, vm_interfaces.vm_id))
			.leftJoin(devices, eq(devices.id, virtual_machines.host_device_id))
			.where(and(hasPortAddress(vm_interfaces), inArray(virtual_machines.tenant_id, ids)))
			.orderBy(asc(vm_interfaces.id)),
	])
	const nets = new Map<number, Net>(
		subnetRows.map((row) => [
			row.id,
			{ row, cidr: cidrOf(row.cidr), ranges: [], reservations: [] },
		]),
	)
	for (const { row } of rangeRows) {
		nets.get(row.subnet_id)?.ranges.push(row)
	}
	for (const { row } of reservationRows) {
		nets.get(row.subnet_id)?.reservations.push(row)
	}
	const ports: Port[] = []
	const addresses: PortAddress[] = []
	for (const [kind, rows] of [
		['device', devicePorts],
		['vm', vmPorts],
	] as const) {
		for (const { tenant_id, site_id, mac, ip_addresses, ...ref } of rows) {
			const port: Port = { tenant_id, site_id, mac, ref: { kind, ...ref } }
			ports.push(port)
			for (const text of ip_addresses) {
				const host = ipHost(text)
				addresses.push({
					port,
					ip: ipOf(host),
					prefix: host === text ? null : Number(text.slice(host.length + 1)),
				})
			}
		}
	}
	return { nets: [...nets.values()], ports, addresses }
}

/** Whether something at `siteId` (null: unknown) of `tenantId` can be part of `net`. */
function covers(net: Net, tenantId: number | null, siteId: number | null): boolean {
	return (
		net.row.tenant_id === tenantId &&
		(net.row.site_id === null || siteId === null || net.row.site_id === siteId)
	)
}

/** Whether `inner` lies in `outer`: a smaller subnet, or a site's copy of a tenant-wide one. */
function encloses(outer: Net, inner: Net): boolean {
	const wide = outer.row.site_id === null
	return (
		outer.row.tenant_id === inner.row.tenant_id &&
		(wide || outer.row.site_id === inner.row.site_id) &&
		outer.cidr.family === inner.cidr.family &&
		spanContains(outer.cidr, inner.cidr) &&
		(outer.cidr.prefix < inner.cidr.prefix ||
			(outer.cidr.prefix === inner.cidr.prefix && wide && inner.row.site_id !== null))
	)
}

export function netOf(plan: AddressPlan, id: number): Net | undefined {
	return plan.nets.find((net) => net.row.id === id)
}

/** Number of subnets around `net`. */
export function depthOf(plan: AddressPlan, net: Net): number {
	return plan.nets.filter((other) => encloses(other, net)).length
}

const insideOf = (plan: AddressPlan, net: Net): Net[] =>
	plan.nets.filter((other) => encloses(net, other))

const addressesIn = (plan: AddressPlan, net: Net): PortAddress[] =>
	plan.addresses.filter(
		({ port, ip }) => covers(net, port.tenant_id, port.site_id) && cidrContains(net.cidr, ip),
	)

/** Distinct addresses in use: ports, reservations (also of smaller subnets) and the gateway. */
function assignedValues(plan: AddressPlan, net: Net, inside: readonly Net[]): Set<bigint> {
	const values = new Set(addressesIn(plan, net).map(({ ip }) => ip.value))
	for (const { row, reservations } of [net, ...inside]) {
		for (const reservation of reservations) {
			values.add(ipOf(reservation.address).value)
		}
		if (row.gateway !== null) {
			values.add(ipOf(row.gateway).value)
		}
	}
	return values
}

/** Runs of usable addresses nothing occupies. */
function freeOf(net: Net, inside: readonly Net[], assigned: ReadonlySet<bigint>): Span[] {
	return freeSpans(usableSpan(net.cidr), [
		...inside.map(({ cidr }) => cidr),
		...net.ranges.filter(({ kind }) => kind !== 'static').map(spanOf),
		...[...assigned].map((value) => ({ start: value, end: value })),
	])
}

const safeNumber = (value: bigint): number | null =>
	value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null

export function usageOf(plan: AddressPlan, net: Net): SubnetUsageJson {
	const inside = insideOf(plan, net)
	const assigned = assignedValues(plan, net, inside)
	const size = spanSize(usableSpan(net.cidr))
	const free = freeOf(net, inside, assigned).reduce((sum, span) => sum + spanSize(span), 0n)
	return {
		size: safeNumber(size),
		free: safeNumber(free),
		assigned: assigned.size,
		percent: Number(((size - free) * 1000n) / size) / 10,
	}
}

/**
 * First free address outside `exclude`, looking in the static ranges first;
 * null when there is none.
 */
export function nextAddress(
	plan: AddressPlan,
	net: Net,
	exclude: readonly string[] = [],
): string | null {
	const inside = insideOf(plan, net)
	const taken = assignedValues(plan, net, inside)
	for (const text of exclude) {
		const ip = parseIp(ipHost(text))
		if (ip?.family === net.cidr.family) {
			taken.add(ip.value)
		}
	}
	const free = freeOf(net, inside, taken)
	const preferred = net.ranges.filter(({ kind }) => kind === 'static').map(spanOf)
	for (const range of preferred) {
		const hit = free.find((span) => span.start <= range.end && range.start <= span.end)
		if (hit) {
			const [rest] = freeSpans(range, [{ start: range.start, end: hit.start - 1n }])
			return formatIp(net.cidr.family, (rest ?? hit).start)
		}
	}
	return free[0] ? formatIp(net.cidr.family, free[0].start) : null
}

const refOf = ({ row: { id, cidr, name } }: Net): SubnetRefJson => ({ id, cidr, name })

/** Uses of the addresses in `net` but not in a smaller subnet, in address order. */
function addressRows(plan: AddressPlan, net: Net, inside: readonly Net[]): SubnetAddressJson[] {
	const { row, cidr } = net
	const usable = usableSpan(cidr)
	const dhcp = net.ranges.filter(({ kind }) => kind === 'dhcp').map(spanOf)
	const gateway = row.gateway === null ? null : ipOf(row.gateway).value
	type Use = Omit<SubnetAddressJson, 'id' | 'address' | 'gateway'> & { value: bigint }
	const direct = addressesIn(plan, net).filter(
		({ port, ip }) =>
			!inside.some(
				(other) =>
					covers(other, port.tenant_id, port.site_id) && cidrContains(other.cidr, ip),
			),
	)
	const portsAt = new Map<bigint, PortAddress[]>()
	for (const address of direct) {
		portsAt.set(address.ip.value, [...(portsAt.get(address.ip.value) ?? []), address])
	}
	const reservedAt = new Map(net.reservations.map((r) => [ipOf(r.address).value, r]))
	const uses: Use[] = direct.map(({ port, ip, prefix }): Use => {
		const reservation = reservedAt.get(ip.value) ?? null
		const issues: IpIssue[] = []
		const taken =
			reservation !== null && reservation.mac !== null && reservation.mac !== port.mac
		if ((portsAt.get(ip.value)?.length ?? 0) > 1 || taken) {
			issues.push('duplicate')
		}
		// A reservation keeps the address out of the pool's leases.
		if (reservation === null && dhcp.some((s) => s.start <= ip.value && ip.value <= s.end)) {
			issues.push('in_dhcp')
		}
		if (ip.value < usable.start || ip.value > usable.end) {
			issues.push('not_usable')
		}
		// A full-length prefix names a single host; in a container the actual subnet is missing.
		if (
			row.status !== 'container' &&
			prefix !== null &&
			prefix !== cidr.prefix &&
			prefix !== ipBits(ip.family)
		) {
			issues.push('prefix')
		}
		return { value: ip.value, port: port.ref, reservation, mac: port.mac, issues }
	})
	for (const [value, reservation] of reservedAt) {
		if (!portsAt.has(value)) {
			const owner =
				reservation.mac === null
					? undefined
					: plan.ports.find(
							(port) =>
								port.mac === reservation.mac &&
								covers(net, port.tenant_id, port.site_id),
						)
			uses.push({
				value,
				port: owner?.ref ?? null,
				reservation,
				mac: reservation.mac,
				issues: [],
			})
		}
	}
	const inInside = (value: bigint): boolean =>
		inside.some((other) => cidrContains(other.cidr, { family: cidr.family, value }))
	if (gateway !== null && !inInside(gateway) && !uses.some(({ value }) => value === gateway)) {
		uses.push({ value: gateway, port: null, reservation: null, mac: null, issues: [] })
	}
	return uses
		.sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
		.map(({ value, ...use }, i) => ({
			id: i + 1,
			address: formatIp(cidr.family, value),
			gateway: value === gateway,
			...use,
		}))
}

export function detailOf(plan: AddressPlan, net: Net): SubnetDetailJson {
	const { cidr } = net
	const inside = insideOf(plan, net)
	const children = inside.filter((n) => !inside.some((other) => encloses(other, n)))
	const freeBlocks: string[] = []
	if (net.row.status === 'container' || children.length > 0) {
		for (const span of freeSpans(
			cidr,
			children.map((child) => child.cidr),
		)) {
			const blocks = spanCidrs(cidr.family, span, MAX_FREE_BLOCKS - freeBlocks.length)
			freeBlocks.push(...blocks.map(formatCidr))
		}
	}
	return {
		usage: usageOf(plan, net),
		parents: plan.nets.filter((other) => encloses(other, net)).map(refOf),
		children: children.map((child) => ({
			...refOf(child),
			status: child.row.status,
			usage: usageOf(plan, child),
		})),
		ranges: net.ranges,
		addresses: addressRows(plan, net, inside),
		free_blocks: freeBlocks,
	}
}
