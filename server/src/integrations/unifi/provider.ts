/**
 * UniFi Site Manager: site ↔ console (host), device ↔ device managed by
 * that console. One conex site links to exactly one console (the console is
 * the "external tenant" of the snapshot), so a tenant has one per site. UniFi knows
 * neither employees nor tickets. The Site Manager API itself is read-only:
 * renaming a device goes through the cloud connector to the legacy Network
 * API on its console. Ubiquiti prints the MAC address as the serial number,
 * so the serial is derived from it.
 *
 * The `unifi-api` facades return a `Result`; every call goes through
 * {@link UnifiProvider.call} for the offline guard and a readable error. One
 * client per provider instance keeps the API key isolated from other
 * integrations.
 */
import {
	createUnifiClient,
	type Device,
	type Host,
	type Site,
	type UnifiApiError,
	type UnifiResult,
} from '@serkonda7/unifi-api'
import { Result } from 'better-result'
import type { PortNeighbor } from 'shared/src/schemas'
import { ConflictError } from '../../db/errors'
import { externalCall, trimmedText } from '../external_call'
import type {
	DeviceUpdate,
	ExternalDevice,
	ExternalDirectory,
	ExternalTenant,
	IntegrationProvider,
} from '../types'

/** Credentials for UniFi Site Manager; the API key is the only secret. */
export interface UnifiCredentials {
	base_url: string
	api_key: string
}

/** `reportedState` is opaque in the API, but usually carries a name or hostname. */
function reportedName(reportedState: unknown): string | null {
	if (typeof reportedState !== 'object' || reportedState === null) {
		return null
	}
	const record = reportedState as Record<string, unknown>
	return (
		trimmedText(typeof record.name === 'string' ? record.name : undefined) ??
		trimmedText(typeof record.hostname === 'string' ? record.hostname : undefined)
	)
}

/** Ubiquiti's serial number is the MAC address in upper-case hex without separators. */
export function serialFromMac(mac: string | null): string | null {
	const hex = (mac ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase()
	return hex.length === 12 ? hex : null
}

/** MAC address as the legacy Network API expects it (`aa:bb:cc:dd:ee:ff`). */
function legacyMac(mac: string | null): string | null {
	const hex = serialFromMac(mac)?.toLowerCase()
	return hex === undefined || hex === null ? null : (hex.match(/../g) ?? []).join(':')
}

/** Response envelope of the legacy Network API (`/api/s/{site}/...`). */
interface LegacyResponse<T> {
	meta?: { rc?: string; msg?: string }
	data?: T[]
}

interface NetworkPort {
	port_idx: number
	enable?: boolean
	/** Carrier status, independent of administrative enablement. */
	up?: boolean
	is_uplink?: boolean
	/** Reported by newer Network versions: the last client seen on the port. */
	last_connection?: { last_seen?: number }
}

/**
 * Per-port settings of a device; `enable: false` turns a port off (current
 * Network versions ignore the older `forward: 'disabled'`).
 */
type PortOverride = Record<string, unknown> & {
	port_idx: number
	enable?: boolean
	forward?: string
}

interface NetworkDevice {
	_id?: string
	mac?: string
	port_table?: NetworkPort[]
	port_overrides?: PortOverride[]
	/**
	 * Wired uplink of a switch: the port it reaches the gateway through, and
	 * the device (`uplink_mac`) and port (`uplink_remote_port`) at the other end.
	 */
	uplink?: {
		port_idx?: number
		uplink_mac?: string
		uplink_remote_port?: number
		type?: string
	}
	/** LLDP neighbors by local port. */
	lldp_table?: {
		local_port_idx?: number
		chassis_id?: string
		port_id?: string
		system_name?: string
		is_wired?: boolean
	}[]
}

function portIndex(raw: unknown): number | null {
	return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : null
}

/** One-based port number of an LLDP port id (`5`, `Port 5`); null for other forms (`eth0`). */
export function lldpPortNumber(raw: string | undefined): number | null {
	const match = /^(?:port\s*)?(\d+)$/i.exec(raw?.trim() ?? '')
	return match ? portIndex(Number(match[1])) : null
}

/**
 * Devices seen on the ports of `row`, by one-based port number: its wired
 * uplink and its LLDP neighbors (the uplink wins on the same port).
 */
export function portNeighbors(row: NetworkDevice): Map<number, PortNeighbor> {
	const out = new Map<number, PortNeighbor>()
	for (const entry of Array.isArray(row.lldp_table) ? row.lldp_table : []) {
		const local = portIndex(entry?.local_port_idx)
		const mac = serialFromMac(trimmedText(entry?.chassis_id))
		if (local !== null && mac !== null && entry.is_wired !== false) {
			out.set(local, {
				mac,
				port: lldpPortNumber(entry.port_id),
				name: trimmedText(entry.system_name),
			})
		}
	}
	const up = row.uplink
	const local = portIndex(up?.port_idx)
	const mac = serialFromMac(trimmedText(up?.uplink_mac))
	if (local !== null && mac !== null && up?.type !== 'wireless') {
		out.set(local, {
			mac,
			port: portIndex(up?.uplink_remote_port),
			name: out.get(local)?.name ?? null,
		})
	}
	return out
}

/** An active client of a Network site (`stat/sta`). */
interface NetworkClient {
	mac?: string
	is_wired?: boolean
	/** Switch (MAC) and one-based port a wired client is seen on. */
	sw_mac?: string
	sw_port?: number
	/** Alias set in UniFi, else the hostname the client announces. */
	name?: string
	hostname?: string
}

/** Wired clients of one switch port: the client when alone, else their count. */
export type PortClients = PortNeighbor | number

/**
 * Wired clients by switch MAC and one-based port. Several on one port mean a
 * switch (or phone) in between, so only their count is kept.
 */
export function clientNeighbors(rows: NetworkClient[]): Map<string, Map<number, PortClients>> {
	const out = new Map<string, Map<number, PortClients>>()
	for (const row of rows) {
		const mac = serialFromMac(trimmedText(row?.mac))
		const sw = serialFromMac(trimmedText(row?.sw_mac))
		const port = portIndex(row?.sw_port)
		if (row?.is_wired !== true || mac === null || sw === null || port === null) {
			continue
		}
		const ports = out.get(sw) ?? new Map<number, PortClients>()
		out.set(sw, ports)
		const prev = ports.get(port)
		ports.set(
			port,
			prev === undefined
				? { mac, port: null, name: trimmedText(row.name) ?? trimmedText(row.hostname) }
				: typeof prev === 'number'
					? prev + 1
					: 2,
		)
	}
	return out
}

/** Ports a device uplinks through (`uplink.port_idx` or flagged in `port_table`). */
function uplinkPorts(row: NetworkDevice): Set<number> {
	const ports = new Set<number>()
	const idx = row.uplink?.port_idx
	if (typeof idx === 'number' && Number.isSafeInteger(idx) && idx > 0) {
		ports.add(idx)
	}
	for (const port of Array.isArray(row.port_table) ? row.port_table : []) {
		if (port?.is_uplink === true && Number.isSafeInteger(port.port_idx)) {
			ports.add(port.port_idx)
		}
	}
	return ports
}

/** Why `port` must not be disabled: the uplink or a live link; null when it may be. */
export function portDisableBlocked(row: NetworkDevice, port: number): Error | null {
	if (uplinkPorts(row).has(port)) {
		return new ConflictError(`Port ${port} is the uplink of the switch`)
	}
	if (row.port_table?.some((p) => p?.port_idx === port && p.up === true)) {
		return new ConflictError(`Port ${port} has a link`)
	}
	return null
}

/** When a port last had a link (unix seconds): `now` while it is up. */
function portLastSeen(port: NetworkPort, now: number): number | null {
	if (port.up === true) {
		return now
	}
	const seen = port.last_connection?.last_seen
	return typeof seen === 'number' && Number.isFinite(seen) && seen > 0 ? seen : null
}

/**
 * `overrides` with port `port` enabled or disabled; the port's other settings
 * stay, since the controller replaces the whole list. Enabling also drops a
 * legacy `disabled` forwarding, so the port follows its profile again.
 */
export function withPortEnabled(
	overrides: readonly PortOverride[],
	port: number,
	enabled: boolean,
): PortOverride[] {
	const others = overrides.filter((o) => o.port_idx !== port)
	const { forward, ...rest } = overrides.find((o) => o.port_idx === port) ?? { port_idx: port }
	const kept =
		forward === undefined || (enabled && forward === 'disabled') ? rest : { ...rest, forward }
	return [...others, { ...kept, port_idx: port, enable: enabled }]
}

/** `data` of a legacy response, or its error message. */
function legacyData<T>(what: string, res: LegacyResponse<T>): Result<T[], Error> {
	if (res.meta?.rc !== undefined && res.meta.rc !== 'ok') {
		return Result.err(new Error(`UniFi ${what} failed: ${res.meta.msg ?? res.meta.rc}`))
	}
	return Result.ok(res.data ?? [])
}

/** Turns a facade error into a readable message; network errors carry no status. */
function failure(what: string, error: UnifiApiError): Error {
	if (error.status === undefined) {
		const cause = error.cause instanceof Error ? error.cause.message : error.message
		return new Error(`UniFi ${what} failed: ${cause}`)
	}
	if (error.status === 401 || error.status === 403) {
		return new Error(`UniFi ${what} failed: invalid API key or missing permission`)
	}
	if (error.status === 429) {
		const retry =
			error.retryAfter === undefined ? '' : ` Retry after ${error.retryAfter} seconds.`
		return new Error(`UniFi ${what} failed (HTTP 429): rate limited.${retry}`)
	}
	return new Error(`UniFi ${what} failed (HTTP ${error.status}): ${error.message}`)
}

/** Slug of a Network site in the web UI (`meta.name`, e.g. `default`). */
function siteSlug(site: Site): string | null {
	const meta = site.meta
	if (typeof meta !== 'object' || meta === null) {
		return null
	}
	const name = (meta as Record<string, unknown>).name
	return trimmedText(typeof name === 'string' ? name : undefined)
}

/** Adopted devices of a Network site (`statistics.counts.totalDevice`); null when unreported. */
function siteDeviceCount(site: Site): number | null {
	const stats = site.statistics
	if (typeof stats !== 'object' || stats === null) {
		return null
	}
	const counts = (stats as Record<string, unknown>).counts
	if (typeof counts !== 'object' || counts === null) {
		return null
	}
	const total = (counts as Record<string, unknown>).totalDevice
	return typeof total === 'number' ? total : null
}

/**
 * Network site slugs per console id. Sites reporting no devices are left
 * out (e.g. an unused `default` next to the site in use), unless all of a
 * console's sites are empty.
 */
export function siteSlugsByHost(sites: Site[]): Map<string, string[]> {
	const all = new Map<string, { slug: string; empty: boolean }[]>()
	for (const site of sites) {
		const host = trimmedText(site.hostId)
		const slug = siteSlug(site)
		if (host !== null && slug !== null) {
			const entry = { slug, empty: siteDeviceCount(site) === 0 }
			all.set(host, [...(all.get(host) ?? []), entry])
		}
	}
	const byHost = new Map<string, string[]>()
	for (const [host, entries] of all) {
		const used = entries.filter((entry) => !entry.empty)
		byHost.set(
			host,
			(used.length > 0 ? used : entries).map((entry) => entry.slug),
		)
	}
	return byHost
}

/**
 * Consoles without an id cannot be linked and are skipped. `siteSlugs`:
 * the console's Network sites in use; only a single one is kept for its web link.
 */
export function toTenant(host: Host, siteSlugs: readonly string[] = []): ExternalTenant | null {
	const id = trimmedText(host.id)
	if (id === null) {
		return null
	}
	const [onlySite] = siteSlugs.length === 1 ? siteSlugs : []
	return {
		external_id: id,
		display_id: null,
		name: reportedName(host.reportedState) ?? trimmedText(host.ipAddress) ?? id,
		active: host.isBlocked !== true,
		private: false,
		headquarter_id: null,
		...(onlySite === undefined ? {} : { network_site: onlySite }),
	}
}

/** Only called for devices with an id; the `device:` prefix keeps ids unambiguous like TANSS's `pc:`. */
export function toDevice(device: Device, externalTenantId: string): ExternalDevice {
	const id = trimmedText(device.id)
	const mac = trimmedText(device.mac)
	const ip = trimmedText(device.ip)
	return {
		external_id: `device:${id}`,
		external_tenant_id: externalTenantId,
		kind: trimmedText(device.productLine) ?? 'network',
		name: trimmedText(device.name) ?? trimmedText(device.model) ?? mac ?? id ?? '',
		serial: serialFromMac(mac),
		manufacturer: 'Ubiquiti',
		model: trimmedText(device.model) ?? trimmedText(device.shortname),
		macs: mac === null ? [] : [mac],
		ips: ip === null ? [] : [ip],
		active: true,
	}
}

export class UnifiProvider implements IntegrationProvider {
	readonly id = 'unifi' as const
	private siteSlugs = new Map<string, string[]>()
	/** Every site slug Site Manager reports per console, empty ones included. */
	private reportedSlugs = new Map<string, Set<string>>()
	private readonly unifi: ReturnType<typeof createUnifiClient>

	constructor(creds: UnifiCredentials) {
		this.unifi = createUnifiClient({ apiKey: creds.api_key, baseUrl: creds.base_url })
	}

	/** Single network choke point: offline guard and no throws. */
	private async call<T>(
		what: string,
		run: () => Promise<UnifiResult<T>>,
		mapError: (error: UnifiApiError) => Error = (error: UnifiApiError): Error =>
			failure(what, error),
	): Promise<Result<T, Error>> {
		return externalCall('UniFi', run, mapError)
	}

	/** One cheap request is enough to check the key and its permission. */
	async verify(): Promise<Result<void, Error>> {
		const hosts = await this.call('host list', () => this.unifi.hosts.list({ pageSize: 1 }))
		return hosts.map(() => undefined)
	}

	/** Hosts are a complete list; Site Manager has no `modifiedSince` delta. */
	async listTenants(_modifiedSince?: number): Promise<Result<ExternalDirectory, Error>> {
		const hosts = await this.call('host list', () => this.unifi.hosts.listAll())
		if (Result.isError(hosts)) {
			return hosts
		}
		// Site slugs also let us read all ports in one request per Network site.
		const sites = await this.call('site list', () => this.unifi.sites.listAll())
		const siteList = Result.isOk(sites) ? sites.value : []
		this.siteSlugs = siteSlugsByHost(siteList)
		this.reportedSlugs = new Map()
		for (const site of siteList) {
			const host = trimmedText(site.hostId)
			const slug = siteSlug(site)
			if (host !== null && slug !== null) {
				this.reportedSlugs.set(host, (this.reportedSlugs.get(host) ?? new Set()).add(slug))
			}
		}
		return Result.ok({
			tenants: hosts.value
				.map((host) => toTenant(host, this.siteSlugs.get(trimmedText(host.id) ?? '')))
				.filter((tenant): tenant is ExternalTenant => tenant !== null),
			employees: [],
		})
	}

	/** Devices of one console in Site Manager form (with id), for mapping and lookups. */
	private async consoleDevices(externalTenantId: string): Promise<Result<Device[], Error>> {
		const groups = await this.call('device list', () =>
			this.unifi.devices.listAll({ hostIds: [externalTenantId] }),
		)
		return groups.map((rows) =>
			rows.flatMap((group) =>
				(group.devices ?? []).filter(
					(device): device is Device =>
						device !== null && trimmedText(device.id) !== null,
				),
			),
		)
	}

	private async networkSites(host: string): Promise<Result<string[], Error>> {
		const network = this.unifi.connector.forConsole(host, 'network/api')
		const sites = await this.call('site list', () =>
			network.get<LegacyResponse<{ name?: string }>>('/self/sites'),
		)
		return sites
			.andThen((res) => legacyData('site list', res))
			.map((rows) => rows.flatMap((site) => trimmedText(site.name) ?? []))
	}

	/**
	 * Sites to read ports from: the ones Site Manager reports in use, plus
	 * any the console has that Site Manager does not know (it can miss a site,
	 * e.g. after the console was removed and added again).
	 */
	private async portSites(host: string): Promise<string[]> {
		const reported = this.reportedSlugs.get(host) ?? new Set<string>()
		const onConsole = (await this.networkSites(host)).unwrapOr([])
		return [
			...new Set([
				...(this.siteSlugs.get(host) ?? []),
				...onConsole.filter((site) => !reported.has(site)),
			]),
		]
	}

	private async siteDevices(host: string, site: string): Promise<Result<NetworkDevice[], Error>> {
		const network = this.unifi.connector.forConsole(host, 'network/api')
		const response = await this.call('port list', () =>
			network.get<LegacyResponse<NetworkDevice>>(
				`/s/${encodeURIComponent(site)}/stat/device`,
			),
		)
		return response.andThen((res) => legacyData('port list', res))
	}

	private async siteClients(host: string, site: string): Promise<Result<NetworkClient[], Error>> {
		const network = this.unifi.connector.forConsole(host, 'network/api')
		const response = await this.call('client list', () =>
			network.get<LegacyResponse<NetworkClient>>(`/s/${encodeURIComponent(site)}/stat/sta`),
		)
		return response.andThen((res) => legacyData('client list', res))
	}

	async fetchDevices(externalTenantId: string): Promise<Result<ExternalDevice[], Error>> {
		const devices = await this.consoleDevices(externalTenantId)
		if (Result.isError(devices)) {
			return devices
		}
		const mapped = devices.value.map((device) => toDevice(device, externalTenantId))
		const byMac = new Map(
			mapped.flatMap((device) => (device.serial ? [[device.serial, device] as const] : [])),
		)
		if (byMac.size === 0) {
			return Result.ok(mapped)
		}
		// Older or unreachable consoles still sync via Site Manager.
		const now = Math.floor(Date.now() / 1000)
		const neighbors = new Map<ExternalDevice, Map<number, PortNeighbor>>()
		const sites = await this.portSites(externalTenantId)
		const clients = new Map<string, Map<number, PortClients>>()
		for (const site of sites) {
			const siteClients = await this.siteClients(externalTenantId, site)
			if (Result.isOk(siteClients)) {
				for (const [sw, ports] of clientNeighbors(siteClients.value)) {
					clients.set(sw, ports)
				}
			}
			const rows = await this.siteDevices(externalTenantId, site)
			if (Result.isError(rows)) {
				continue
			}
			for (const row of rows.value) {
				const mac = serialFromMac(row?.mac ?? null)
				const device = mac && byMac.get(mac)
				if (!device) {
					continue
				}
				neighbors.set(device, portNeighbors(row))
				if (!Array.isArray(row.port_table)) {
					continue
				}
				const uplinks = [...uplinkPorts(row)]
				if (uplinks.length > 0) {
					device.uplink_ports = uplinks
				}
				for (const port of row.port_table) {
					if (
						Number.isSafeInteger(port?.port_idx) &&
						port.port_idx > 0 &&
						typeof port.enable === 'boolean'
					) {
						device.port_enabled ??= {}
						device.port_enabled[port.port_idx] = port.enable
						if (port.up === true) {
							device.ports_up ??= []
							device.ports_up.push(port.port_idx)
						}
						const seen = portLastSeen(port, now)
						if (seen !== null) {
							device.port_last_seen ??= {}
							device.port_last_seen[port.port_idx] = seen
						}
					}
				}
			}
		}
		// The device a switch uplinks to rarely reports it via LLDP: take the
		// uplink in reverse as well.
		for (const [device, ports] of [...neighbors]) {
			for (const [local, neighbor] of ports) {
				const upstream = byMac.get(neighbor.mac)
				const own = device.serial
				if (upstream && own !== null && neighbor.port !== null) {
					const theirs = neighbors.get(upstream) ?? new Map<number, PortNeighbor>()
					if (!theirs.has(neighbor.port)) {
						theirs.set(neighbor.port, { mac: own, port: local, name: device.name })
						neighbors.set(upstream, theirs)
					}
				}
			}
		}
		// Wired clients (PCs, printers) last: LLDP and uplinks name the port better.
		for (const [device, ports] of [...neighbors]) {
			for (const [port, client] of clients.get(device.serial ?? '') ?? []) {
				if (ports.has(port)) {
					continue
				}
				if (typeof client === 'number') {
					device.port_client_counts ??= {}
					device.port_client_counts[port] = client
				} else {
					ports.set(port, client)
				}
			}
		}
		for (const [device, ports] of neighbors) {
			if (ports.size > 0) {
				device.port_neighbors = Object.fromEntries(ports)
			}
		}
		return Result.ok(mapped)
	}

	/** Renames a device on its console (see {@link UnifiProvider.writeNetworkDevice}). */
	async updateDevice(
		externalId: string,
		changes: DeviceUpdate,
		externalTenantId: string,
	): Promise<Result<ExternalDevice, Error>> {
		if (
			changes.manufacturer !== undefined ||
			changes.model !== undefined ||
			changes.active !== undefined
		) {
			return Result.err(new Error('UniFi devices can only be renamed'))
		}
		const devices = await this.consoleDevices(externalTenantId)
		if (Result.isError(devices)) {
			return devices
		}
		const device = devices.value.find((d) => `device:${trimmedText(d.id)}` === externalId)
		if (!device) {
			return Result.err(new Error('UniFi device not found on its console'))
		}
		const name = changes.name
		if (name === undefined) {
			return Result.ok(toDevice(device, externalTenantId))
		}
		const saved = await this.writeNetworkDevice(device, externalTenantId, 'device rename', () =>
			Result.ok({ name }),
		)
		// Site Manager reports the new name only after the console syncs it.
		return saved.map(() => ({ ...toDevice(device, externalTenantId), name }))
	}

	/**
	 * Enables or disables a port via its port override (`enable`); other
	 * overrides stay as they are.
	 */
	async setPortEnabled(
		externalId: string,
		port: number,
		enabled: boolean,
		externalTenantId: string,
	): Promise<Result<void, Error>> {
		const devices = await this.consoleDevices(externalTenantId)
		if (Result.isError(devices)) {
			return devices
		}
		const device = devices.value.find((d) => `device:${trimmedText(d.id)}` === externalId)
		if (!device) {
			return Result.err(new Error('UniFi device not found on its console'))
		}
		const what = enabled ? 'port enable' : 'port disable'
		return this.writeNetworkDevice(device, externalTenantId, what, (row) => {
			// Checked against the live state: never cut a link or the uplink.
			const blocked = enabled ? null : portDisableBlocked(row, port)
			return blocked !== null
				? Result.err(blocked)
				: Result.ok({
						port_overrides: withPortEnabled(
							Array.isArray(row.port_overrides) ? row.port_overrides : [],
							port,
							enabled,
						),
					})
		})
	}

	/**
	 * Writes device settings through the legacy Network API, the only one
	 * that writes them. The device is looked up by MAC in every site of the
	 * console, since Site Manager does not say which one it is in; `body`
	 * builds the change from the device as the Network API reports it.
	 */
	private async writeNetworkDevice(
		device: Device,
		externalTenantId: string,
		what: string,
		body: (row: NetworkDevice) => Result<Record<string, unknown>, Error>,
	): Promise<Result<void, Error>> {
		const mac = legacyMac(trimmedText(device.mac))
		if (mac === null) {
			return Result.err(new Error('UniFi device has no MAC address'))
		}
		const network = this.unifi.connector.forConsole(externalTenantId, 'network/api')
		const siteNames = await this.networkSites(externalTenantId)
		if (Result.isError(siteNames)) {
			return siteNames
		}
		for (const site of siteNames.value) {
			const found = await this.call('device lookup', () =>
				network.get<LegacyResponse<NetworkDevice>>(`/s/${site}/stat/device/${mac}`),
			)
			const rows = found.andThen((res) => legacyData('device lookup', res))
			if (Result.isError(rows)) {
				return rows
			}
			const row = rows.value[0]
			const id = trimmedText(row?._id)
			if (!row || id === null) {
				continue
			}
			const change = body(row)
			if (Result.isError(change)) {
				return change
			}
			const updated = await this.call(what, () =>
				network.put<LegacyResponse<unknown>>(`/s/${site}/rest/device/${id}`, change.value),
			)
			return updated.andThen((res) => legacyData(what, res)).map(() => undefined)
		}
		return Result.err(new Error('UniFi device not found in any site of its console'))
	}
}
