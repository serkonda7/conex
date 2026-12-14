/**
 * Network addresses of ports: MAC and IP helpers, the IP mode rule and the
 * Valibot schemas shared by interfaces and VM network ports.
 */

import * as v from 'valibot'

/** How a port gets its IP addresses; `null` = none configured. */
export const IP_MODES = ['dhcp', 'static'] as const
export type IpMode = (typeof IP_MODES)[number]

/** Most addresses on one port. */
export const MAX_IP_ADDRESSES = 32

const MAC_DIGITS = /^[0-9a-f]{12}$/

/**
 * Canonical MAC (`aa:bb:cc:dd:ee:ff`) from `aa:bb:..`, `AA-BB-..`,
 * `aabb.ccdd.eeff` or `AABBCCDDEEFF`; null unless it has 12 hex digits.
 */
export function normalizeMac(raw: string): string | null {
	const trimmed = raw.trim().toLowerCase()
	if (!/^[0-9a-f:.-]+$/.test(trimmed)) {
		return null
	}
	const digits = trimmed.replace(/[:.-]/g, '')
	if (!MAC_DIGITS.test(digits)) {
		return null
	}
	// Separators must be consistent with a known MAC notation.
	const valid =
		trimmed === digits ||
		/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(trimmed) ||
		/^([0-9a-f]{2}-){5}[0-9a-f]{2}$/.test(trimmed) ||
		/^([0-9a-f]{4}\.){2}[0-9a-f]{4}$/.test(trimmed) ||
		/^([0-9a-f]{4}-){2}[0-9a-f]{4}$/.test(trimmed)
	if (!valid) {
		return null
	}
	return digits.match(/.{2}/g)?.join(':') ?? null
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

function isIpv6(host: string): boolean {
	if (!/^[0-9a-f:.]+$/i.test(host) || !host.includes(':')) {
		return false
	}
	return v.safeParse(v.pipe(v.string(), v.ipv6()), host).success
}

/** Whether `host` (no prefix) is an IPv4 or IPv6 address. */
export function isIpHost(host: string): boolean {
	return IPV4.test(host) || isIpv6(host)
}

/**
 * Address with an optional prefix length (`10.0.0.5`, `10.0.0.5/24`,
 * `2001:DB8::1/64`) in canonical form (IPv6 lower case), or null when
 * invalid.
 */
export function normalizeIpAddress(raw: string): string | null {
	const trimmed = raw.trim()
	const slash = trimmed.indexOf('/')
	const host = slash === -1 ? trimmed : trimmed.slice(0, slash)
	const prefix = slash === -1 ? null : trimmed.slice(slash + 1)
	const v4 = IPV4.test(host)
	if (!v4 && !isIpv6(host)) {
		return null
	}
	if (prefix === null) {
		return v4 ? host : host.toLowerCase()
	}
	if (!/^\d{1,3}$/.test(prefix)) {
		return null
	}
	const bits = Number(prefix)
	if (bits > (v4 ? 32 : 128)) {
		return null
	}
	return `${v4 ? host : host.toLowerCase()}/${bits}`
}

/** The address without its prefix length (`10.0.0.5/24` -> `10.0.0.5`). */
export function ipHost(address: string): string {
	const slash = address.indexOf('/')
	return slash === -1 ? address : address.slice(0, slash)
}

/** MAC field: normalized; `null` clears it, omitted = unchanged. */
export const MacSchema = v.optional(
	v.nullable(
		v.pipe(
			v.string(),
			v.trim(),
			v.check((raw) => normalizeMac(raw) !== null, 'Must be a MAC address'),
			v.transform((raw) => normalizeMac(raw) ?? raw),
		),
	),
	undefined,
)

const IpAddressSchema = v.pipe(
	v.string(),
	v.trim(),
	v.check(
		(raw) => normalizeIpAddress(raw) !== null,
		'Must be an IPv4 or IPv6 address, optionally with /prefix',
	),
	v.transform((raw) => normalizeIpAddress(raw) ?? raw),
)

/** Addresses of a port: valid, normalized, without duplicates. */
export const IpAddressListSchema = v.optional(
	v.pipe(
		v.array(IpAddressSchema),
		v.maxLength(MAX_IP_ADDRESSES),
		v.transform((list) => [...new Set(list)]),
	),
	undefined,
)

export const IpModeSchema = v.optional(v.nullable(v.picklist(IP_MODES)), undefined)

const IP_MODE_STATIC_MESSAGE = 'Static IP needs at least one address'
const IP_MODE_EMPTY_MESSAGE = 'Addresses require static IP'

/**
 * The mode rule: `static` needs at least one address; no mode or `dhcp`
 * needs none. Returns the violation message, or null when valid.
 */
export function ipConfigError(mode: IpMode | null, addresses: readonly string[]): string | null {
	if (mode === 'static') {
		return addresses.length > 0 ? null : IP_MODE_STATIC_MESSAGE
	}
	return addresses.length === 0 ? null : IP_MODE_EMPTY_MESSAGE
}

interface IpConfigBody {
	ip_mode?: IpMode | null | undefined
	ip_addresses?: string[] | undefined
}

/** Whether a create body's `ip_mode` / `ip_addresses` follow the mode rule. */
export function hasValidIpConfig(body: IpConfigBody): boolean {
	return ipConfigError(body.ip_mode ?? null, body.ip_addresses ?? []) === null
}

/**
 * Whether a patch's `ip_mode` / `ip_addresses` follow the mode rule. A
 * patch with only one of the two depends on the stored value of the other,
 * so it passes here and the service layer checks the merged result.
 */
export function hasValidIpPatch(body: IpConfigBody): boolean {
	if (body.ip_mode === undefined || body.ip_addresses === undefined) {
		return true
	}
	return ipConfigError(body.ip_mode, body.ip_addresses) === null
}

export const IP_CONFIG_MESSAGE = 'Static IP needs addresses; no IP or DHCP takes none'
