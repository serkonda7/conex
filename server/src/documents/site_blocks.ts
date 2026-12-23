/** The data blocks about one site (`site_*`), for its network documentation. */
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_LOCALE,
	type DocumentMessageKey,
	type DocumentText,
	type PanelPortSide,
	type SectionBlock,
	type SiteDataBlock,
	type TableBlock,
	type TemplateDocOptions,
} from 'shared/src/documents'
import { contractedBundlesOfObjects } from '../db/bundle_rules'
import { listSiteChanges } from '../db/changelog'
import { type ClusterListRow, clustersOfDevices } from '../db/clusters'
import { listDevicePorts, listDevices } from '../db/devices'
import { NotFoundError } from '../db/errors'
import { getDrawing, listDrawings } from '../db/floorplan_drawings'
import { getElevation, listRackDevices, listRacks, type RackRow } from '../db/racks'
import { getSite, type LocationListRow, listLocations, type SiteRow } from '../db/tenancy'
import { listVmPorts } from '../db/virtual_machines'
import { type PanelPort, panelPorts } from './builders/panel_ports'
import { deviceTables, NONE } from './rack_blocks'
import type { BuildContext } from './registry'

/** Above this a site is beyond what a printed document can hold. */
const ALL = 100_000
const MAX_CHANGES = 500
const MAX_PLAN_HEIGHT_MM = 210
/** Tallest a drawing gets on a landscape page, below its headings. */
const LANDSCAPE_HEIGHT_MM = 135
const DAY_S = 24 * 60 * 60

type DeviceItem = Extract<
	Awaited<ReturnType<typeof listDevices>>['items'][number],
	{ kind: 'device' }
>
type VmItem = Extract<Awaited<ReturnType<typeof listDevices>>['items'][number], { kind: 'vm' }>

/** What several blocks read, loaded once. */
export interface SiteData {
	site: SiteRow
	options: Pick<TemplateDocOptions, 'elevations' | 'days'>
	/** Printed on landscape pages. */
	landscape: boolean
	scope: readonly number[] | undefined
	/** The requester may see the changelog. */
	changes: boolean
	now: Date
	locations: LocationListRow[]
	racks: RackRow[]
	devices: DeviceItem[]
	vms: VmItem[]
	/** Clusters with a node at the site. */
	clusters: ClusterListRow[]
	bundles: Map<string, string[]>
}

const text = (value: string | null | undefined): string => value?.trim() || NONE

function formatDate(date: Date, time = false): string {
	return new Intl.DateTimeFormat(DOCUMENT_LOCALE, {
		dateStyle: 'medium',
		...(time ? { timeStyle: 'short' } : {}),
		timeZone: 'Europe/Berlin',
	}).format(date)
}

function address(street: string | null, postcode: string | null, city: string | null): string {
	return text([street, [postcode, city].filter(Boolean).join(' ')].filter(Boolean).join(', '))
}

function table(
	columns: DocumentMessageKey[],
	rows: DocumentText[][],
	empty?: DocumentMessageKey,
): TableBlock {
	return {
		type: 'table',
		columns: columns.map((key) => ({ label: { key } })),
		rows,
		...(empty ? { empty: { key: empty } } : {}),
	}
}

/** A sub-section listed in the table of contents. */
function subsection(heading: DocumentText, blocks: Block[]): SectionBlock {
	return { type: 'section', heading, level: 2, toc: true, blocks }
}

function byName<T extends { name: string }>(a: T, b: T): number {
	return a.name.localeCompare(b.name, undefined, { numeric: true })
}

/** Locations in tree order (parents before children), with their depth. */
function locationTree(
	locations: LocationListRow[],
): { location: LocationListRow; depth: number }[] {
	const known = new Set(locations.map((location) => location.id))
	const children = Map.groupBy(locations, (location) =>
		location.parent_id !== null && known.has(location.parent_id) ? location.parent_id : null,
	)
	const out: { location: LocationListRow; depth: number }[] = []
	const walk = (parent: number | null, depth: number): void => {
		const level = [...(children.get(parent) ?? [])].sort(
			(a, b) => (b.level ?? 0) - (a.level ?? 0) || byName(a, b),
		)
		for (const location of level) {
			out.push({ location, depth })
			walk(location.id, depth + 1)
		}
	}
	walk(null, 0)
	return out
}

function siteInfo({ site }: SiteData): Block[] {
	return [
		{
			type: 'key_values',
			items: [
				{ label: { key: 'entity.site.one' }, value: site.name },
				{
					label: { key: 'document.address' },
					value: address(
						site.physical_street,
						site.physical_postcode,
						site.physical_city,
					),
				},
			],
		},
	]
}

function locationsSection(data: SiteData): Block[] {
	return [
		table(
			['common.name', 'common.type', 'document.description'],
			locationTree(data.locations).map(({ location, depth }) => [
				`${' '.repeat(depth * 4)}${location.name}`,
				{ label: 'location_type', value: location.type },
				location.description ?? '',
			]),
			'document.noLocations',
		),
	]
}

async function floorPlans(data: SiteData): Promise<Result<Block[], Error>> {
	const listed = await listDrawings({
		search: '',
		page: 1,
		limit: ALL,
		site: data.site.id,
		sort: 'owner',
		order: 'asc',
		scopeTenantIds: data.scope,
	})
	const drawings = await Promise.all(listed.items.map((item) => getDrawing(item.id, data.scope)))
	const blocks: Block[] = []
	for (const drawing of drawings) {
		if (Result.isError(drawing)) {
			return drawing
		}
		if (drawing.value.walls.length === 0 && drawing.value.placements.length === 0) {
			continue
		}
		blocks.push(
			subsection(drawing.value.owner_name, [
				{
					type: 'floorplan',
					name: drawing.value.owner_name,
					drawing: drawing.value,
					max_height_mm: data.landscape ? LANDSCAPE_HEIGHT_MM : MAX_PLAN_HEIGHT_MM,
				},
			]),
		)
	}
	return Result.ok(blocks)
}

async function rackSection(
	data: SiteData,
	rack: RackRow,
	breakBefore: boolean,
): Promise<Result<Block, Error>> {
	const [elevation, devices] = await Promise.all([
		getElevation(rack.id),
		listRackDevices(rack.id),
	])
	if (Result.isError(elevation)) {
		return elevation
	}
	return Result.ok({
		type: 'section',
		heading: rack.name,
		level: 3,
		break_before: breakBefore,
		blocks: [
			{
				type: 'rack_elevation',
				name: rack.name,
				faces: data.options.elevations === 'front' ? ['front'] : ['front', 'rear'],
				elevation: elevation.value,
				...(data.landscape ? { max_height_mm: LANDSCAPE_HEIGHT_MM } : {}),
			},
			...deviceTables(devices, data.scope, 3),
		],
	})
}

/** Floor plans, then each room with its racks (elevations and device lists). */
async function roomsSection(data: SiteData): Promise<Result<Block[], Error>> {
	const plans = await floorPlans(data)
	if (Result.isError(plans)) {
		return plans
	}
	const blocks: Block[] = [...plans.value]
	const racksIn = Map.groupBy(data.racks, (rack) => rack.location_id)
	const rooms: { id: number | null; name: DocumentText }[] = locationTree(data.locations).map(
		({ location }) => ({ id: location.id, name: location.name }),
	)
	const placed = new Set(rooms.map((room) => room.id))
	// Racks without a room, or in one the requester cannot see.
	const loose = data.racks.filter(
		(rack) => rack.location_id === null || !placed.has(rack.location_id),
	)
	const groups = [
		...rooms.map((room) => ({ name: room.name, racks: racksIn.get(room.id) ?? [] })),
		{ name: { key: 'document.noRoom' } as DocumentText, racks: loose },
	]
	// Every rack's elevation and devices load at once; the groups keep their order.
	const loaded = await Promise.all(
		groups.map(async (group) => ({
			name: group.name,
			racks: await Promise.all(
				[...group.racks]
					.sort(byName)
					// The room's first rack shares the page with the room heading.
					.map((rack, index) => rackSection(data, rack, index > 0)),
			),
		})),
	)
	for (const group of loaded) {
		const sections: Block[] = []
		for (const section of group.racks) {
			if (Result.isError(section)) {
				return section
			}
			sections.push(section.value)
		}
		if (sections.length > 0) {
			// A rack fills most of a page: its headings must not be left behind.
			blocks.push({ ...subsection(group.name, sections), break_before: blocks.length > 0 })
		}
	}
	if (data.racks.length === 0) {
		blocks.push({ type: 'notice', tone: 'info', text: { key: 'document.noRacks' } })
	}
	return Result.ok(blocks)
}

const bundlesOf = (data: SiteData, kind: 'device' | 'vm', id: number): string =>
	text(data.bundles.get(`${kind}:${id}`)?.join(', '))

/** All devices of the site, one table per role. */
async function inventorySection(data: SiteData): Promise<Block[]> {
	const ports = await listDevicePorts(data.devices.map((device) => device.id))
	const roles = Map.groupBy(data.devices, (device) => device.device_role_id)
	const sections = [...roles.values()]
		.sort((a, b) => (a[0]?.device_role_name ?? '').localeCompare(b[0]?.device_role_name ?? ''))
		.map((devices) =>
			subsection(
				{
					role: devices[0]?.device_role_name ?? '',
					role_key: devices[0]?.device_role_key ?? null,
				},
				[
					table(
						[
							'common.name',
							'common.type',
							'document.serial',
							'document.ipAddresses',
							'document.status',
							'entity.location.one',
							'document.managedBundle',
						],
						[...devices]
							.sort(byName)
							.map((device) => [
								device.name,
								device.device_type_model,
								text(device.serial),
								text(
									(ports.get(device.id) ?? [])
										.flatMap((port) => port.ip_addresses)
										.join(', '),
								),
								{ label: 'device_status', value: device.status },
								text(device.location_name),
								bundlesOf(data, 'device', device.id),
							]),
					),
				],
			),
		)
	return sections.length > 0
		? sections
		: [{ type: 'notice', tone: 'info', text: { key: 'document.noDevices' } }]
}

/** Where a panel side leads: its direct peer, and behind further panels the end. */
function leadsTo(side: PanelPortSide | null): string {
	if (!side?.peer) {
		return NONE
	}
	return side.end && side.end !== side.peer ? `${side.peer} → ${side.end}` : side.peer
}

/** Outlets with room and switch port, then the assignment of every patch panel. */
async function cablingSection(data: SiteData): Promise<Result<Block[], Error>> {
	const panels = data.devices
		.filter((device) => device.device_role_key === 'patch-panel')
		.sort(byName)
	const traced = await Promise.all(
		panels.map(async (panel) => ({ panel, ports: await panelPorts(panel.id, data.scope) })),
	)
	const byPanel: { panel: DeviceItem; ports: PanelPort[] }[] = []
	for (const { panel, ports } of traced) {
		if (Result.isError(ports)) {
			return ports
		}
		byPanel.push({ panel, ports: ports.value })
	}
	const outlets = byPanel
		.flatMap(({ panel, ports }) => ports.map(({ cell }) => ({ panel: panel.name, cell })))
		.filter((outlet) => outlet.cell.room !== null)
		.sort((a, b) =>
			(a.cell.room ?? '').localeCompare(b.cell.room ?? '', undefined, { numeric: true }),
		)
	const blocks: Block[] = [
		subsection({ key: 'document.outlets' }, [
			table(
				[
					'entity.location.one',
					'document.outlet',
					'document.connectedDevice',
					'document.switchPort',
				],
				outlets.map(({ panel, cell }) => [
					cell.room ?? NONE,
					`${panel} ${cell.rear.name}`,
					cell.rear.end ?? cell.rear.peer ?? NONE,
					cell.switch_port ?? NONE,
				]),
				'document.noOutlets',
			),
		]),
	]
	for (const { panel, ports } of byPanel) {
		blocks.push(
			subsection(panel.name, [
				table(
					[
						'document.port',
						'entity.location.one',
						'document.frontPeer',
						'document.rearPeer',
					],
					ports.map(({ cell }) => [
						cell.front?.name ?? cell.rear.name,
						cell.room ?? NONE,
						leadsTo(cell.front),
						leadsTo(cell.rear),
					]),
				),
			]),
		)
	}
	if (panels.length === 0) {
		blocks.push({ type: 'notice', tone: 'info', text: { key: 'document.noPanels' } })
	}
	return Result.ok(blocks)
}

/** The clusters with all their nodes, also ones at other sites. */
function clusterTable({ clusters }: SiteData): Block[] {
	return clusters.length === 0
		? []
		: [
				subsection({ key: 'entity.cluster.other' }, [
					table(
						['common.name', 'document.clusterNodes', 'document.description'],
						clusters.map((cluster) => [
							cluster.name,
							text(cluster.nodes.map((node) => node.name).join(', ')),
							text(cluster.description),
						]),
					),
				]),
			]
}

/** The VMs, then the clusters; nothing without either. */
async function vmsSection(data: SiteData): Promise<Block[]> {
	if (data.vms.length === 0) {
		return clusterTable(data)
	}
	const ports = await listVmPorts(data.vms.map((vm) => vm.id))
	const rows: DocumentText[][] = [...data.vms]
		.sort(byName)
		.map((vm) => [
			vm.name,
			{ role: vm.device_role_name, role_key: vm.device_role_key },
			text(vm.host_name),
			text((ports.get(vm.id) ?? []).flatMap((port) => port.ip_addresses).join(', ')),
			{ label: 'device_status', value: vm.status },
			bundlesOf(data, 'vm', vm.id),
		])
	return [
		table(
			[
				'common.name',
				'entity.deviceRole.one',
				'document.host',
				'document.ipAddresses',
				'document.status',
				'document.managedBundle',
			],
			rows,
		),
		...clusterTable(data),
	]
}

/** Changes to the site's objects in the period, newest first; nothing without `changelog.view`. */
async function changesSection(data: SiteData): Promise<Block[]> {
	if (!data.changes) {
		return []
	}
	const changes = await listSiteChanges({
		siteId: data.site.id,
		since: Math.floor(data.now.getTime() / 1000) - data.options.days * DAY_S,
		objects: {
			site: [data.site.id],
			location: data.locations.map((location) => location.id),
			rack: data.racks.map((rack) => rack.id),
			device: data.devices.map((device) => device.id),
			virtual_machine: data.vms.map((vm) => vm.id),
			cluster: data.clusters.map((cluster) => cluster.id),
		},
		limit: MAX_CHANGES + 1,
		scopeTenantIds: data.scope,
	})
	const log: Block[] = [
		table(
			['document.date', 'document.user', 'document.action', 'common.type', 'document.object'],
			changes
				.slice(0, MAX_CHANGES)
				.map((change) => [
					formatDate(new Date(change.created_at * 1000), true),
					text(change.username),
					{ label: 'change_action', value: change.action },
					{ label: 'change_object', value: change.object_type },
					change.object_repr,
				]),
			'document.noChanges',
		),
	]
	if (changes.length > MAX_CHANGES) {
		log.push({
			type: 'notice',
			tone: 'info',
			text: { key: 'document.changesTruncated', params: { count: MAX_CHANGES } },
		})
	}
	return [subsection({ key: 'document.changes', params: { days: data.options.days } }, log)]
}

/** The blocks of one data block; none when there is nothing to show. */
export async function buildSiteBlock(
	block: SiteDataBlock,
	data: SiteData,
): Promise<Result<Block[], Error>> {
	switch (block) {
		case 'site_info':
			return Result.ok(siteInfo(data))
		case 'site_locations':
			return Result.ok(locationsSection(data))
		case 'site_rooms':
			return await roomsSection(data)
		case 'site_inventory':
			return Result.ok(await inventorySection(data))
		case 'site_cabling':
			return await cablingSection(data)
		case 'site_vms':
			return Result.ok(await vmsSection(data))
		case 'site_changes':
			return Result.ok(await changesSection(data))
	}
}

/** The site's data; an error when it is not a site of the tenant. */
export async function loadSiteData(
	siteId: number,
	tenantId: number,
	{ options, landscape }: Pick<SiteData, 'options' | 'landscape'>,
	{ scope, changes }: BuildContext,
	now: Date,
): Promise<Result<SiteData, Error>> {
	const found = await getSite(siteId)
	if (Result.isError(found)) {
		return found
	}
	const site = found.value
	if (site.tenant_id !== tenantId) {
		return Result.err(new NotFoundError('Site not found'))
	}
	const list = { search: '', page: 1, limit: ALL, scopeTenantIds: scope }
	const [locations, racks, devices, bundles] = await Promise.all([
		listLocations({ ...list, site: [site.id], sort: 'name', order: 'asc' }),
		listRacks({ ...list, site: [site.id], sort: 'name', order: 'asc' }),
		listDevices({ ...list, site: site.id, kind: 'device', sort: 'name', order: 'asc' }),
		contractedBundlesOfObjects(tenantId),
	])
	const siteDevices = devices.items.filter((item): item is DeviceItem => item.kind === 'device')
	// VMs have no site of their own: those hosted on the site's devices or
	// on clusters with a node among them.
	const hosts = new Set(siteDevices.map((device) => device.id))
	const clusters = await clustersOfDevices([...hosts])
	const vms =
		hosts.size === 0
			? []
			: (
					await listDevices({
						...list,
						kind: 'vm',
						hosts: [...hosts],
						sort: 'name',
						order: 'asc',
					})
				).items.filter((item): item is VmItem => item.kind === 'vm')
	return Result.ok({
		site,
		options,
		landscape,
		scope,
		changes,
		now,
		locations: locations.items,
		racks: racks.items,
		devices: siteDevices,
		vms,
		clusters,
		bundles,
	})
}
