/**
 * One-page overview of a room: its section of the floor plan, outlets with
 * their targets, racks, devices and desks.
 */
import { Result } from 'better-result'
import type {
	Block,
	DocumentMessageKey,
	DocumentModel,
	DocumentOptions,
	DocumentText,
	FloorplanView,
	PanelPortCell,
} from 'shared/src/documents'
import type { FloorplanDrawingJson } from 'shared/src/schemas'
import { listDeskEmployees } from '../../db/desks'
import { ValidationError } from '../../db/errors'
import { getDrawing, getDrawingWithTenant } from '../../db/floorplan_drawings'
import { ownerLocations, plansLinking } from '../../db/floorplan_markers'
import { inScope } from '../../db/list'
import { getElevation } from '../../db/racks'
import {
	listRoomDesks,
	listRoomDevices,
	listRoomOutlets,
	listRoomRacks,
	locationNamesOf,
	type RoomDeviceRow,
} from '../../db/rooms'
import { getLocation } from '../../db/tenancy'
import type { BuildContext } from '../registry'
import { panelPorts } from './panel_ports'
import { managementIp, NONE, surroundings } from './rack_sheet'

/** Table rows that still fit on one landscape page beside the drawings. */
const MAX_ROWS_ONE_PAGE = 30
/** Most racks whose elevations fit beside the floor plan. */
const MAX_RACKS_ONE_PAGE = 4
/** Floor shown around the room, cm. */
const VIEW_MARGIN = 40

/** The room's bounds on the plan; `undefined` when no room is drawn for it. */
function roomView(drawing: FloorplanDrawingJson, roomId: number): FloorplanView | undefined {
	const points = drawing.rooms
		.filter((room) => room.location_id === roomId)
		.flatMap((room) => room.points)
	if (points.length === 0) {
		return undefined
	}
	const xs = points.map(([x]) => x)
	const ys = points.map(([, y]) => y)
	const left = Math.max(0, Math.min(...xs) - VIEW_MARGIN)
	const top = Math.max(0, Math.min(...ys) - VIEW_MARGIN)
	return {
		x: left,
		y: top,
		width: Math.min(drawing.width, Math.max(...xs) + VIEW_MARGIN) - left,
		height: Math.min(drawing.height, Math.max(...ys) + VIEW_MARGIN) - top,
	}
}

/** The visible plan the room, or else one of its desks, is drawn on. */
async function roomPlan(
	roomId: number,
	locationIds: number[],
	scope: readonly number[] | undefined,
): Promise<Result<FloorplanDrawingJson | null, Error>> {
	const own = await plansLinking([roomId])
	for (const id of own.length > 0 ? own : await plansLinking(locationIds)) {
		const gate = await getDrawingWithTenant(id)
		if (Result.isOk(gate) && inScope(gate.value.tenant, scope)) {
			return getDrawing(id, scope)
		}
	}
	return Result.ok(null)
}

interface Outlet {
	panel: string
	cell: PanelPortCell
}

async function roomOutlets(
	locationIds: number[],
	scope: readonly number[] | undefined,
): Promise<Result<Outlet[], Error>> {
	const rows = await listRoomOutlets(locationIds, scope)
	const panels = await Promise.all(
		[...Map.groupBy(rows, (row) => row.device_id)].map(async ([panelId, inRoom]) => ({
			inRoom,
			ports: await panelPorts(panelId, scope),
		})),
	)
	const outlets: Outlet[] = []
	for (const { inRoom, ports } of panels) {
		if (Result.isError(ports)) {
			return ports
		}
		const wanted = new Set(inRoom.map((row) => row.id))
		outlets.push(
			...ports.value
				.filter((port) => wanted.has(port.rearId))
				.map((port) => ({ panel: inRoom[0]?.device_name ?? '', cell: port.cell })),
		)
	}
	return Result.ok(outlets)
}

function table(
	heading: DocumentMessageKey,
	columns: DocumentMessageKey[],
	rows: DocumentText[][],
): Block[] {
	return rows.length === 0
		? []
		: [
				{
					type: 'section',
					heading: { key: heading },
					level: 2,
					blocks: [
						{
							type: 'table',
							columns: columns.map((key) => ({ label: { key } })),
							rows,
						},
					],
				},
			]
}

/** `Rack A · U12`, the rack alone, or a dash; a rack outside `racks` stays unnamed. */
function mount(device: RoomDeviceRow, racks: ReadonlySet<number>): DocumentText {
	if (device.rack_name === null || device.rack_id === null || !racks.has(device.rack_id)) {
		return NONE
	}
	const u = device.position_u ?? device.shelf_position_u
	return u === null
		? device.rack_name
		: { key: 'document.rackPosition', params: { rack: device.rack_name, u } }
}

async function rackBlocks(
	racks: { id: number; name: string }[],
	maxHeight: number,
): Promise<Result<Block[], Error>> {
	const elevations = await Promise.all(
		racks.map(async (rack) => ({ rack, elevation: await getElevation(rack.id) })),
	)
	const blocks: Block[] = []
	for (const { rack, elevation } of elevations) {
		if (Result.isError(elevation)) {
			return elevation
		}
		blocks.push({
			type: 'section',
			heading: rack.name,
			level: 3,
			blocks: [
				{
					type: 'rack_elevation',
					name: rack.name,
					faces: ['front'],
					elevation: elevation.value,
					max_height_mm: maxHeight,
				},
			],
		})
	}
	return Result.ok(blocks)
}

/** `blocks` two side by side per row. */
function pairs(blocks: Block[]): Block[] {
	const rows: Block[] = []
	for (let i = 0; i < blocks.length; i += 2) {
		rows.push({
			type: 'columns',
			columns: [blocks.slice(i, i + 1), blocks.slice(i + 1, i + 2)],
		})
	}
	return rows
}

export async function buildRoomSheet(
	id: number,
	_options: DocumentOptions,
	{ scope }: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const found = await getLocation(id)
	if (Result.isError(found)) {
		return found
	}
	const room = found.value
	if (room.type !== 'room') {
		return Result.err(new ValidationError('The location is not a room'))
	}
	const locationIds = (await ownerLocations({ location_id: id })) ?? [id]
	const [names, parents, racks, desks, plan, outlets] = await Promise.all([
		surroundings({ site_id: room.site_id, location_id: id, tenant_id: room.tenant_id }, scope),
		locationNamesOf(room.parent_id === null ? [] : [room.parent_id], scope),
		listRoomRacks(locationIds, scope),
		listRoomDesks(locationIds, scope),
		roomPlan(id, locationIds, scope),
		roomOutlets(locationIds, scope),
	])
	if (Result.isError(plan)) {
		return plan
	}
	if (Result.isError(outlets)) {
		return outlets
	}
	// `racks` holds only the racks in scope; other tenants' devices show only
	// when mounted in one of them (by name, like the elevation).
	const visibleRacks = new Set(racks.map((rack) => rack.id))
	const devices = (
		await listRoomDevices(
			locationIds,
			racks.map((rack) => rack.id),
		)
	).filter(
		(device) =>
			inScope(device.tenant_id, scope) ||
			(device.rack_id !== null && visibleRacks.has(device.rack_id)),
	)
	const employees = await Promise.all(desks.map((desk) => listDeskEmployees(desk.id)))

	const onePage =
		outlets.value.length + devices.length + desks.length <= MAX_ROWS_ONE_PAGE &&
		racks.length <= MAX_RACKS_ONE_PAGE
	const elevations = await rackBlocks(racks, onePage && racks.length > 2 ? 70 : 140)
	if (Result.isError(elevations)) {
		return elevations
	}

	const facts: Block = {
		type: 'key_values',
		items: [
			{ label: { key: 'entity.tenant.one' }, value: names.tenant ?? NONE },
			{ label: { key: 'entity.site.one' }, value: names.site ?? NONE },
			{
				label: { key: 'document.partOf' },
				value: parents.get(room.parent_id ?? 0) ?? NONE,
			},
		],
	}
	const drawing: Block = plan.value
		? {
				type: 'floorplan',
				name: plan.value.owner_name,
				drawing: plan.value,
				view: roomView(plan.value, id),
				max_height_mm: onePage ? 140 : 160,
			}
		: { type: 'notice', tone: 'info', text: { key: 'document.noFloorPlan' } }
	const visible = (device: RoomDeviceRow): boolean => inScope(device.tenant_id, scope)
	const tables: Block[] = [
		...table(
			'document.outlets',
			['document.outlet', 'document.switchPort', 'document.connectedDevice'],
			outlets.value.map(({ panel, cell }) => [
				cell.jack === null
					? `${panel} ${cell.rear.name}`
					: `${panel} ${cell.jack} (${cell.rear.name})`,
				cell.switch_port ?? NONE,
				cell.rear.end ?? cell.rear.peer ?? NONE,
			]),
		),
		...table(
			'document.devices',
			['common.name', 'entity.deviceRole.one', 'document.position', 'document.managementIp'],
			devices.map((device) => [
				device.name,
				visible(device) ? device.role_name : NONE,
				mount(device, visibleRacks),
				visible(device) ? managementIp(device) : NONE,
			]),
		),
		...table(
			'document.desks',
			['document.desk', 'document.employees'],
			desks.map((desk, index) => [
				desk.name,
				employees[index]?.map((employee) => employee.name).join(', ') || NONE,
			]),
		),
	]

	let content: Block[]
	if (!onePage) {
		content = [facts, drawing, ...pairs(elevations.value), ...tables]
	} else if (elevations.value.length === 0) {
		content = [{ type: 'columns', columns: [[facts, drawing], tables] }]
	} else {
		const single = elevations.value.length === 1
		content = [
			{
				type: 'columns',
				widths: [4, single ? 2 : 4, 5],
				columns: [
					[facts, drawing],
					single ? elevations.value : pairs(elevations.value),
					tables,
				],
			},
		]
	}

	return Result.ok({
		kind: 'room_sheet',
		title: { key: 'document.roomSheet' },
		subject: room.name,
		generated_at: Date.now(),
		orientation: onePage ? 'landscape' : 'portrait',
		header: { tenant_name: names.tenant, site_name: names.site },
		blocks: content,
	})
}
