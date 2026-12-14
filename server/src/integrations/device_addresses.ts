/** MAC and static IP addresses of devices' ports, for matching and comparison. */
import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm'
import { ipHost, normalizeIpAddress, normalizeMac } from 'shared/src/schemas'
import { getDb } from '../db/connection'
import { devices, interfaces } from '../schema'

export interface DeviceAddresses {
	/** Normalized MACs of the device's ports. */
	macs: string[]
	/** Host parts of the static addresses on the device's ports. */
	ips: string[]
}

/** Address sets of the devices matching `where`; devices without any are absent. */
export async function loadDeviceAddresses(
	where: SQL | undefined,
): Promise<Map<number, DeviceAddresses>> {
	const rows = await getDb()
		.select({
			device_id: interfaces.device_id,
			mac: interfaces.mac,
			ip_addresses: interfaces.ip_addresses,
		})
		.from(interfaces)
		.where(
			and(
				inArray(
					interfaces.device_id,
					getDb().select({ id: devices.id }).from(devices).where(where),
				),
				or(isNotNull(interfaces.mac), eq(interfaces.ip_mode, 'static')),
			),
		)
	const out = new Map<number, DeviceAddresses>()
	for (const row of rows) {
		let entry = out.get(row.device_id)
		if (!entry) {
			entry = { macs: [], ips: [] }
			out.set(row.device_id, entry)
		}
		const mac = row.mac === null ? null : normalizeMac(row.mac)
		if (mac !== null && !entry.macs.includes(mac)) {
			entry.macs.push(mac)
		}
		for (const raw of row.ip_addresses) {
			const normalized = normalizeIpAddress(raw)
			const host = normalized === null ? null : ipHost(normalized)
			if (host !== null && !entry.ips.includes(host)) {
				entry.ips.push(host)
			}
		}
	}
	return out
}
