import { Result } from 'better-result'
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, or, sql } from 'drizzle-orm'
import type {
	ElevationDeviceRef,
	ElevationResponse,
	ElevationShelfDeviceRef,
	ElevationShelfRef,
	ElevationUnit,
	RackCreate,
	RackUpdate,
} from 'shared/src/schemas'
import { shelfBlockedRange } from 'shared/src/shelves'
import {
	device_roles,
	device_types,
	devices,
	interfaces,
	locations,
	rack_types,
	racks,
	shelves,
	sites,
	tenants,
} from '../schema'
import { checkBounds, faceOf, getOccupancy, type OccupantSpan } from '../services/occupancy'
import { removeAttachmentFiles } from '../storage'
import { type AttachmentRow, deleteOwnerAttachments } from './attachments'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import { NotFoundError } from './errors'
import { prunePlacements } from './floorplan_markers'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	checkNoDependents,
	checkTenantExists,
	exists,
	findById,
	insertedId,
	isPatchEmpty,
	orderOf,
	pageRows,
	pickDefined,
	searchCondition,
	subquery,
	tenantConditions,
	tryWrite,
} from './list'

export { shelfBlockedRange }

type RackRecord = typeof racks.$inferSelect
/** Rack height is computed from the linked rack type, not stored on racks. */
export type RackRow = Omit<RackRecord, 'height_u'> & { height_u: number }

/** Height of the outer rack row: its rack type's, 0 without one. */
const rackHeight = {
	height_u: sql<number>`coalesce((${subquery
		.select({ u_height: rack_types.u_height })
		.from(rack_types)
		.where(eq(rack_types.id, racks.rack_type_id))}), 0)`.mapWith(Number),
}

// ---------------------------------------------------------------------------
// Racks
// ---------------------------------------------------------------------------

const RACK_NAME_IN_USE = 'Rack name is already in use'

export interface RackListParams extends ListParams, TenantFilterParams {
	site?: number[]
	location?: number[]
	rack_type?: number[]
	sort: 'name' | 'site' | 'location' | 'description' | 'type' | 'height' | 'tenant'
	order: 'asc' | 'desc'
}

export async function listRacks(params: RackListParams): Promise<Page<RackRow>> {
	const where = and(
		searchCondition(params.search, [racks.name, racks.description]),
		params.site ? inArray(racks.site_id, params.site) : undefined,
		params.location ? inArray(racks.location_id, params.location) : undefined,
		params.rack_type ? inArray(racks.rack_type_id, params.rack_type) : undefined,
		...tenantConditions(racks.tenant_id, params),
	)
	const orderColumn = {
		name: racks.name,
		site: sites.name,
		location: locations.name,
		description: racks.description,
		type: rack_types.model,
		height: rackHeight.height_u,
		tenant: tenants.name,
	}[params.sort]
	return await pageRows(
		racks,
		where,
		[orderOf(orderColumn, params.order), asc(racks.name), asc(racks.id)],
		params,
		rackHeight,
		[
			[sites, eq(sites.id, racks.site_id)],
			[locations, eq(locations.id, racks.location_id)],
			[rack_types, eq(rack_types.id, racks.rack_type_id)],
			[tenants, eq(tenants.id, racks.tenant_id)],
		],
	)
}

export async function getRack(id: number): Promise<Result<RackRow, Error>> {
	const [row] = await getDb()
		.select({ ...getTableColumns(racks), ...rackHeight })
		.from(racks)
		.where(eq(racks.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Rack not found'))
}

/** Authoritative rack height in U, supplied by the rack type. */
export async function rackHeightOf(rack: Pick<RackRecord, 'rack_type_id'>): Promise<number> {
	if (rack.rack_type_id === null) {
		return 0
	}
	const [row] = await getDb()
		.select({ u_height: rack_types.u_height })
		.from(rack_types)
		.where(eq(rack_types.id, rack.rack_type_id))
		.limit(1)
	return row?.u_height ?? 0
}

/** Location must exist and belong to the rack's site; null clears the link. */
async function checkLocation(
	locationId: number | null | undefined,
	siteId: number,
): Promise<Result<undefined, Error>> {
	if (locationId === null || locationId === undefined) {
		return Result.ok(undefined)
	}
	if (
		!(await exists(locations, and(eq(locations.id, locationId), eq(locations.site_id, siteId))))
	) {
		return Result.err(new NotFoundError('Location not found in this site'))
	}
	return Result.ok(undefined)
}

export type RackTypeRow = typeof rack_types.$inferSelect

export function getRackType(id: number): Promise<Result<RackTypeRow, Error>> {
	return findById(rack_types, id, 'Rack type not found')
}

/** A U-mounted device with its type, as the elevation shows it. */
type MountedDevice = ElevationDeviceRef

function spanOf(device: MountedDevice): OccupantSpan {
	return {
		id: device.id,
		name: device.name,
		position_u: device.position_u,
		height_u: device.u_height,
		face: device.face,
		is_full_depth: device.is_full_depth,
	}
}

/**
 * U-consuming device spans of one rack. Devices span their template
 * `u_height`. Shelves contribute separately via `shelfSpansOf`. Exported so
 * `db/devices.ts` and `db/shelves.ts` validate mounts against the same rows
 * the elevation renders.
 */
async function deviceSpansOf(rackId: number): Promise<OccupantSpan[]> {
	return (await deviceDetailsOf(rackId)).map(spanOf)
}

/** Full device mount details behind each span, for the enriched elevation. */
async function deviceDetailsOf(rackId: number): Promise<MountedDevice[]> {
	const rows = await getDb()
		.select({
			id: devices.id,
			name: devices.name,
			position_u: devices.position_u,
			face: devices.face,
			status: devices.status,
			device_type_id: devices.device_type_id,
			device_type_model: device_types.model,
			u_height: device_types.u_height,
			is_full_depth: device_types.is_full_depth,
			role_name: device_roles.name,
			role_key: device_roles.key,
			role_icon: device_roles.icon,
		})
		.from(devices)
		.innerJoin(device_types, eq(devices.device_type_id, device_types.id))
		.innerJoin(device_roles, eq(devices.device_role_id, device_roles.id))
		.where(and(eq(devices.rack_id, rackId), isNotNull(devices.position_u)))
		// Front and rear devices can share a U: `id` keeps their order stable.
		.orderBy(asc(devices.position_u), asc(devices.id))
	return rows.map((row) => ({
		...row,
		position_u: row.position_u as number,
		face: faceOf(row.face),
		is_full_depth: row.is_full_depth,
	}))
}

/** Shelf mount columns of one rack, ordered by bottom-U (no devices). */
async function shelfMountsOf(rackId: number): Promise<Omit<ElevationShelfRef, 'devices'>[]> {
	const rows = await getDb()
		.select({
			id: shelves.id,
			name: shelves.name,
			face: shelves.face,
			position_u: shelves.position_u,
			mount_height: shelves.mount_height,
			mount_usable: shelves.mount_usable,
			reserved_height: shelves.reserved_height,
			is_full_depth: shelves.is_full_depth,
		})
		.from(shelves)
		.where(eq(shelves.rack_id, rackId))
		.orderBy(asc(shelves.position_u))
	return rows.map((row) => ({
		...row,
		face: faceOf(row.face),
	}))
}

/** Full shelf mount details for one rack, ordered by bottom-U. */
async function shelfDetailsOf(rackId: number): Promise<ElevationShelfRef[]> {
	const onShelves = new Map<number, ElevationShelfDeviceRef[]>()
	const [mounts, shelved] = await Promise.all([
		shelfMountsOf(rackId),
		getDb()
			.select({
				id: devices.id,
				name: devices.name,
				status: devices.status,
				shelf_id: devices.shelf_id,
				device_type_model: device_types.model,
				role_name: device_roles.name,
				role_key: device_roles.key,
				role_icon: device_roles.icon,
			})
			.from(devices)
			.innerJoin(device_types, eq(devices.device_type_id, device_types.id))
			.innerJoin(device_roles, eq(devices.device_role_id, device_roles.id))
			.where(and(eq(devices.rack_id, rackId), isNotNull(devices.shelf_id)))
			.orderBy(asc(devices.name), asc(devices.id)),
	])
	for (const { shelf_id, ...device } of shelved) {
		if (shelf_id === null) {
			continue
		}
		const list = onShelves.get(shelf_id) ?? []
		list.push(device)
		onShelves.set(shelf_id, list)
	}
	return mounts.map((mount) => ({ ...mount, devices: onShelves.get(mount.id) ?? [] }))
}

/** U-blocking spans of shelves (at most one span per shelf). */
function shelfSpans(details: Omit<ElevationShelfRef, 'devices'>[]): OccupantSpan[] {
	const spans: OccupantSpan[] = []
	for (const s of details) {
		const blocked = shelfBlockedRange(s)
		if (!blocked) {
			continue
		}
		spans.push({
			id: -s.id,
			name: s.name ?? 'shelf',
			position_u: blocked.position_u,
			height_u: blocked.height_u,
			face: s.face,
			is_full_depth: s.is_full_depth,
		})
	}
	return spans
}

/** All U-consuming spans of one rack: devices plus shelf blockers. */
export async function rackSpansOf(rackId: number): Promise<OccupantSpan[]> {
	// Sequential: mount checks may run inside a transaction.
	return [...(await deviceSpansOf(rackId)), ...shelfSpans(await shelfMountsOf(rackId))]
}

/**
 * Shrinking below the topmost occupied U would strand devices outside the
 * rack; reject with the same bounds error creation uses.
 */
export async function checkRackHeight(
	rackId: number,
	height: number,
): Promise<Result<undefined, Error>> {
	for (const span of await rackSpansOf(rackId)) {
		const bounds = checkBounds(span, height, `Device "${span.name}"`)
		if (Result.isError(bounds)) {
			return bounds
		}
	}
	return Result.ok(undefined)
}

export async function createRack(input: RackCreate): Promise<Result<RackRow, Error>> {
	for (const guard of await Promise.all([
		checkExists(sites, input.site_id, 'Site not found'),
		getRackType(input.rack_type_id),
		checkTenantExists(input.tenant_id),
		checkLocation(input.location_id, input.site_id),
	])) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	const row: Omit<RackRecord, 'id'> = {
		site_id: input.site_id,
		location_id: input.location_id ?? null,
		tenant_id: input.tenant_id ?? null,
		rack_type_id: input.rack_type_id,
		name: input.name,
		description: input.description ?? null,
	}
	const id = await tryWrite(
		async () => insertedId(await getDb().insert(racks).values(row).returning({ id: racks.id })),
		RACK_NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('rack', await getRack(id.value))
}

export async function updateRack(id: number, input: RackUpdate): Promise<Result<RackRow, Error>> {
	const current = await getRack(id)
	if (Result.isError(current)) {
		return current
	}
	const node = current.value
	for (const guard of [
		await checkTenantExists(input.tenant_id),
		await checkLocation(input.location_id, node.site_id),
	]) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	let effectiveHeight = node.height_u
	if (input.rack_type_id !== undefined) {
		const rackType = await getRackType(input.rack_type_id)
		if (Result.isError(rackType)) {
			return rackType
		}
		effectiveHeight = rackType.value.u_height
	}
	if (effectiveHeight !== node.height_u) {
		const fits = await checkRackHeight(id, effectiveHeight)
		if (Result.isError(fits)) {
			return fits
		}
	}
	const patch = pickDefined(input, [
		'name',
		'rack_type_id',
		'location_id',
		'tenant_id',
		'description',
	])
	if (!isPatchEmpty(patch)) {
		// Another location can take the rack out of its floor plan's scope.
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					await getDb().update(racks).set(patch).where(eq(racks.id, id))
					if (patch.location_id !== undefined && patch.location_id !== node.location_id) {
						// Devices (shelf devices too) take the location of their rack.
						await getDb()
							.update(devices)
							.set({ location_id: patch.location_id })
							.where(eq(devices.rack_id, id))
						await prunePlacements()
					}
				}),
			RACK_NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('rack', node, await getRack(id))
}

export async function deleteRack(id: number): Promise<Result<RackRow, Error>> {
	const current = await getRack(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[devices, eq(devices.rack_id, id), 'Rack still has devices; move or delete them first'],
		[shelves, eq(shelves.rack_id, id), 'Rack still has shelves; move or delete them first'],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	// Attachments go with their rack; their files only after the commit.
	const deleted = await tryWrite(() =>
		withTransaction(async (): Promise<AttachmentRow[]> => {
			const removed = await deleteOwnerAttachments({ rack_id: id })
			await getDb().delete(racks).where(eq(racks.id, id))
			return removed
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	await removeAttachmentFiles(deleted.value)
	return await logDelete('rack', current.value)
}

/** Ordered U map of a rack, top-down (highest U first). */
export async function getElevation(id: number): Promise<Result<ElevationResponse, Error>> {
	const current = await getRack(id)
	if (Result.isError(current)) {
		return current
	}
	const rack = current.value
	const [details, shelfDetails] = await Promise.all([deviceDetailsOf(id), shelfDetailsOf(id)])
	const blockers = shelfSpans(shelfDetails)
	const occupancy = getOccupancy(rack.height_u, [...details.map(spanOf), ...blockers])
	if (Result.isError(occupancy)) {
		return occupancy
	}
	const deviceById = new Map(details.map((d) => [d.id, d]))
	const shelvesAt = (u: number): ElevationShelfRef[] =>
		shelfDetails.filter((s) => {
			const blocked = shelfBlockedRange(s)
			return (
				blocked !== null &&
				u >= blocked.position_u &&
				u < blocked.position_u + blocked.height_u
			)
		})
	const units: ElevationUnit[] = [...occupancy.value.units].reverse().map((u) => {
		const deviceId = u.device?.id ?? null
		const at = shelvesAt(u.u)
		return {
			u: u.u,
			device: (deviceId !== null && deviceId > 0 ? deviceById.get(deviceId) : null) ?? null,
			devices: details.filter((d) => d.position_u <= u.u && d.position_u + d.u_height > u.u),
			shelf: at[0] ?? null,
			shelves: at,
		}
	})
	return Result.ok({
		rack_id: rack.id,
		height_u: rack.height_u,
		units,
		reserved_u: blockers.reduce((sum, s) => sum + s.height_u, 0),
		shelves: shelfDetails,
	})
}

/** A device in a rack (U-mounted or on a shelf) with what documents list of it. */
export interface RackDeviceRow {
	id: number
	name: string
	tenant_id: number | null
	role_name: string
	role_key: string | null
	device_type_model: string
	u_height: number
	position_u: number | null
	shelf_id: number | null
	/** Position of the shelf the device sits on. */
	shelf_position_u: number | null
	ports: {
		name: string
		kind: string
		side: string | null
		ip_addresses: string[]
	}[]
}

/** Mounted and shelved devices of a rack, top-down, with their ports. */
export async function listRackDevices(rackId: number): Promise<RackDeviceRow[]> {
	const rows = await getDb()
		.select({
			id: devices.id,
			name: devices.name,
			tenant_id: devices.tenant_id,
			role_name: device_roles.name,
			role_key: device_roles.key,
			device_type_model: device_types.model,
			u_height: device_types.u_height,
			position_u: devices.position_u,
			shelf_id: devices.shelf_id,
			shelf_position_u: shelves.position_u,
		})
		.from(devices)
		.innerJoin(device_types, eq(devices.device_type_id, device_types.id))
		.innerJoin(device_roles, eq(devices.device_role_id, device_roles.id))
		.leftJoin(shelves, eq(devices.shelf_id, shelves.id))
		.where(
			and(
				eq(devices.rack_id, rackId),
				or(isNotNull(devices.position_u), isNotNull(devices.shelf_id)),
			),
		)
		.orderBy(
			desc(sql`coalesce(${devices.position_u}, ${shelves.position_u})`),
			asc(devices.name),
			asc(devices.id),
		)
	if (rows.length === 0) {
		return []
	}
	const ports = await getDb()
		.select({
			device_id: interfaces.device_id,
			name: interfaces.name,
			kind: interfaces.kind,
			side: interfaces.side,
			ip_addresses: interfaces.ip_addresses,
		})
		.from(interfaces)
		.where(
			inArray(
				interfaces.device_id,
				rows.map((row) => row.id),
			),
		)
		.orderBy(asc(interfaces.id))
	const byDevice = Map.groupBy(ports, (port) => port.device_id)
	return rows.map((row) => ({ ...row, ports: byDevice.get(row.id) ?? [] }))
}
