import path from 'node:path'
import zlib from 'node:zlib'
import {
	DEFAULT_MARKER_ELEVATION,
	DEFAULT_OPENING_HEIGHT,
	DEFAULT_WALL_HEIGHT,
	type DeviceRoleIcon,
	type FloorplanOpening,
	type FloorplanWall,
	type LocationType,
} from '../packages/shared/src/schemas'
import { initConfig, load_config_file } from '../server/src/config'
import { createAttachment, sweepAttachmentFiles } from '../server/src/db/attachments'
import { closeDb, getDb, getSqlClient, initDb } from '../server/src/db/connection'
import { createDrawing, putDrawing } from '../server/src/db/floorplan_drawings'
import { fullAccessRoleId } from '../server/src/db/roles'
import {
	cables,
	device_roles,
	device_type_interfaces,
	device_types,
	devices,
	interfaces,
	ip_ranges,
	ip_reservations,
	locations,
	manufacturers,
	rack_types,
	racks,
	shelves,
	site_groups,
	sites,
	subnets,
	tenants,
	users,
	vlans,
} from '../server/src/schema'
import { initStorage } from '../server/src/storage'
import { getTrimmedEnv, resolveInDataDir } from '../server/src/util/server_root'

const repoRoot = path.resolve(import.meta.dir, '..')

const serverRoot = path.join(repoRoot, 'server')
// The config names the attachments directory the demo floor plan is written to.
initConfig(
	load_config_file(
		resolveInDataDir(serverRoot, getTrimmedEnv('CONEX_CONFIG_PATH') ?? 'config.toml'),
	).unwrap(),
)
await initDb({ serverRoot })
await initStorage(serverRoot)
const db = getDb()

/** First row of an insert `.returning()`; the seed cannot continue without it. */
async function one<T>(query: PromiseLike<T[]>): Promise<T> {
	const [row] = await query
	if (row === undefined) {
		throw new Error('Insert returned no row')
	}
	return row
}

// This script is intentionally destructive: it is the local demo reset command.
// Ids restart at 1 so demo URLs stay stable across resets.
await getSqlClient().unsafe(`
	TRUNCATE attachments, cables, interfaces, devices,
		shelves, racks, rack_types, locations, sites, site_groups, device_type_interfaces, device_types,
		manufacturers, sessions, auth_states, passkeys, passkey_challenges, users, tenants, tenant_groups, employee_tenants, employees,
		integrations, integration_device_roles, sync_runs, external_links, object_changes, audit_log, floorplan_drawings, floorplan_drawing_placements, virtual_machines, device_employees,
		employee_desks, panel_jacks, tenant_bundles, user_tenants, calendar_sync_mappings,
		billing_periods, billing_counts, billing_items, api_tokens, clusters, document_texts, global_settings,
		notifications, object_modules, tenant_contacts, vm_interfaces, vlans, subnets, ip_ranges, ip_reservations, wireless_networks, wireless_memberships
	RESTART IDENTITY
`)
// The truncated attachments leave their files behind; the sweep removes them.
await sweepAttachmentFiles().then((result) => result.unwrap())

const dentist: typeof tenants.$inferSelect = await one(
	db
		.insert(tenants)
		.values({
			name: 'Bright Smile Dental',
		})
		.returning(),
)

const dentistGroup: typeof site_groups.$inferSelect = await one(
	db.insert(site_groups).values({ tenant_id: dentist.id, name: 'Customer Sites' }).returning(),
)

const dentistSite: typeof sites.$inferSelect = await one(
	db
		.insert(sites)
		.values({
			tenant_id: dentist.id,
			site_group_id: dentistGroup.id,
			name: 'Bright Smile Main Office',
			description: 'Single-location dental practice.',
			physical_street: 'Musterstraße 12',
			physical_postcode: '12345',
			physical_city: 'Musterstadt',
		})
		.returning(),
)

async function addLocation(
	siteId: number,
	name: string,
	tenantId: number | null,
	type: LocationType,
	parentId: number | null = null,
): Promise<typeof locations.$inferSelect> {
	return await one(
		db
			.insert(locations)
			.values({ site_id: siteId, tenant_id: tenantId, type, parent_id: parentId, name })
			.returning(),
	)
}
async function addRack(
	siteId: number,
	locationId: number,
	tenantId: number | null,
	name: string,
	rackTypeId: number,
): Promise<typeof racks.$inferSelect> {
	return await one(
		db
			.insert(racks)
			.values({
				site_id: siteId,
				location_id: locationId,
				tenant_id: tenantId,
				rack_type_id: rackTypeId,
				name,
			})
			.returning(),
	)
}

const dentistFloor: typeof locations.$inferSelect = await addLocation(
	dentistSite.id,
	'Ground Floor',
	dentist.id,
	'floor',
)
const dentistRoom: typeof locations.$inferSelect = await addLocation(
	dentistSite.id,
	'IT Closet',
	dentist.id,
	'room',
	dentistFloor.id,
)
const dentistBackoffice: typeof locations.$inferSelect = await addLocation(
	dentistSite.id,
	'Backoffice',
	dentist.id,
	'room',
	dentistFloor.id,
)
const dentistEmpfang: typeof locations.$inferSelect = await addLocation(
	dentistSite.id,
	'Empfang',
	dentist.id,
	'room',
	dentistFloor.id,
)
const dentistBehandlung1: typeof locations.$inferSelect = await addLocation(
	dentistSite.id,
	'Behandlung 1',
	dentist.id,
	'room',
	dentistFloor.id,
)

const ubiquiti: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'Ubiquiti' }).returning(),
)
const dell: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'Dell' }).returning(),
)
const fortinet: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'Fortinet' }).returning(),
)
const apc: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'APC' }).returning(),
)
const grandstream: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'Grandstream' }).returning(),
)
const generic: typeof manufacturers.$inferSelect = await one(
	db.insert(manufacturers).values({ name: 'Generic' }).returning(),
)

const switchType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({
			manufacturer_id: ubiquiti.id,
			model: 'USW-Pro-24',
			u_height: 1,
		})
		.returning(),
)
const firewallType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({
			manufacturer_id: fortinet.id,
			model: 'FortiGate 60F',
			u_height: 1,
		})
		.returning(),
)
const clientType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({
			manufacturer_id: dell.id,
			model: 'OptiPlex Micro',
			u_height: 1,
		})
		.returning(),
)
const phoneSystemType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: grandstream.id, model: 'UCM6302', u_height: 1 })
		.returning(),
)
const powerOutletBarType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: apc.id, model: 'Basic Rack PDU 1U', u_height: 1 })
		.returning(),
)
const cableOrganizerType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: apc.id, model: '1U Cable Management Panel', u_height: 1 })
		.returning(),
)
const tiConnectorType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: generic.id, model: 'TI Connector', u_height: 1 })
		.returning(),
)
const cloudKeyType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: ubiquiti.id, model: 'UniFi Cloud Key Gen2', u_height: 1 })
		.returning(),
)
const modemType: typeof device_types.$inferSelect = await one(
	db
		.insert(device_types)
		.values({ manufacturer_id: generic.id, model: 'Cable Modem', u_height: 1 })
		.returning(),
)

const rackType: typeof rack_types.$inferSelect = await one(
	db
		.insert(rack_types)
		.values({
			manufacturer_id: apc.id,
			model: 'NetShelter SX 24U',
			u_height: 24,
			form_factor: '4-post cabinet',
		})
		.returning(),
)
const dentistRack: typeof racks.$inferSelect = await addRack(
	dentistSite.id,
	dentistRoom.id,
	dentist.id,
	'DENT-R01',
	rackType.id,
)

await db
	.insert(device_type_interfaces)
	.values({ device_type_id: switchType.id, prefix: 'Port', count: 7, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: firewallType.id, prefix: 'WAN', count: 2, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: clientType.id, prefix: 'eth', count: 1, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: phoneSystemType.id, prefix: 'LAN', count: 1, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: tiConnectorType.id, prefix: 'LAN', count: 1, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: cloudKeyType.id, prefix: 'eth', count: 1, kind: 'ethernet' })
await db
	.insert(device_type_interfaces)
	.values({ device_type_id: modemType.id, prefix: 'LAN', count: 1, kind: 'ethernet' })

/**
 * Demo device role by name. `device_roles` survives the reset (the built-in
 * roles come from a migration), so an existing role is reused.
 */
async function deviceRole(name: string, icon: DeviceRoleIcon): Promise<number> {
	const row = await one(
		db
			.insert(device_roles)
			.values({ name, icon })
			.onConflictDoUpdate({ target: device_roles.name, set: { icon } })
			.returning({ id: device_roles.id }),
	)
	return row.id
}

const networkRole: number = await deviceRole('Network', 'switch')
/** Role of each demo device, by its device type. */
const roleOfType: Map<number, number> = new Map([
	[firewallType.id, await deviceRole('Firewall', 'firewall')],
	[phoneSystemType.id, await deviceRole('Phone system', 'phone')],
	[powerOutletBarType.id, await deviceRole('Power', 'ups')],
	[cableOrganizerType.id, await deviceRole('Cable management', 'patch-panel')],
	[switchType.id, networkRole],
	[clientType.id, await deviceRole('PC', 'desktop')],
	[tiConnectorType.id, await deviceRole('TI connector', 'router')],
	[cloudKeyType.id, await deviceRole('Cloud controller', 'cloud')],
	[modemType.id, await deviceRole('Modem', 'router')],
])

async function addDevice(
	typeId: number,
	siteId: number,
	locationId: number,
	rackId: number | null,
	tenantId: number | null,
	name: string,
	deviceId: string,
	serial: string,
	positionU: number | null,
): Promise<typeof devices.$inferSelect> {
	return await one(
		db
			.insert(devices)
			.values({
				device_type_id: typeId,
				device_role_id: roleOfType.get(typeId) ?? networkRole,
				site_id: siteId,
				location_id: locationId,
				rack_id: rackId,
				position_u: positionU,
				tenant_id: tenantId,
				face: positionU === null ? null : 'front',
				name,
				device_id: deviceId,
				serial,
			})
			.returning(),
	)
}

const dentistFirewall: typeof devices.$inferSelect = await addDevice(
	firewallType.id,
	dentistSite.id,
	dentistRoom.id,
	dentistRack.id,
	dentist.id,
	'DENT-FW-01',
	'100001',
	'FGT60F-DEMO-001',
	10,
)
const dentistPhoneSystem: typeof devices.$inferSelect = await addDevice(
	phoneSystemType.id,
	dentistSite.id,
	dentistRoom.id,
	dentistRack.id,
	dentist.id,
	'DENT-PBX-01',
	'100006',
	'UCM6302-DEMO-001',
	6,
)
await addDevice(
	powerOutletBarType.id,
	dentistSite.id,
	dentistRoom.id,
	dentistRack.id,
	dentist.id,
	'DENT-PDU-01',
	'100007',
	'APC-PDU-DEMO-001',
	4,
)
await addDevice(
	cableOrganizerType.id,
	dentistSite.id,
	dentistRoom.id,
	dentistRack.id,
	dentist.id,
	'DENT-CABLE-MGMT-01',
	'100008',
	'CM-PANEL-DEMO-001',
	2,
)
const dentistSwitch: typeof devices.$inferSelect = await addDevice(
	switchType.id,
	dentistSite.id,
	dentistRoom.id,
	dentistRack.id,
	dentist.id,
	'DENT-SW-01',
	'100002',
	'USW-DEMO-001',
	8,
)
const dentistBackofficeClient: typeof devices.$inferSelect = await addDevice(
	clientType.id,
	dentistSite.id,
	dentistBackoffice.id,
	null,
	dentist.id,
	'DENT-BACKOFFICE-01',
	'100003',
	'OPTIPLEX-DEMO-001',
	null,
)
const dentistEmpfangClient: typeof devices.$inferSelect = await addDevice(
	clientType.id,
	dentistSite.id,
	dentistEmpfang.id,
	null,
	dentist.id,
	'DENT-EMPFANG-01',
	'100004',
	'OPTIPLEX-DEMO-002',
	null,
)
const dentistBehandlung1Client: typeof devices.$inferSelect = await addDevice(
	clientType.id,
	dentistSite.id,
	dentistBehandlung1.id,
	null,
	dentist.id,
	'DENT-BEHANDLUNG-1-01',
	'100005',
	'OPTIPLEX-DEMO-003',
	null,
)
const dentistTiConnector: typeof devices.$inferSelect = await addDevice(
	tiConnectorType.id,
	dentistSite.id,
	dentistRoom.id,
	null,
	dentist.id,
	'DENT-TI-CONNECTOR-01',
	'100009',
	'TI-CONNECTOR-DEMO-001',
	null,
)
const dentistCloudKey: typeof devices.$inferSelect = await addDevice(
	cloudKeyType.id,
	dentistSite.id,
	dentistRoom.id,
	null,
	dentist.id,
	'DENT-CLOUD-KEY-01',
	'100010',
	'UCK-GEN2-DEMO-001',
	null,
)
const dentistModem: typeof devices.$inferSelect = await addDevice(
	modemType.id,
	dentistSite.id,
	dentistRoom.id,
	null,
	dentist.id,
	'DENT-MODEM-01',
	'100011',
	'MODEM-DEMO-001',
	null,
)
// Shelf demo: a separate shelf fixture at HE12 — 1 HE mount plus 3 HE
// reserved clearance above, mount not usable, full depth.
await db.insert(shelves).values({
	rack_id: dentistRack.id,
	name: 'DENT-SHELF-01',
	face: 'front',
	position_u: 12,
	mount_height: 1,
	mount_usable: false,
	reserved_height: 3,
	is_full_depth: true,
	description: 'Fachboden für Modem und Cloud Key.',
})
async function addInterfaces(
	deviceId: number,
	names: string[],
	/** Static address of these ports. */
	address?: string,
): Promise<Array<typeof interfaces.$inferSelect>> {
	const rows: Array<typeof interfaces.$inferSelect> = []
	for (const name of names) {
		const [row] = await db
			.insert(interfaces)
			.values({
				device_id: deviceId,
				name,
				kind: 'ethernet',
				...(address ? { ip_mode: 'static', ip_addresses: [address] } : {}),
			})
			.returning()
		if (row) {
			rows.push(row)
		}
	}
	return rows
}
const [
	dentSwitchPort,
	dentClientPort1,
	dentClientPort2,
	dentClientPort3,
	dentPhoneSystemSwitchPort,
	dentCloudKeySwitchPort,
	dentTiConnectorSwitchPort,
]: Array<typeof interfaces.$inferSelect> = await addInterfaces(dentistSwitch.id, [
	'Port1',
	'Port2',
	'Port3',
	'Port4',
	'Port5',
	'Port6',
	'Port7',
])
const [dentFirewallPort, dentModemFirewallPort]: Array<typeof interfaces.$inferSelect> =
	await addInterfaces(dentistFirewall.id, ['WAN1', 'WAN2'])
const [dentPhoneSystemPort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistPhoneSystem.id,
	['LAN1'],
	'10.20.20.10/24',
)
const [dentTiConnectorPort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistTiConnector.id,
	['LAN1'],
	'10.20.10.10/24',
)
const [dentCloudKeyPort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistCloudKey.id,
	['eth0'],
	'10.20.10.11/24',
)
const [dentModemPort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistModem.id,
	['LAN1'],
)
const [dentBackofficePort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistBackofficeClient.id,
	['eth1'],
)
const [dentEmpfangPort]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistEmpfangClient.id,
	['eth1'],
)
const [dentBehandlung1Port]: Array<typeof interfaces.$inferSelect> = await addInterfaces(
	dentistBehandlung1Client.id,
	['eth1'],
)

// IP plan: an office LAN with a DHCP pool and a phone network, both inside one block.
const [officeVlan, phoneVlan]: Array<typeof vlans.$inferSelect> = await db
	.insert(vlans)
	.values([
		{ tenant_id: dentist.id, site_id: dentistSite.id, vid: 10, name: 'Office' },
		{ tenant_id: dentist.id, site_id: dentistSite.id, vid: 20, name: 'Phones' },
	])
	.returning()
await db.insert(subnets).values({
	tenant_id: dentist.id,
	cidr: '10.20.0.0/16',
	name: 'Bright Smile Dental',
	status: 'container',
})
const officeSubnet: typeof subnets.$inferSelect = await one(
	db
		.insert(subnets)
		.values({
			tenant_id: dentist.id,
			site_id: dentistSite.id,
			vlan_id: officeVlan.id,
			cidr: '10.20.10.0/24',
			name: 'Office LAN',
			gateway: '10.20.10.1',
			dns_servers: ['10.20.10.1'],
		})
		.returning(),
)
await db.insert(subnets).values({
	tenant_id: dentist.id,
	site_id: dentistSite.id,
	vlan_id: phoneVlan.id,
	cidr: '10.20.20.0/24',
	name: 'Phones',
	gateway: '10.20.20.1',
})
await db.insert(ip_ranges).values([
	{
		subnet_id: officeSubnet.id,
		kind: 'static',
		start_ip: '10.20.10.10',
		end_ip: '10.20.10.49',
		description: 'Servers and appliances',
	},
	{
		subnet_id: officeSubnet.id,
		kind: 'dhcp',
		start_ip: '10.20.10.100',
		end_ip: '10.20.10.199',
	},
])
await db.insert(ip_reservations).values({
	subnet_id: officeSubnet.id,
	address: '10.20.10.150',
	name: 'dent-printer',
	mac: '00:11:22:33:44:55',
})
await db.insert(cables).values({
	a_interface_id: dentFirewallPort.id,
	b_interface_id: dentSwitchPort.id,
	kind: 'cat6a',
	label: 'Dental firewall to switch',
})
await db.insert(cables).values({
	a_interface_id: dentPhoneSystemPort.id,
	b_interface_id: dentPhoneSystemSwitchPort.id,
	kind: 'cat6a',
	label: 'Phone system to switch',
})
await db.insert(cables).values({
	a_interface_id: dentModemPort.id,
	b_interface_id: dentModemFirewallPort.id,
	kind: 'cat6a',
	label: 'Modem to firewall',
})
await db.insert(cables).values({
	a_interface_id: dentCloudKeyPort.id,
	b_interface_id: dentCloudKeySwitchPort.id,
	kind: 'cat6a',
	label: 'Cloud Key to switch',
})
await db.insert(cables).values({
	a_interface_id: dentTiConnectorPort.id,
	b_interface_id: dentTiConnectorSwitchPort.id,
	kind: 'cat6a',
	label: 'TI connector to switch',
})
await db.insert(cables).values({
	a_interface_id: dentBackofficePort.id,
	b_interface_id: dentClientPort1.id,
	kind: 'cat6a',
	label: 'Backoffice client to switch',
})
await db.insert(cables).values({
	a_interface_id: dentEmpfangPort.id,
	b_interface_id: dentClientPort2.id,
	kind: 'cat6a',
	label: 'Empfang client to switch',
})
await db.insert(cables).values({
	a_interface_id: dentBehandlung1Port.id,
	b_interface_id: dentClientPort3.id,
	kind: 'cat6a',
	label: 'Behandlung 1 client to switch',
})
/**
 * Grayscale PNG of `width` x `height` with `draw(x, y)` as the pixel value
 * (0 black .. 255 white). Enough for a demo floor plan without an image
 * dependency.
 */
function grayPng(
	width: number,
	height: number,
	draw: (x: number, y: number) => number,
): Uint8Array {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		return c >>> 0
	})
	const crc32 = (bytes: Uint8Array): number => {
		let c = 0xffffffff
		for (const byte of bytes) {
			c = (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8)
		}
		return (c ^ 0xffffffff) >>> 0
	}
	const chunk = (type: string, data: Uint8Array): Buffer => {
		const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
		const out = Buffer.alloc(body.length + 8)
		out.writeUInt32BE(data.length, 0)
		body.copy(out, 4)
		out.writeUInt32BE(crc32(body), body.length + 4)
		return out
	}
	const header = Buffer.alloc(13)
	header.writeUInt32BE(width, 0)
	header.writeUInt32BE(height, 4)
	header[8] = 8 // bit depth; color type 0 (grayscale) and the rest stay 0
	const rows = Buffer.alloc((width + 1) * height)
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			rows[y * (width + 1) + 1 + x] = draw(x, y)
		}
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', zlib.deflateSync(rows)),
		chunk('IEND', new Uint8Array()),
	])
}

// Ground floor plan: three rooms along the top, a hallway, the treatment
// room and the waiting room below. Coordinates are normalized to the
// reference image; on the drawn plan one image pixel is one centimeter.
type Rect = [x0: number, y0: number, x1: number, y1: number]
const planWidth = 1200
const planHeight = 800
const rooms: Record<string, Rect> = {
	empfang: [0.04, 0.06, 0.38, 0.44],
	backoffice: [0.38, 0.06, 0.7, 0.44],
	itCloset: [0.7, 0.06, 0.96, 0.44],
	behandlung1: [0.04, 0.58, 0.5, 0.94],
	waiting: [0.5, 0.58, 0.96, 0.94],
}
const doors: Rect[] = [
	[0.17, 0.43, 0.25, 0.45],
	[0.5, 0.43, 0.58, 0.45],
	[0.79, 0.43, 0.87, 0.45],
	[0.23, 0.57, 0.31, 0.59],
	[0.69, 0.57, 0.77, 0.59],
]
const inRect = (nx: number, ny: number, [x0, y0, x1, y1]: Rect): boolean =>
	nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1
const wall: number = 4 / planWidth
const groundFloorPng = grayPng(planWidth, planHeight, (x, y) => {
	const nx = x / planWidth
	const ny = y / planHeight
	const floor = inRect(nx, ny, [0.04, 0.44 + wall, 0.96, 0.58 - wall]) ? 235 : 250
	if (doors.some((door) => inRect(nx, ny, door))) {
		return floor
	}
	const onWall = Object.values(rooms).some(
		([x0, y0, x1, y1]) =>
			inRect(nx, ny, [x0 - wall, y0 - wall, x1 + wall, y1 + wall]) &&
			!inRect(nx, ny, [x0 + wall, y0 + wall, x1 - wall, y1 - wall]),
	)
	return onWall ? 40 : floor
})
/** Normalized image point to plan centimeters. */
const cm = (nx: number, ny: number): [number, number] => [
	Math.round(nx * planWidth),
	Math.round(ny * planHeight),
]
const rectPoints = ([x0, y0, x1, y1]: Rect): [number, number][] => [
	cm(x0, y0),
	cm(x1, y0),
	cm(x1, y1),
	cm(x0, y1),
]
const center = ([x0, y0, x1, y1]: Rect): { x: number; y: number } => {
	const [x, y] = cm((x0 + x1) / 2, (y0 + y1) / 2)
	return { x, y }
}
const wallOf = (a: [number, number], b: [number, number]): FloorplanWall => ({
	a: cm(...a),
	b: cm(...b),
	thickness: 10,
	height: DEFAULT_WALL_HEIGHT,
})
// The room outlines, the hallway between the rows included.
const walls: FloorplanWall[] = [
	wallOf([0.04, 0.06], [0.96, 0.06]),
	wallOf([0.04, 0.44], [0.96, 0.44]),
	wallOf([0.04, 0.58], [0.96, 0.58]),
	wallOf([0.04, 0.94], [0.96, 0.94]),
	wallOf([0.04, 0.06], [0.04, 0.94]),
	wallOf([0.96, 0.06], [0.96, 0.94]),
	wallOf([0.38, 0.06], [0.38, 0.44]),
	wallOf([0.7, 0.06], [0.7, 0.44]),
	wallOf([0.5, 0.58], [0.5, 0.94]),
]
// The doors of `doors`, on the hallway walls (1: top row, 2: bottom row).
const openings: FloorplanOpening[] = doors.map(([x0, y0, x1]) => {
	const [start] = cm(0.04, 0)
	const [middle] = cm((x0 + x1) / 2, 0)
	return {
		wall: y0 < 0.5 ? 1 : 2,
		kind: 'door',
		offset: middle - start,
		width: Math.round((x1 - x0) * planWidth),
		hinge: 'start',
		side: y0 < 0.5 ? 'left' : 'right',
		...DEFAULT_OPENING_HEIGHT.door,
	}
})

const groundFloorImage = (
	await createAttachment(
		{ location_id: dentistFloor.id },
		{ name: 'ground-floor.png', bytes: groundFloorPng },
		{ description: 'Ground floor plan', created_by: null },
	)
).unwrap()
const groundFloorPlan = (
	await createDrawing({ location_id: dentistFloor.id, width: planWidth, height: planHeight })
).unwrap()
await putDrawing(groundFloorPlan.id, {
	width: planWidth,
	height: planHeight,
	reference: { attachment_id: groundFloorImage.id, x: 0, y: 0, width: planWidth },
	offset: { x: 0, y: 0 },
	walls,
	openings,
	pillars: [],
	partitions: [],
	stairs: [],
	trays: [],
	desks: [],
	desk_groups: [],
	rooms: [
		{ location_id: dentistEmpfang.id, points: rectPoints(rooms.empfang as Rect) },
		{ location_id: dentistBackoffice.id, points: rectPoints(rooms.backoffice as Rect) },
		{ location_id: dentistRoom.id, points: rectPoints(rooms.itCloset as Rect) },
		{ location_id: dentistBehandlung1.id, points: rectPoints(rooms.behandlung1 as Rect) },
	],
	placements: [
		{
			rack_id: dentistRack.id,
			...center(rooms.itCloset as Rect),
			elevation: DEFAULT_MARKER_ELEVATION.rack,
		},
		...[
			[dentistEmpfangClient, rooms.empfang],
			[dentistBackofficeClient, rooms.backoffice],
			[dentistBehandlung1Client, rooms.behandlung1],
		].map(([device, room]) => ({
			device_id: (device as { id: number }).id,
			...center(room as Rect),
			elevation: DEFAULT_MARKER_ELEVATION.device,
		})),
	],
}).then((result) => result.unwrap())

await db.insert(users).values({
	username: 'demo',
	password_hash: await Bun.password.hash('demo-password'),
	provider: 'local',
	role_id: await fullAccessRoleId(),
})

console.log('Demo database reset')
console.log('Login: demo / demo-password')
console.log(
	'Created 1 tenant, 1 site, 1 24U rack, 10 device models, 1 rack type, 12 devices, 8 cables, 2 VLANs, 3 subnets, and 1 floor plan.',
)

await closeDb()
