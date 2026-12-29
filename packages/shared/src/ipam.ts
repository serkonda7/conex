/**
 * Address arithmetic of IP address management: parsing, canonical text and
 * spans of IPv4 and IPv6 addresses. Values are `bigint`, so both families
 * share one implementation.
 */
import { normalizeIpAddress } from './network'

export type IpFamily = 4 | 6

export interface Ip {
	family: IpFamily
	value: bigint
}

/** Inclusive run of addresses of one family. */
export interface Span {
	start: bigint
	end: bigint
}

/** A subnet; `start` and `end` include the network and broadcast address. */
export interface Cidr extends Span {
	family: IpFamily
	prefix: number
}

export const ipBits = (family: IpFamily): number => (family === 4 ? 32 : 128)

function parseV4(host: string): bigint {
	return host.split('.').reduce((value, octet) => value * 256n + BigInt(octet), 0n)
}

function parseV6(host: string): bigint {
	// An embedded IPv4 tail (`::ffff:10.0.0.1`) counts as two groups.
	const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(host)
	const v4 = dotted ? parseV4(dotted[2] as string) : 0n
	const text = dotted
		? `${dotted[1]}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`
		: host
	const [head = '', tail] = text.split('::')
	const groups = (part: string): string[] => (part === '' ? [] : part.split(':'))
	const left = groups(head)
	const right = groups(tail ?? '')
	const zeros = tail === undefined ? 0 : 8 - left.length - right.length
	return [...left, ...Array<string>(zeros).fill('0'), ...right].reduce(
		(value, group) => value * 65536n + BigInt(`0x${group}`),
		0n,
	)
}

/** Address without prefix length; null when invalid. */
export function parseIp(raw: string): Ip | null {
	const host = normalizeIpAddress(raw)
	if (host === null || host.includes('/')) {
		return null
	}
	return host.includes(':')
		? { family: 6, value: parseV6(host) }
		: { family: 4, value: parseV4(host) }
}

/** Canonical text (IPv6 as in RFC 5952: lower case, longest zero run shortened). */
export function formatIp(family: IpFamily, value: bigint): string {
	if (family === 4) {
		return [24n, 16n, 8n, 0n].map((shift) => (value >> shift) & 255n).join('.')
	}
	const groups = Array.from({ length: 8 }, (_, i) =>
		((value >> BigInt(112 - i * 16)) & 0xffffn).toString(16),
	)
	let best = { at: 0, length: 0 }
	for (let at = 0; at < 8; at++) {
		let length = 0
		while (groups[at + length] === '0') {
			length++
		}
		if (length > best.length) {
			best = { at, length }
		}
	}
	return best.length < 2
		? groups.join(':')
		: `${groups.slice(0, best.at).join(':')}::${groups.slice(best.at + best.length).join(':')}`
}

/** Subnet in CIDR notation; host bits are dropped (`10.0.0.5/24` is `10.0.0.0/24`). */
export function parseCidr(raw: string): Cidr | null {
	const [host = '', prefixText, ...rest] = raw.trim().split('/')
	const ip = parseIp(host)
	if (ip === null || prefixText === undefined || rest.length > 0 || !/^\d+$/.test(prefixText)) {
		return null
	}
	const prefix = Number(prefixText)
	const bits = ipBits(ip.family)
	if (prefix > bits) {
		return null
	}
	const size = 1n << BigInt(bits - prefix)
	const start = ip.value - (ip.value % size)
	return { family: ip.family, prefix, start, end: start + size - 1n }
}

export function formatCidr(cidr: Pick<Cidr, 'family' | 'start' | 'prefix'>): string {
	return `${formatIp(cidr.family, cidr.start)}/${cidr.prefix}`
}

/** Canonical CIDR text, or null when invalid. */
export function normalizeCidr(raw: string): string | null {
	const cidr = parseCidr(raw)
	return cidr && formatCidr(cidr)
}

export function spanContains(outer: Span, inner: Span): boolean {
	return outer.start <= inner.start && inner.end <= outer.end
}

export function cidrContains(cidr: Cidr, ip: Ip): boolean {
	return cidr.family === ip.family && cidr.start <= ip.value && ip.value <= cidr.end
}

/**
 * Addresses hosts can use: IPv4 leaves out network and broadcast (except /31
 * and /32), IPv6 the router anycast address (except /127 and /128).
 */
export function usableSpan(cidr: Cidr): Span {
	if (ipBits(cidr.family) - cidr.prefix < 2) {
		return { start: cidr.start, end: cidr.end }
	}
	return { start: cidr.start + 1n, end: cidr.family === 4 ? cidr.end - 1n : cidr.end }
}

export function spanSize(span: Span): bigint {
	return span.end - span.start + 1n
}

/** The parts of `span` none of `taken` covers, in order. */
export function freeSpans(span: Span, taken: readonly Span[]): Span[] {
	const free: Span[] = []
	let next = span.start
	for (const t of [...taken].sort((a, b) => (a.start < b.start ? -1 : 1))) {
		if (t.start > span.end) {
			break
		}
		if (t.start > next) {
			free.push({ start: next, end: t.start - 1n })
		}
		if (t.end >= next) {
			next = t.end + 1n
		}
	}
	if (next <= span.end) {
		free.push({ start: next, end: span.end })
	}
	return free
}

/** The largest subnets that exactly cover `span`, at most `limit` of them. */
export function spanCidrs(family: IpFamily, span: Span, limit: number): Cidr[] {
	const out: Cidr[] = []
	let start = span.start
	while (start <= span.end && out.length < limit) {
		let host = 0
		while (host < ipBits(family)) {
			const size = 1n << BigInt(host + 1)
			if (start % size !== 0n || start + size - 1n > span.end) {
				break
			}
			host++
		}
		const end = start + (1n << BigInt(host)) - 1n
		out.push({ family, prefix: ipBits(family) - host, start, end })
		start = end + 1n
	}
	return out
}
