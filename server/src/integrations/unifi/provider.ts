/**
 * UniFi Site Manager: site ↔ console (host), device ↔ device managed by
 * that console. One conex site links to exactly one console (the console is
 * the "external tenant" of the snapshot), so a tenant has one per site. UniFi knows
 * neither employees nor tickets. The Site Manager API itself is read-only:
 * renaming a device goes through the cloud connector to the legacy Network
 * API on its console. Ubiquiti prints the MAC address as the serial number,
 * so the serial is derived from it.
 *
 * The `unifi-api` facades throw `UnifiApiError` on non-2xx (and `fetch` can
 * throw on network errors); every call goes through {@link UnifiProvider.call}
 * so nothing escapes as an exception. One client per provider instance keeps
 * the API key isolated from other integrations.
 */
import {
	createUnifiClient,
	type Device,
	type Host,
	type Site,
	UnifiApiError,
} from '@serkonda7/unifi-api'
import { Result } from 'better-result'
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

interface NetworkDevice {
	mac?: string
	port_table?: { port_idx: number; enable?: boolean }[]
}

/** `data` of a legacy response, or its error message. */
function legacyData<T>(what: string, res: LegacyResponse<T>): Result<T[], Error> {
	if (res.meta?.rc !== undefined && res.meta.rc !== 'ok') {
		return Result.err(new Error(`UniFi ${what} failed: ${res.meta.msg ?? res.meta.rc}`))
	}
	return Result.ok(res.data ?? [])
}

/** Turns a thrown facade error into a readable message, never rethrowing. */
function failure(what: string, error: unknown): Error {
	if (error instanceof UnifiApiError) {
		if (error.status === 401 || error.status === 403) {
			return new Error(`UniFi ${what} failed: invalid API key or missing permission`)
		}
		if (error.status === 429) {
			const retry =
				error.retryAfter === undefined ? '' : ` Retry after ${error.retryAfter} seconds.`
			return new Error(`UniFi ${what} failed (HTTP 429): rate limited.${retry}`)
		}
		return new Error(
			`UniFi ${what} failed (HTTP ${error.status ?? 'unknown'}): ${error.message}`,
		)
	}
	return new Error(
		`UniFi ${what} failed: ${error instanceof Error ? error.message : String(error)}`,
	)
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
		asset_tag: null,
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
	private readonly unifi: ReturnType<typeof createUnifiClient>

	constructor(creds: UnifiCredentials) {
		this.unifi = createUnifiClient({ apiKey: creds.api_key, baseUrl: creds.base_url })
	}

	/** Single network choke point: offline guard and no throws. */
	private async call<T>(
		what: string,
		run: () => Promise<T>,
		mapError: (error: unknown) => Error = (error: unknown): Error => failure(what, error),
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
		this.siteSlugs = siteSlugsByHost(Result.isOk(sites) ? sites.value : [])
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

	private async siteDevices(host: string, site: string): Promise<Result<NetworkDevice[], Error>> {
		const network = this.unifi.connector.forConsole(host, 'network/api')
		const response = await this.call('port list', () =>
			network.get<LegacyResponse<NetworkDevice>>(
				`/s/${encodeURIComponent(site)}/stat/device`,
			),
		)
		return response.andThen((res) => legacyData('port list', res))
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
		const sites =
			this.siteSlugs.get(externalTenantId) ??
			(await this.networkSites(externalTenantId)).unwrapOr([])
		for (const site of sites) {
			const rows = await this.siteDevices(externalTenantId, site)
			if (Result.isError(rows)) {
				continue
			}
			for (const row of rows.value) {
				const mac = serialFromMac(row?.mac ?? null)
				const device = mac && byMac.get(mac)
				if (!device || !Array.isArray(row.port_table)) {
					continue
				}
				for (const port of row.port_table) {
					// `up` is carrier status, independent of administrative enablement.
					if (
						Number.isSafeInteger(port?.port_idx) &&
						port.port_idx > 0 &&
						typeof port.enable === 'boolean'
					) {
						device.port_enabled ??= {}
						device.port_enabled[port.port_idx] = port.enable
					}
				}
			}
		}
		return Result.ok(mapped)
	}

	/**
	 * Renames a device on its console: the legacy Network API is the only one
	 * that writes device settings. The device is looked up by MAC in every
	 * site of the console, since Site Manager does not say which one it is in.
	 */
	async updateDevice(
		externalId: string,
		changes: DeviceUpdate,
		externalTenantId: string,
	): Promise<Result<ExternalDevice, Error>> {
		if (changes.manufacturer !== undefined || changes.model !== undefined) {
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
				network.get<LegacyResponse<{ _id?: string }>>(`/s/${site}/stat/device/${mac}`),
			)
			const rows = found.andThen((res) => legacyData('device lookup', res))
			if (Result.isError(rows)) {
				return rows
			}
			const id = trimmedText(rows.value[0]?._id)
			if (id === null) {
				continue
			}
			const updated = await this.call('device rename', () =>
				network.put<LegacyResponse<unknown>>(`/s/${site}/rest/device/${id}`, { name }),
			)
			const saved = updated.andThen((res) => legacyData('device rename', res))
			if (Result.isError(saved)) {
				return saved
			}
			// Site Manager reports the new name only after the console syncs it.
			return Result.ok({ ...toDevice(device, externalTenantId), name })
		}
		return Result.err(new Error('UniFi device not found in any site of its console'))
	}
}
