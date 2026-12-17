/** The full network documentation of one site. */
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_LOCALE,
	type DocumentMessageKey,
	type DocumentModel,
	type DocumentText,
	type PanelPortSide,
	type SectionBlock,
	SITE_DOC_SECTIONS,
	type SiteDocOptions,
	type SiteDocSection,
	type TableBlock,
} from 'shared/src/documents'
import { contractedBundlesOfObjects } from '../../db/bundle_rules'
import { listSiteChanges } from '../../db/changelog'
import { tenantContactPersonsOf } from '../../db/contacts'
import { listDevicePorts, listDevices } from '../../db/devices'
import { getEmployee } from '../../db/employees'
import { getDrawing, listDrawings } from '../../db/floorplan_drawings'
import { inScope } from '../../db/list'
import { getElevation, listRackDevices, listRacks, type RackRow } from '../../db/racks'
import {
	getSite,
	getTenant,
	type LocationListRow,
	listLocations,
	type SiteRow,
	type TenantDetail,
} from '../../db/tenancy'
import { listVmPorts } from '../../db/virtual_machines'
import type { BuildContext } from '../registry'
import { type PanelPort, panelPorts } from './panel_ports'
import { deviceTables, NONE } from './rack_sheet'

/** Above this a site is beyond what a printed document can hold. */
const ALL = 100_000
const MAX_CHANGES = 500
const MAX_PLAN_HEIGHT_MM = 210
const DAY_S = 24 * 60 * 60

const SECTION_HEADINGS: Record<SiteDocSection, DocumentMessageKey> = {
	contacts: 'document.contactsSection',
	locations: 'document.locations',
	rooms: 'document.roomsSection',
	inventory: 'document.inventory',
	cabling: 'document.cabling',
	vms: 'document.vms',
	changes: 'document.appendix',
}

type DeviceItem = Extract<
	Awaited<ReturnType<typeof listDevices>>['items'][number],
	{ kind: 'device' }
>
type VmItem = Extract<Awaited<ReturnType<typeof listDevices>>['items'][number], { kind: 'vm' }>

/** What several sections read, loaded once. */
interface SiteData {
	site: SiteRow
	tenant: TenantDetail
	options: SiteDocOptions
	scope: readonly number[] | undefined
	/** The requester may see the changelog. */
	changes: boolean
	author: string
	now: Date
	locations: LocationListRow[]
	racks: RackRow[]
	devices: DeviceItem[]
	vms: VmItem[]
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

/** `20261214-0915`: identifies one export of the document. */
function version(date: Date): string {
	return date.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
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

function coverBlock(data: SiteData): Block {
	return {
		type: 'cover',
		title: { key: 'document.siteDoc' },
		subject: data.site.name,
		items: [
			{ label: { key: 'document.customer' }, value: data.tenant.name },
			{
				label: { key: 'document.customerNumber' },
				value: text(data.tenant.customer_number),
			},
			{ label: { key: 'entity.site.one' }, value: data.site.name },
			{ label: { key: 'document.date' }, value: formatDate(data.now) },
			{ label: { key: 'document.version' }, value: version(data.now) },
			{ label: { key: 'document.author' }, value: data.author },
		],
	}
}

async function contactsSection(data: SiteData): Promise<Block[]> {
	const { tenant, site } = data
	const contacts = await tenantContactPersonsOf(tenant.id)
	return [
		{
			type: 'key_values',
			items: [
				{ label: { key: 'document.customer' }, value: tenant.name },
				{
					label: { key: 'document.customerNumber' },
					value: text(tenant.customer_number),
				},
				{ label: { key: 'document.website' }, value: text(tenant.website) },
				{
					label: { key: 'document.phones' },
					value: text(tenant.phones.map((phone) => phone.number).join(', ')),
				},
				{
					label: { key: 'document.emails' },
					value: text(tenant.emails.map((email) => email.address).join(', ')),
				},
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
		{
			type: 'contacts',
			contacts: contacts
				.filter((contact) => contact.active)
				.map((contact) => ({
					name: contact.employee_name,
					...(contact.title ? { role: contact.title } : {}),
					emails: contact.emails.map((email) => email.address),
					phones: contact.phones.map((phone) => phone.number),
				})),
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
					max_height_mm: MAX_PLAN_HEIGHT_MM,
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

async function vmsSection(data: SiteData): Promise<Result<Block[], Error>> {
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
	return Result.ok([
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
	])
}

/** Changes to the site's objects in the period, newest first. */
async function changeLog(data: SiteData): Promise<Block[]> {
	const changes = await listSiteChanges({
		siteId: data.site.id,
		since: Math.floor(data.now.getTime() / 1000) - data.options.days * DAY_S,
		objects: {
			site: [data.site.id],
			location: data.locations.map((location) => location.id),
			rack: data.racks.map((rack) => rack.id),
			device: data.devices.map((device) => device.id),
			virtual_machine: data.vms.map((vm) => vm.id),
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
	return log
}

async function appendixSection(data: SiteData): Promise<Block[]> {
	const { options } = data
	// Without `changelog.view` the appendix only has the export info.
	const log = data.changes ? await changeLog(data) : null
	const info: Block = {
		type: 'key_values',
		items: [
			{ label: { key: 'document.exportedAt' }, value: formatDate(data.now, true) },
			{ label: { key: 'document.author' }, value: data.author },
			{ label: { key: 'document.version' }, value: version(data.now) },
			{
				label: { key: 'document.elevations' },
				value: {
					key:
						options.elevations === 'front'
							? 'document.elevationsFront'
							: 'document.elevationsBoth',
				},
			},
			{
				label: { key: 'document.period' },
				value: { key: 'document.periodDays', params: { days: options.days } },
			},
		],
	}
	// The section names are keys the client translates, so one item each.
	const included: Block = table(
		['document.sections'],
		options.sections.map((section) => [{ key: SECTION_HEADINGS[section] }]),
	)
	const exportInfo = subsection({ key: 'document.exportInfo' }, [info, included])
	if (!log) {
		return [exportInfo]
	}
	return [
		subsection({ key: 'document.changes', params: { days: options.days } }, log),
		exportInfo,
	]
}

/** The blocks of one section; `null` leaves it out (nothing to show). */
async function sectionBlocks(
	section: SiteDocSection,
	data: SiteData,
): Promise<Result<Block[] | null, Error>> {
	switch (section) {
		case 'contacts':
			return Result.ok(await contactsSection(data))
		case 'locations':
			return Result.ok(locationsSection(data))
		case 'rooms':
			return await roomsSection(data)
		case 'inventory':
			return Result.ok(await inventorySection(data))
		case 'cabling':
			return await cablingSection(data)
		case 'vms':
			return data.vms.length > 0 ? await vmsSection(data) : Result.ok(null)
		case 'changes':
			return Result.ok(await appendixSection(data))
	}
}

/** The requester's name: the employee's, else the account's. */
export async function authorName(user: BuildContext['user']): Promise<string> {
	if (user.employee_id !== null) {
		const employee = await getEmployee(user.employee_id)
		if (Result.isOk(employee)) {
			return employee.value.name
		}
	}
	return user.username
}

async function loadSiteData(
	site: SiteRow,
	tenant: TenantDetail,
	options: SiteDocOptions,
	{ scope, user, changes }: BuildContext,
): Promise<SiteData> {
	const list = { search: '', page: 1, limit: ALL, scopeTenantIds: scope }
	const [locations, racks, devices, author, bundles] = await Promise.all([
		listLocations({ ...list, site: [site.id], sort: 'name', order: 'asc' }),
		listRacks({ ...list, site: [site.id], sort: 'name', order: 'asc' }),
		listDevices({ ...list, site: site.id, kind: 'device', sort: 'name', order: 'asc' }),
		authorName(user),
		contractedBundlesOfObjects(tenant.id),
	])
	const siteDevices = devices.items.filter((item): item is DeviceItem => item.kind === 'device')
	// VMs have no site of their own: those hosted on the site's devices.
	const hosts = new Set(siteDevices.map((device) => device.id))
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
	return {
		site,
		tenant,
		options,
		scope,
		changes,
		author,
		now: new Date(),
		locations: locations.items,
		racks: racks.items,
		devices: siteDevices,
		vms,
		bundles,
	}
}

export async function buildSiteDoc(
	id: number,
	options: SiteDocOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const site = await getSite(id)
	if (Result.isError(site)) {
		return site
	}
	if (!inScope(site.value.tenant_id, context.scope)) {
		return Result.err(new Error('Site is outside your tenant scope'))
	}
	const tenant = await getTenant(site.value.tenant_id)
	if (Result.isError(tenant)) {
		return tenant
	}
	const data = await loadSiteData(site.value, tenant.value, options, context)
	const blocks: Block[] = [
		coverBlock(data),
		{ type: 'toc', heading: { key: 'document.contents' } },
	]
	for (const section of SITE_DOC_SECTIONS.filter((key) => options.sections.includes(key))) {
		const content = await sectionBlocks(section, data)
		if (Result.isError(content)) {
			return content
		}
		if (content.value) {
			blocks.push({
				type: 'section',
				heading: { key: SECTION_HEADINGS[section] },
				level: 1,
				toc: true,
				break_before: true,
				blocks: content.value,
			})
		}
	}
	return Result.ok({
		kind: 'site_doc',
		title: { key: 'document.siteDoc' },
		subject: site.value.name,
		generated_at: data.now.getTime(),
		orientation: 'portrait',
		header: {
			tenant_name: tenant.value.name,
			site_name: site.value.name,
			tenant_id: tenant.value.id,
		},
		blocks,
	})
}
