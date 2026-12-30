import { Result } from 'better-result'
import {
	and,
	asc,
	count,
	eq,
	getTableColumns,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	notInArray,
	or,
	type SQL,
	type SQLWrapper,
	sql,
} from 'drizzle-orm'
import { alias, unionAll } from 'drizzle-orm/pg-core'
import { passThroughGroup, portKindsCompatible, WIFI_KINDS } from 'shared/src/ports'
import { swapTargets } from 'shared/src/rack_spans'
import type {
	DeviceCreate,
	DeviceListKind,
	DeviceListQuery,
	DeviceMove,
	DeviceRoleIcon,
	DeviceUpdate,
	DeviceWarrantyFilter,
	ExpandedInterface,
	InterfaceCreate,
	InterfaceUpdate,
	ModuleKey,
	ObjectModules,
	OutletJson,
	OutletListQuery,
	PoeType,
	PortSide,
	WirelessLinkJson,
} from 'shared/src/schemas'
import { expandStub, expandStubs, WARRANTY_EXPIRING_DAYS } from 'shared/src/schemas'
import {
	clusters,
	device_employees,
	device_roles,
	device_type_interfaces,
	device_types,
	devices,
	employees,
	floorplan_drawing_placements,
	floorplan_drawings,
	interfaces,
	locations,
	manufacturers,
	panel_jacks,
	racks,
	shelves,
	sites,
	tenants,
	virtual_machines,
} from '../schema'
import { checkBounds, checkOverlap, type Face, faceOf } from '../services/occupancy'
import { isOutOfSync } from '../services/template_sync'
import { cableEnds, deviceHasCables } from './cables'
import { logCreate, logDelete, logUpdate, logUpdates } from './changelog'
import { type DbHandle, getDb, withTransaction } from './connection'
import { atDesk, type DeskEmployeeRef, type DeskRef, deskEmployeesOf, deskIdOf } from './desks'
import { claimDeviceId } from './device_ids'
import { checkDeviceRoleExists, deviceRoleSubtrees } from './device_roles'
import { checkEmployeeAssignments } from './employees'
import { ConflictError, DuplicateError, NotFoundError } from './errors'
import { deleteExternalLinks } from './external_links'
import { prunePlacements } from './floorplan_markers'
import { isNetworkPort, NO_IP_CONFIG, resolveIpConfig } from './ip_config'
import type { ListParams, Page, TenantFilterParams } from './list'
import {
	checkExists,
	checkTenantExists,
	deviceIdSearchCondition,
	findOne,
	inScope,
	insertedId,
	isPatchEmpty,
	isTaken,
	macSearchCondition,
	offsetOf,
	orderOf,
	pageOf,
	pickDefined,
	relatedValue,
	scopeCondition,
	searchCondition,
	tenantConditions,
	tryWrite,
	wireFlag,
} from './list'
import {
	hasModule,
	type ModuleOwner,
	matchesSoftware,
	moduleFieldValue,
	modulesOf,
	removeObjectModule,
	setObjectModule,
} from './object_modules'
import { rackHeightOf, rackSpansOf } from './racks'
import { getDeviceType, stubsOf } from './templates'
import { INJECTOR_ROLE_KEY } from './trace'
import {
	deviceHasVirtualMachines,
	retenantHostedVms,
	type VirtualMachineRow,
} from './virtual_machines'
import {
	checkMemberships,
	membershipsOf,
	pruneWirelessMemberships,
	wirelessLinksOf,
	writeMemberships,
} from './wireless_networks'

/** The columns of a `devices` row. */
type DeviceColumns = typeof devices.$inferSelect

/** A device with the ids of its assigned employees (ascending) and its modules. */
export type DeviceRow = DeviceColumns & {
	employee_ids: number[]
	modules: ObjectModules
}

/** An assigned employee as shown in lists: id and display name. */
export interface EmployeeRef {
	id: number
	name: string
}

// The outer device is referenced by hand (`devices`.`id`): drizzle renders the
// columns of a single-table select unqualified, which would rebind them inside
// the subquery. jsonb, not an int array: Bun's driver returns int arrays as
// `Int32Array`.

/** Ids of the employees assigned to the selected device, ascending. */
const deviceEmployeeIds: SQL<number[]> = sql<number[]>`coalesce((
	select jsonb_agg("de"."employee_id" order by "de"."employee_id")
	from ${device_employees} as "de"
	where "de"."device_id" = ${devices}."id"
), '[]'::jsonb)`

/** Employees assigned to the selected device, by name. */
function employeeRefsOf(deviceId: SQL): SQL<EmployeeRef[]> {
	return sql<EmployeeRef[]>`coalesce((
		select jsonb_agg(jsonb_build_object('id', "e"."id", 'name', "e"."name") order by "e"."name", "e"."id")
		from ${device_employees} as "de"
		join ${employees} as "e" on "e"."id" = "de"."employee_id"
		where "de"."device_id" = ${deviceId}
	), '[]'::jsonb)`
}

/** Modules of the selected device. */
const deviceModules: SQL<ObjectModules> = modulesOf('device', sql`${devices}."id"`)

/** Columns of a `DeviceRow`. */
const deviceColumns: ReturnType<typeof getTableColumns<typeof devices>> & {
	employee_ids: SQL<number[]>
	modules: SQL<ObjectModules>
} = {
	...getTableColumns(devices),
	employee_ids: deviceEmployeeIds,
	modules: deviceModules,
}
export type InterfaceRow = typeof interfaces.$inferSelect

/** Wire shape of an interface: the row as stored (`connected` is flipped by cables). */
export type InterfaceJson = InterfaceRow

/**
 * A port of a device's port list, with the PoE type of its device-type stub
 * and, for Wi-Fi ports, the wireless networks it takes part in.
 */
export interface DevicePortJson extends InterfaceJson {
	poe_type: PoeType | null
	wireless: WirelessLinkJson[]
}

// ---------------------------------------------------------------------------
// Placement validation
// ---------------------------------------------------------------------------

interface MountInput {
	rack_id: number | null
	position_u: number | null
	face: Face
	is_full_depth: boolean
}

/**
 * Placement states (exactly one):
 * | unracked           | rack null | position null | any u_height |
 * | rack-assigned only | rack set  | position null | any          |
 * | U-mounted          | rack set  | position set  | >= 1         |
 *
 * Shelves live in their own table and only compete for U space, so mounts
 * validate against devices plus shelf blockers. `excludeDeviceId` skips
 * the device being updated so a no-op move is not self-conflicting.
 */
async function checkPlacement(
	deviceName: string,
	mount: MountInput,
	template: { u_height: number },
	excludeDeviceId?: number,
): Promise<Result<undefined, Error>> {
	if (mount.rack_id === null) {
		if (mount.position_u !== null) {
			return Result.err(new ConflictError('Unracked device cannot have a rack position'))
		}
		return Result.ok(undefined)
	}
	const rack = await findOne(racks, eq(racks.id, mount.rack_id))
	if (!rack) {
		return Result.err(new NotFoundError('Rack not found'))
	}
	if (mount.position_u === null) {
		// Rack-assigned but unmounted: displays as unracked, needs no U.
		return Result.ok(undefined)
	}
	if (template.u_height < 1) {
		return Result.err(new ConflictError('Device type must consume at least 1 U'))
	}
	const label = `Device "${deviceName}"`
	const candidate = {
		id: excludeDeviceId ?? 0,
		name: deviceName,
		position_u: mount.position_u,
		height_u: template.u_height,
		face: mount.face,
		is_full_depth: mount.is_full_depth,
	}
	const bounds = checkBounds(candidate, await rackHeightOf(rack), label)
	if (Result.isError(bounds)) {
		return bounds
	}
	return checkOverlap(candidate, await rackSpansOf(mount.rack_id), label, excludeDeviceId)
}

/** Whether the device's current rack mount takes the U height and depth of `type`. */
export async function checkMountFits(
	device: DeviceRow,
	type: { u_height: number; is_full_depth: boolean },
): Promise<Result<undefined, Error>> {
	const mount: MountInput = {
		rack_id: device.rack_id,
		position_u: device.position_u,
		face: faceOf(device.face),
		is_full_depth: type.is_full_depth,
	}
	return checkPlacement(device.name, mount, type, device.id)
}

interface ShelfPlacementInput {
	rack_id?: number | null
	position_u?: number | null
	face?: Face
	shelf_id?: number | null
}

/**
 * Normalizes the shelf half of a placement. Placing on a shelf pins the
 * rack to the shelf's rack and clears U position and face; moving a shelved
 * device to another rack or onto a U takes it off its shelf.
 */
async function normalizeShelf<T extends ShelfPlacementInput>(
	input: T,
	current?: { rack_id: number | null; shelf_id: number | null },
): Promise<Result<T, Error>> {
	if (input.shelf_id === undefined || input.shelf_id === null) {
		const leavesShelf =
			input.shelf_id === undefined &&
			current?.shelf_id !== null &&
			current?.shelf_id !== undefined &&
			((input.rack_id !== undefined && input.rack_id !== current.rack_id) ||
				(input.position_u !== undefined && input.position_u !== null))
		return Result.ok(leavesShelf ? { ...input, shelf_id: null } : input)
	}
	const shelf = await findOne(shelves, eq(shelves.id, input.shelf_id))
	if (!shelf) {
		return Result.err(new NotFoundError('Shelf not found'))
	}
	if (input.rack_id !== undefined && input.rack_id !== null && input.rack_id !== shelf.rack_id) {
		return Result.err(new ConflictError('Shelf is mounted in another rack'))
	}
	if (input.position_u !== undefined && input.position_u !== null) {
		return Result.err(new ConflictError('A device on a shelf has no U position'))
	}
	return Result.ok({ ...input, rack_id: shelf.rack_id, position_u: null, face: null })
}

/**
 * Resolves the placement of a device into the columns it stores. Site and
 * location are derived, never trusted from the client: a rack (or a shelf,
 * which pins its rack) gives site and location, a location gives its site,
 * a site alone stays as is. Nothing given places the device nowhere.
 */
export async function resolvePlacement(input: {
	rack_id: number | null
	location_id: number | null
	site_id: number | null
}): Promise<Result<{ site_id: number | null; location_id: number | null }, Error>> {
	if (input.rack_id !== null) {
		const rack = await findOne(racks, eq(racks.id, input.rack_id))
		return rack
			? Result.ok({ site_id: rack.site_id, location_id: rack.location_id })
			: Result.err(new NotFoundError('Rack not found'))
	}
	if (input.location_id !== null) {
		const location = await findOne(locations, eq(locations.id, input.location_id))
		return location
			? Result.ok({ site_id: location.site_id, location_id: location.id })
			: Result.err(new NotFoundError('Location not found'))
	}
	const site = await checkExists(sites, input.site_id, 'Site not found')
	return Result.isError(site) ? site : Result.ok({ site_id: input.site_id, location_id: null })
}

const DEVICE_ID_IN_USE = 'Device ID is already in use'

/** Maps a device unique violation (the device ID is the only unique field). */
function duplicateDeviceError(_err: unknown): Error {
	return new DuplicateError(DEVICE_ID_IN_USE)
}

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------

type DeviceListParams = Omit<DeviceListQuery, 'tenant' | 'tenant_group'> &
	TenantFilterParams & {
		/** Only VMs on one of these devices or on a cluster of theirs (server-side callers). */
		hosts?: readonly number[]
	}

/**
 * Display names of a list row's related rows, so a list renders without
 * lookup requests. A name the requester's tenant scope does not cover is
 * null (the client falls back to the id, as a lookup miss did).
 */
interface DeviceListNames {
	device_role_name: string
	/** Built-in role key (localized label on the client). */
	device_role_key: string | null
	device_role_icon: DeviceRoleIcon | null
	/** Assigned employees by name (a VM has at most one). */
	employees: EmployeeRef[]
	tenant_name: string | null
}

/** One device list row: a physical device or a virtual machine (with its host's name). */
export type DeviceListItem =
	| ({
			kind: 'device'
			shelf_name: string | null
			shelf_position_u: number | null
			/**
			 * Ports or role differ from the device type (see `db/template_sync.ts`);
			 * only computed when listing by `device_type`.
			 */
			out_of_sync: boolean
			device_type_model: string
			rack_name: string | null
			site_name: string | null
			location_name: string | null
			/** Floor plan (attachment) the device is placed on, null when unplaced. */
			floorplan_id: number | null
			/** The plan's owner (site or location) name, as plan links name it. */
			floorplan_name: string | null
	  } & DeviceListNames &
			DeviceRow)
	/** `host_name`: of the host device or the cluster. */
	| ({ kind: 'vm'; host_name: string | null } & DeviceListNames & VirtualMachineRow)

const nullInt = (name: string): SQL.Aliased<number | null> =>
	sql<number | null>`NULL::integer`.as(name)
const nullText = (name: string): SQL.Aliased<string | null> =>
	sql<string | null>`NULL::text`.as(name)

/**
 * A related row's `name` for a list row, NULL unless `visible` (the
 * related row lies in the requester's tenant scope; `undefined` without a
 * scope). Rows of a scoped list are in scope, their related rows need not
 * be (a shared rack, a site of another tenant), and the name must not tell
 * more than the id did.
 */
function scopedName(
	name: SQLWrapper,
	visible: SQL | undefined,
	as: string,
): SQL.Aliased<string | null> {
	return (
		visible === undefined
			? sql<string | null>`${name}`
			: sql<string | null>`CASE WHEN ${visible} THEN ${name} END`
	).as(as)
}

/**
 * Matches devices of the interface's own tenant (cables never cross
 * tenants, see `connectCable`) with a port (other than the interface itself,
 * not of its own pass-through, not unpatched) that `portsCompatible` accepts as its
 * peer. Kinds are free-form, so the compatible ones are picked from those in
 * use.
 */
async function compatiblePortCondition(interfaceId: number): Promise<SQL | undefined> {
	const db = getDb()
	const [local] = await db
		.select({
			id: interfaces.id,
			kind: interfaces.kind,
			side: interfaces.side,
			rear_port_id: interfaces.rear_port_id,
			tenant_id: devices.tenant_id,
		})
		.from(interfaces)
		.innerJoin(devices, eq(devices.id, interfaces.device_id))
		.where(eq(interfaces.id, interfaceId))
		.limit(1)
	if (!local) {
		return sql`false`
	}
	const kinds = (await db.selectDistinct({ kind: interfaces.kind }).from(interfaces))
		.map((row) => row.kind)
		.filter((kind) => portKindsCompatible(local.kind, kind))
	if (kinds.length === 0) {
		return sql`false`
	}
	const group = passThroughGroup(local)
	const peerGroup = sql`CASE ${interfaces.side} WHEN 'rear' THEN ${interfaces.id} WHEN 'front' THEN ${interfaces.rear_port_id} END`
	return and(
		local.tenant_id === null
			? isNull(devices.tenant_id)
			: eq(devices.tenant_id, local.tenant_id),
		inArray(
			devices.id,
			db
				.select({ id: interfaces.device_id })
				.from(interfaces)
				.where(
					and(
						inArray(interfaces.kind, kinds),
						ne(interfaces.id, local.id),
						eq(interfaces.patched, true),
						group === null ? undefined : sql`${peerGroup} IS DISTINCT FROM ${group}`,
					),
				),
		),
	)
}

/** Devices a circuit passes through (see `db/trace.ts`): with panel ports, or PoE injectors. */
function passThroughCondition(): SQL | undefined {
	const db = getDb()
	return or(
		inArray(
			devices.id,
			db
				.select({ id: interfaces.device_id })
				.from(interfaces)
				.where(isNotNull(interfaces.side)),
		),
		inArray(
			devices.device_role_id,
			db
				.select({ id: device_roles.id })
				.from(device_roles)
				.where(eq(device_roles.key, INJECTOR_ROLE_KEY)),
		),
	)
}

/** Devices in any of the warranty states; the end date is the last covered day. */
function warrantyCondition(
	states: readonly DeviceWarrantyFilter[],
	days: number = WARRANTY_EXPIRING_DAYS,
): SQL | undefined {
	const conditions: Record<DeviceWarrantyFilter, SQL | undefined> = {
		expired: lt(devices.warranty_end, sql`CURRENT_DATE`),
		expiring: and(
			gte(devices.warranty_end, sql`CURRENT_DATE`),
			// Inlined: a bound parameter leaves `date + $n` ambiguous.
			lte(devices.warranty_end, sql`CURRENT_DATE + ${sql.raw(String(days))}`),
		),
		none: isNull(devices.warranty_end),
	}
	return or(...states.map((state) => conditions[state]))
}

/**
 * Devices and virtual machines in one list (`UNION ALL`), sorted and paged
 * together. Rack, device type, manufacturer, site and placed filters only apply to
 * devices and the host filter only to VMs, so setting one hides the other
 * kind. Sort keys are computed per branch (VMs sort by host name on
 * `mount` and have no type). `cluster` lists both: its nodes and its VMs. The total counts both tables on their filters
 * alone, without the union and its joins, so each filter must only need
 * columns of its own table (related ones through subqueries).
 */
export async function listDevices(params: DeviceListParams): Promise<Page<DeviceListItem>> {
	const db = getDb()
	// A role matches its descendant roles too (nested roles).
	const roleIds = params.role ? await deviceRoleSubtrees(params.role) : undefined
	const notRoleIds = params.role_not ? await deviceRoleSubtrees(params.role_not) : undefined
	const deviceOnly =
		params.site !== undefined ||
		params.location !== undefined ||
		params.rack !== undefined ||
		params.device_type !== undefined ||
		params.manufacturer !== undefined ||
		params.available === true ||
		params.placed !== undefined ||
		params.compatible_with !== undefined ||
		params.pass_through === true ||
		params.mountable === true ||
		params.desk_employee !== undefined ||
		params.desk !== undefined ||
		params.past_eol !== undefined ||
		params.warranty !== undefined
	const compatible =
		params.compatible_with === undefined
			? undefined
			: await compatiblePortCondition(params.compatible_with)
	const listsDevices = params.kind !== 'vm' && params.host === undefined
	const listsVms = params.kind !== 'device' && !deviceOnly
	const deviceWhere = listsDevices
		? and(
				params.search
					? or(
							searchCondition(params.search, [
								devices.name,
								devices.device_id,
								devices.serial,
							]),
							matchesSoftware('device', sql`${devices}."id"`, params.search),
							deviceIdSearchCondition(params.search, devices.device_id),
							// `= ANY(ARRAY(…))`, not `IN (…)`: the type subquery runs once and
							// the arm stays an index condition, so the trigram indexes on the
							// device columns combine in one BitmapOr. An `IN` subquery in an OR
							// is a per-row filter and forces a full scan of devices. The array
							// holds matching ids only; racks and locations below work the same way.
							sql`${devices.device_type_id} = ANY(ARRAY(${db
								.select({ id: device_types.id })
								.from(device_types)
								.innerJoin(
									manufacturers,
									eq(manufacturers.id, device_types.manufacturer_id),
								)
								.where(
									searchCondition(params.search, [
										device_types.model,
										manufacturers.name,
									]),
								)}))`,
							// Rack and location as the list names them: a name outside the
							// scope is not shown, so it must not match either.
							sql`${devices.rack_id} = ANY(ARRAY(${db
								.select({ id: racks.id })
								.from(racks)
								.where(
									and(
										searchCondition(params.search, [racks.name]),
										scopeCondition(racks.tenant_id, params.scopeTenantIds),
									),
								)}))`,
							sql`${devices.location_id} = ANY(ARRAY(${db
								.select({ id: locations.id })
								.from(locations)
								.where(
									and(
										searchCondition(params.search, [locations.name]),
										scopeCondition(locations.tenant_id, params.scopeTenantIds),
									),
								)}))`,
						)
					: undefined,
				params.available
					? and(
							isNull(devices.rack_id),
							isNull(devices.location_id),
							sql`not exists (select 1 from ${device_employees} as "de" where "de"."device_id" = ${devices}."id")`,
							sql`not exists (select 1 from ${floorplan_drawing_placements} as "fp" where "fp"."device_id" = ${devices}."id")`,
						)
					: undefined,
				params.cluster ? eq(devices.cluster_id, params.cluster) : undefined,
				params.site ? eq(devices.site_id, params.site) : undefined,
				params.location ? eq(devices.location_id, params.location) : undefined,
				params.rack ? inArray(devices.rack_id, params.rack) : undefined,
				roleIds ? inArray(devices.device_role_id, roleIds) : undefined,
				notRoleIds ? notInArray(devices.device_role_id, notRoleIds) : undefined,
				params.device_type ? eq(devices.device_type_id, params.device_type) : undefined,
				params.manufacturer
					? inArray(
							devices.device_type_id,
							db
								.select({ id: device_types.id })
								.from(device_types)
								.where(inArray(device_types.manufacturer_id, params.manufacturer)),
						)
					: undefined,
				params.employee
					? sql`exists (select 1 from ${device_employees} as "de" where "de"."device_id" = ${devices}."id" and ${inArray(sql`"de"."employee_id"`, params.employee)})`
					: undefined,
				atDesk(sql`${devices}."location_id"`, params.desk, params.desk_employee),
				params.module
					? hasModule('device', sql`${devices}."id"`, params.module)
					: undefined,
				...tenantConditions(devices.tenant_id, params),
				params.status ? inArray(devices.status, params.status) : undefined,
				params.placed === undefined
					? undefined
					: params.placed
						? isNotNull(devices.position_u)
						: isNull(devices.position_u),
				compatible,
				params.pass_through ? passThroughCondition() : undefined,
				params.warranty
					? warrantyCondition(params.warranty, params.warranty_days)
					: undefined,
				params.mountable || params.past_eol !== undefined
					? inArray(
							devices.device_type_id,
							db
								.select({ id: device_types.id })
								.from(device_types)
								.where(
									and(
										params.mountable
											? gte(device_types.u_height, 1)
											: undefined,
										params.past_eol === undefined
											? undefined
											: params.past_eol
												? lt(device_types.eol_date, sql`CURRENT_DATE`)
												: or(
														isNull(device_types.eol_date),
														gte(
															device_types.eol_date,
															sql`CURRENT_DATE`,
														),
													),
									),
								),
						)
					: undefined,
			)
		: sql`false`
	const vmWhere = listsVms
		? and(
				or(
					searchCondition(params.search, [virtual_machines.name]),
					matchesSoftware('vm', sql`${virtual_machines}."id"`, params.search),
				),
				params.host ? eq(virtual_machines.host_device_id, params.host) : undefined,
				params.cluster ? eq(virtual_machines.cluster_id, params.cluster) : undefined,
				params.hosts
					? or(
							inArray(virtual_machines.host_device_id, [...params.hosts]),
							inArray(
								virtual_machines.cluster_id,
								db
									.select({ id: devices.cluster_id })
									.from(devices)
									.where(inArray(devices.id, [...params.hosts])),
							),
						)
					: undefined,
				roleIds ? inArray(virtual_machines.device_role_id, roleIds) : undefined,
				notRoleIds ? notInArray(virtual_machines.device_role_id, notRoleIds) : undefined,
				params.employee
					? inArray(virtual_machines.employee_id, params.employee)
					: undefined,
				params.module
					? hasModule('vm', sql`${virtual_machines}."id"`, params.module)
					: undefined,
				...tenantConditions(virtual_machines.tenant_id, params),
				params.status ? inArray(virtual_machines.status, params.status) : undefined,
			)
		: sql`false`
	const hosts = alias(devices, 'host')
	const scope = params.scopeTenantIds
	// The plan a device is placed on (at most one) and its owner; a plan
	// whose owner lies outside the scope is left out, as in `listFloorplanLinks`.
	const planSites = alias(sites, 'plan_site')
	const planLocations = alias(locations, 'plan_location')
	const planVisible = and(
		isNotNull(floorplan_drawings.id),
		scopeCondition(sql`coalesce(${planSites.tenant_id}, ${planLocations.tenant_id})`, scope),
	)
	const sortsByModule = moduleFieldValue(sql`modules`, params.sort) !== null
	const noModules = sql<ObjectModules>`NULL::jsonb`.as('modules')
	const deviceBranch = db
		.select({
			kind: sql<DeviceListKind>`'device'`.as('kind'),
			id: devices.id,
			name: devices.name,
			status: devices.status,
			device_role_id: devices.device_role_id,
			tenant_id: devices.tenant_id,
			modules: sortsByModule ? deviceModules.as('modules') : noModules,
			employee_id: nullInt('employee_id'),
			description: devices.description,
			device_type_id: sql<number | null>`${devices.device_type_id}`.as('device_type_id'),
			site_id: devices.site_id,
			location_id: devices.location_id,
			rack_id: devices.rack_id,
			face: devices.face,
			position_u: devices.position_u,
			shelf_id: devices.shelf_id,
			shelf_name: sql<string | null>`${shelves.name}`.as('shelf_name'),
			shelf_position_u: sql<number | null>`${shelves.position_u}`.as('shelf_position_u'),
			serial: devices.serial,
			// Text: the raw driver rows would carry a `Date`.
			warranty_end: sql<string | null>`${devices.warranty_end}::text`.as('warranty_end'),
			device_id: devices.device_id,
			host_device_id: nullInt('host_device_id'),
			cluster_id: devices.cluster_id,
			sort_role: sql<string>`${device_roles.name}`.as('sort_role'),
			sort_type: sql<string | null>`${device_types.model}`.as('sort_type'),
			sort_mount: sql<string | null>`${racks.name}`.as('sort_mount'),
			// First assigned employee by name.
			sort_employee:
				params.sort === 'employee'
					? sql<string | null>`(
						select min("e"."name")
						from ${device_employees} as "de"
						join ${employees} as "e" on "e"."id" = "de"."employee_id"
						where "de"."device_id" = ${devices}."id"
					)`.as('sort_employee')
					: nullText('sort_employee'),
			sort_tenant: sql<string | null>`${tenants.name}`.as('sort_tenant'),
			sort_site: sql<string | null>`${sites.name}`.as('sort_site'),
			device_role_key: sql<string | null>`${device_roles.key}`.as('device_role_key'),
			device_role_icon: sql<DeviceRoleIcon | null>`${device_roles.icon}`.as(
				'device_role_icon',
			),
			rack_name: scopedName(racks.name, scopeCondition(racks.tenant_id, scope), 'rack_name'),
			site_name: scopedName(sites.name, scopeCondition(sites.tenant_id, scope), 'site_name'),
			location_name: scopedName(
				locations.name,
				scopeCondition(locations.tenant_id, scope),
				'location_name',
			),
			floorplan_id: sql<
				number | null
			>`CASE WHEN ${planVisible} THEN ${floorplan_drawings.id} END`.as('floorplan_id'),
			floorplan_name: scopedName(
				sql`coalesce(${planSites.name}, ${planLocations.name})`,
				planVisible,
				'floorplan_name',
			),
		})
		.from(devices)
		.innerJoin(device_roles, eq(device_roles.id, devices.device_role_id))
		.innerJoin(device_types, eq(device_types.id, devices.device_type_id))
		.leftJoin(racks, eq(racks.id, devices.rack_id))
		.leftJoin(shelves, eq(shelves.id, devices.shelf_id))
		.leftJoin(sites, eq(sites.id, devices.site_id))
		.leftJoin(locations, eq(locations.id, devices.location_id))
		.leftJoin(
			floorplan_drawing_placements,
			eq(floorplan_drawing_placements.device_id, devices.id),
		)
		.leftJoin(
			floorplan_drawings,
			eq(floorplan_drawings.id, floorplan_drawing_placements.drawing_id),
		)
		.leftJoin(planSites, eq(planSites.id, floorplan_drawings.site_id))
		.leftJoin(planLocations, eq(planLocations.id, floorplan_drawings.location_id))
		.leftJoin(tenants, eq(tenants.id, devices.tenant_id))
		.where(deviceWhere)
	const vmBranch = db
		.select({
			kind: sql<DeviceListKind>`'vm'`.as('kind'),
			id: virtual_machines.id,
			name: virtual_machines.name,
			status: virtual_machines.status,
			device_role_id: virtual_machines.device_role_id,
			tenant_id: virtual_machines.tenant_id,
			modules: sortsByModule
				? modulesOf('vm', sql`${virtual_machines}."id"`).as('modules')
				: noModules,
			employee_id: virtual_machines.employee_id,
			description: virtual_machines.description,
			device_type_id: nullInt('device_type_id'),
			site_id: nullInt('site_id'),
			location_id: nullInt('location_id'),
			rack_id: nullInt('rack_id'),
			face: nullText('face'),
			position_u: nullInt('position_u'),
			shelf_id: nullInt('shelf_id'),
			shelf_name: nullText('shelf_name'),
			shelf_position_u: nullInt('shelf_position_u'),
			serial: nullText('serial'),
			warranty_end: nullText('warranty_end'),
			device_id: nullText('device_id'),
			host_device_id: virtual_machines.host_device_id,
			cluster_id: virtual_machines.cluster_id,
			sort_role: sql<string>`${device_roles.name}`.as('sort_role'),
			sort_type: nullText('sort_type'),
			sort_mount: sql<string | null>`coalesce(${hosts.name}, ${clusters.name})`.as(
				'sort_mount',
			),
			sort_employee:
				params.sort === 'employee'
					? sql<
							string | null
						>`${relatedValue(employees.name, employees.id, virtual_machines.employee_id)}`.as(
							'sort_employee',
						)
					: nullText('sort_employee'),
			sort_tenant: sql<string | null>`${tenants.name}`.as('sort_tenant'),
			sort_site: nullText('sort_site'),
			device_role_key: sql<string | null>`${device_roles.key}`.as('device_role_key'),
			device_role_icon: sql<DeviceRoleIcon | null>`${device_roles.icon}`.as(
				'device_role_icon',
			),
			rack_name: nullText('rack_name'),
			site_name: nullText('site_name'),
			location_name: nullText('location_name'),
			floorplan_id: nullInt('floorplan_id'),
			floorplan_name: nullText('floorplan_name'),
		})
		.from(virtual_machines)
		.innerJoin(device_roles, eq(device_roles.id, virtual_machines.device_role_id))
		.leftJoin(hosts, eq(hosts.id, virtual_machines.host_device_id))
		.leftJoin(clusters, eq(clusters.id, virtual_machines.cluster_id))
		.leftJoin(tenants, eq(tenants.id, virtual_machines.tenant_id))
		.where(vmWhere)
	const rows = db.$with('device_list').as(unionAll(deviceBranch, vmBranch))
	// Modules and employees are read here and not in the branches: Postgres
	// computes them after sort and limit, so only for the rows of the page.
	const isVm = sql`"device_list"."kind" = 'vm'`
	const rowId = sql`"device_list"."id"`
	const pageQuery = db
		.with(rows)
		.select({
			...rows._.selectedFields,
			modules:
				sql<ObjectModules>`case when ${isVm} then ${modulesOf('vm', rowId)} else ${modulesOf('device', rowId)} end`.as(
					'modules',
				),
			employees: sql<EmployeeRef[]>`case when ${isVm} then coalesce((
				select jsonb_build_array(jsonb_build_object('id', "e"."id", 'name', "e"."name"))
				from ${employees} as "e"
				where "e"."id" = "device_list"."employee_id"
			), '[]'::jsonb) else ${employeeRefsOf(rowId)} end`.as('employees'),
		})
		.from(rows)
		.orderBy(...deviceOrder(rows, params), asc(rows.name), asc(rows.kind), asc(rows.id))
		.limit(params.limit)
		.offset(offsetOf(params))
	const [items, deviceTotal, vmTotal] = await Promise.all([
		// `execute` returns the driver's rows as they are. Awaiting the query would
		// decode every column of every row, the largest CPU cost of this list. Only
		// for columns that need no decoding (integer, text, jsonb), each with a name.
		db.execute(pageQuery) as unknown as Promise<Awaited<typeof pageQuery>>,
		listsDevices ? db.$count(devices, deviceWhere) : 0,
		listsVms ? db.$count(virtual_machines, vmWhere) : 0,
	])
	// Only the device list of a device type shows it.
	const outOfSync = params.device_type ? await outOfSyncDevices(items) : new Set<number>()
	return pageOf(
		items.map((row) => toListItem(row, outOfSync)),
		deviceTotal + vmTotal,
		params,
	)
}

/** Ids of the listed devices whose ports or role differ from their device type. */
async function outOfSyncDevices(
	rows: {
		kind: DeviceListKind
		id: number
		device_type_id: number | null
		device_role_id: number
	}[],
): Promise<Set<number>> {
	const listed = rows.filter((row) => row.kind === 'device')
	if (listed.length === 0) {
		return new Set()
	}
	const db = getDb()
	const typeIds = [...new Set(listed.flatMap((row) => row.device_type_id ?? []))]
	const defaultRoles = new Map(
		(
			await db
				.select({ id: device_types.id, role: device_types.default_device_role_id })
				.from(device_types)
				.where(inArray(device_types.id, typeIds))
		).map((row) => [row.id, row.role]),
	)
	const stubs = await db
		.select()
		.from(device_type_interfaces)
		.where(inArray(device_type_interfaces.device_type_id, typeIds))
		.orderBy(asc(device_type_interfaces.id))
	const ports = await db
		.select()
		.from(interfaces)
		.where(
			inArray(
				interfaces.device_id,
				listed.map((row) => row.id),
			),
		)
		.orderBy(asc(interfaces.id))
	const expansions = new Map(
		typeIds.map((id) => [id, expandStubs(stubs.filter((stub) => stub.device_type_id === id))]),
	)
	const portsOf = Map.groupBy(ports, (port) => port.device_id)
	const out = new Set<number>()
	for (const { id, device_type_id, device_role_id } of listed) {
		const expected = expansions.get(device_type_id ?? 0)
		const defaultRole = defaultRoles.get(device_type_id ?? 0) ?? null
		// A broken type cannot be applied, so it offers no sync either.
		if (
			expected &&
			Result.isOk(expected) &&
			((defaultRole !== null && defaultRole !== device_role_id) ||
				isOutOfSync(expected.value, portsOf.get(id) ?? []))
		) {
			out.add(id)
		}
	}
	return out
}

/** A raw union row: the columns of both kinds, the other kind's ones null. */
type DeviceListRow = Omit<DeviceColumns, 'device_type_id'> & {
	modules: ObjectModules
	kind: DeviceListKind
	employee_id: number | null
	employees: EmployeeRef[]
	shelf_name: string | null
	shelf_position_u: number | null
	device_type_id: number | null
	host_device_id: number | null
	sort_role: string
	sort_type: string | null
	sort_mount: string | null
	sort_tenant: string | null
	device_role_key: string | null
	device_role_icon: DeviceRoleIcon | null
	sort_employee: string | null
	rack_name: string | null
	site_name: string | null
	location_name: string | null
	floorplan_id: number | null
	floorplan_name: string | null
}

/** Narrows a union row to its kind's columns. */
function toListItem(row: DeviceListRow, outOfSync: Set<number>): DeviceListItem {
	const shared = {
		id: row.id,
		name: row.name,
		status: row.status,
		device_role_id: row.device_role_id,
		tenant_id: row.tenant_id,
		cluster_id: row.cluster_id,
		modules: row.modules,
		description: row.description,
		device_role_name: row.sort_role,
		device_role_key: row.device_role_key,
		device_role_icon: row.device_role_icon,
		// Rows of a scoped list lie in the scope, so their tenant is visible,
		// and assigned employees belong to the row's tenant (composite FK).
		employees: row.employees,
		tenant_name: row.sort_tenant,
	}
	if (row.kind === 'vm') {
		return {
			kind: 'vm',
			...shared,
			employee_id: row.employee_id,
			host_device_id: row.host_device_id,
			host_name: row.sort_mount,
		}
	}
	return {
		kind: 'device',
		...shared,
		employee_ids: row.employees.map((employee) => employee.id).sort((a, b) => a - b),
		device_type_id: row.device_type_id ?? 0,
		device_type_model: row.sort_type ?? '',
		rack_name: row.rack_name,
		site_id: row.site_id,
		site_name: row.site_name,
		location_id: row.location_id,
		location_name: row.location_name,
		floorplan_id: row.floorplan_id,
		floorplan_name: row.floorplan_name,
		rack_id: row.rack_id,
		face: row.face,
		position_u: row.position_u,
		shelf_id: row.shelf_id,
		shelf_name: row.shelf_name,
		shelf_position_u: row.shelf_position_u,
		out_of_sync: outOfSync.has(row.id),
		serial: row.serial,
		warranty_end: row.warranty_end,
		device_id: row.device_id,
	}
}

/** ORDER BY terms for a device list sort over the union's sort keys. */
function deviceOrder(
	rows: {
		name: SQLWrapper
		status: SQLWrapper
		device_id: SQLWrapper
		position_u: SQLWrapper
		sort_role: SQLWrapper
		sort_type: SQLWrapper
		sort_mount: SQLWrapper
		sort_employee: SQLWrapper
		sort_tenant: SQLWrapper
		sort_site: SQLWrapper
		location_name: SQLWrapper
		floorplan_name: SQLWrapper
		serial: SQLWrapper
		warranty_end: SQLWrapper
		description: SQLWrapper
		modules: SQLWrapper
	},
	params: DeviceListParams,
): SQL[] {
	const moduleField = moduleFieldValue(rows.modules, params.sort)
	if (moduleField) {
		return [orderOf(moduleField, params.order)]
	}
	switch (params.sort) {
		case 'employee':
			return [orderOf(rows.sort_employee, params.order)]
		case 'tenant':
			return [orderOf(rows.sort_tenant, params.order)]
		case 'site':
			return [orderOf(rows.sort_site, params.order)]
		case 'location':
			return [orderOf(rows.location_name, params.order)]
		case 'floorplan':
			return [orderOf(rows.floorplan_name, params.order)]
		case 'serial':
			return [orderOf(rows.serial, params.order)]
		case 'warranty_end':
			return [orderOf(rows.warranty_end, params.order)]
		case 'description':
			return [orderOf(rows.description, params.order)]
		case 'status':
			return [orderOf(rows.status, params.order)]
		case 'device_id':
			return [orderOf(rows.device_id, params.order)]
		case 'role':
			return [orderOf(rows.sort_role, params.order)]
		case 'type':
			return [orderOf(rows.sort_type, params.order)]
		case 'mount':
			return [orderOf(rows.sort_mount, params.order), orderOf(rows.position_u, params.order)]
		default:
			return [orderOf(rows.name, params.order)]
	}
}

export async function getDevice(id: number): Promise<Result<DeviceRow, Error>> {
	const [row] = await getDb()
		.select(deviceColumns)
		.from(devices)
		.where(eq(devices.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Device not found'))
}

/** Rows of the existing devices among `ids`, by id. */
export async function listDeviceRows(ids: readonly number[]): Promise<DeviceRow[]> {
	return ids.length === 0
		? []
		: await getDb()
				.select(deviceColumns)
				.from(devices)
				.where(inArray(devices.id, [...ids]))
				.orderBy(asc(devices.id))
}

/** Id and tenant of the device holding `deviceId` (six digits). */
export async function getDeviceByDeviceId(
	deviceId: string,
): Promise<Result<{ id: number; tenant_id: number | null }, Error>> {
	const [row] = await getDb()
		.select({ id: devices.id, tenant_id: devices.tenant_id })
		.from(devices)
		.where(eq(devices.device_id, deviceId))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Device not found'))
}

/**
 * A device with the display fields of its related rows, so the detail page
 * renders without a lookup per foreign key. Like list rows, the names of a
 * site, location, rack or shelf outside the requester's tenant scope are
 * null (their own endpoints answer 403). Tenant and employee names are not
 * scoped: the device route only answers for a device in scope, whose tenant
 * is then in scope and whose employee belongs to that tenant (composite FK).
 */
export type DeviceDetail = DeviceRow &
	DeviceListNames & {
		device_role_can_host_vms: number
		device_type_model: string
		device_type_eol_date: string | null
		cluster_name: string | null
		site_name: string | null
		location_name: string | null
		rack_name: string | null
		/** Null when the shelf is unnamed or out of scope (then `shelf_position_u` is null too). */
		shelf_name: string | null
		shelf_position_u: number | null
		/** Desk of the device (see `deskIdOf`), null without one or out of scope. */
		desk: DeskRef | null
		/** Employees at that desk, by name. */
		desk_employees: DeskEmployeeRef[]
	}

/**
 * The device row plus its related display fields in one statement (read
 * path only; writes and changelog snapshots keep using `getDevice`).
 */
export async function getDeviceDetail(
	id: number,
	scope: readonly number[] | undefined,
): Promise<Result<DeviceDetail, Error>> {
	const shelfRacks = alias(racks, 'shelf_rack')
	const desk = alias(locations, 'desk')
	const shelfVisible = scopeCondition(shelfRacks.tenant_id, scope)
	const [row] = await getDb()
		.select({
			...deviceColumns,
			device_role_name: device_roles.name,
			device_role_key: device_roles.key,
			device_role_icon: device_roles.icon,
			device_role_can_host_vms: wireFlag(device_roles.can_host_vms),
			device_type_model: device_types.model,
			device_type_eol_date: device_types.eol_date,
			// Not scoped: a node shares its cluster's tenant (composite FK).
			cluster_name: sql<string | null>`${clusters.name}`.as('cluster_name'),
			site_name: scopedName(sites.name, scopeCondition(sites.tenant_id, scope), 'site_name'),
			location_name: scopedName(
				locations.name,
				scopeCondition(locations.tenant_id, scope),
				'location_name',
			),
			rack_name: scopedName(racks.name, scopeCondition(racks.tenant_id, scope), 'rack_name'),
			shelf_name: scopedName(shelves.name, shelfVisible, 'shelf_name'),
			shelf_position_u: (shelfVisible === undefined
				? sql<number | null>`${shelves.position_u}`
				: sql<number | null>`CASE WHEN ${shelfVisible} THEN ${shelves.position_u} END`
			).as('shelf_position_u'),
			tenant_name: sql<string | null>`${tenants.name}`.as('tenant_name'),
			employees: employeeRefsOf(sql`${devices}."id"`).as('employees'),
			desk: sql<DeskRef | null>`case when ${desk.id} is not null then jsonb_build_object('id', ${desk.id}, 'name', ${desk.name}) end`.as(
				'desk',
			),
			desk_employees: deskEmployeesOf(sql`${desk.id}`).as('desk_employees'),
		})
		.from(devices)
		.innerJoin(device_roles, eq(device_roles.id, devices.device_role_id))
		.innerJoin(device_types, eq(device_types.id, devices.device_type_id))
		.leftJoin(sites, eq(sites.id, devices.site_id))
		.leftJoin(locations, eq(locations.id, devices.location_id))
		.leftJoin(racks, eq(racks.id, devices.rack_id))
		.leftJoin(shelves, eq(shelves.id, devices.shelf_id))
		.leftJoin(desk, eq(desk.id, deskIdOf(sql`${devices}."location_id"`, scope)))
		.leftJoin(clusters, eq(clusters.id, devices.cluster_id))
		.leftJoin(shelfRacks, eq(shelfRacks.id, shelves.rack_id))
		.leftJoin(tenants, eq(tenants.id, devices.tenant_id))
		.where(eq(devices.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Device not found'))
}

/** Columns of a new port taken from its device-type expansion. */
type NewPort = Pick<
	InterfaceRow,
	'name' | 'side' | 'kind' | 'positions' | 'rear_port_id' | 'rear_port_position'
> &
	Partial<Pick<InterfaceRow, 'template_name'>>

function portValues(iface: ExpandedInterface, rearPortId: number | null): NewPort {
	return {
		name: iface.name,
		kind: iface.kind,
		side: iface.side,
		positions: iface.positions,
		rear_port_id: rearPortId,
		rear_port_position: iface.rear_port_position,
	}
}

/**
 * Inserts ports of one device with one statement on `db`; returns their ids
 * in the order of `ports`.
 */
export async function insertPorts(
	db: DbHandle,
	deviceId: number,
	ports: NewPort[],
): Promise<number[]> {
	if (ports.length === 0) {
		return []
	}
	const rows = await db
		.insert(interfaces)
		.values(ports.map((port) => ({ device_id: deviceId, connected: false, ...port })))
		.returning({ id: interfaces.id, side: interfaces.side, name: interfaces.name })
	// Side and name are unique per device (`interfaces_device_name_idx`), so
	// they tell which returned id belongs to which port.
	const ids = new Map(rows.map((row) => [`${row.side}:${row.name}`, row.id]))
	return ports.map((port) => {
		const id = ids.get(`${port.side}:${port.name}`)
		return insertedId(id === undefined ? [] : [{ id }])
	})
}

/** Assigns `employeeIds` (members of `tenantId`, checked before) to a device. */
async function insertAssignments(
	db: DbHandle,
	deviceId: number,
	employeeIds: readonly number[],
	tenantId: number | null,
): Promise<void> {
	if (employeeIds.length === 0 || tenantId === null) {
		return
	}
	await db.insert(device_employees).values(
		employeeIds.map((employee_id) => ({
			device_id: deviceId,
			employee_id,
			tenant_id: tenantId,
		})),
	)
}

export async function createDevice(rawInput: DeviceCreate): Promise<Result<DeviceRow, Error>> {
	const normalized = await normalizeShelf(rawInput)
	if (Result.isError(normalized)) {
		return normalized
	}
	const input = normalized.value
	const template = await getDeviceType(input.device_type_id)
	if (Result.isError(template)) {
		return template
	}
	const mount: MountInput = {
		rack_id: input.rack_id ?? null,
		position_u: input.position_u ?? null,
		face: input.face ?? null,
		is_full_depth: template.value.is_full_depth,
	}
	const placement = await resolvePlacement({
		rack_id: mount.rack_id,
		location_id: input.location_id ?? null,
		site_id: input.site_id ?? null,
	})
	if (Result.isError(placement)) {
		return placement
	}
	const { site_id: deviceSiteId, location_id: deviceLocationId } = placement.value
	for (const guard of [
		await checkTenantExists(input.tenant_id),
		await checkEmployeeAssignments(input.employee_ids, input.tenant_id),
		await checkDeviceRoleExists(input.device_role_id),
		await checkPlacement(input.name, mount, template.value),
	]) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	// Stub rows are loaded before the transaction so a duplicate expansion
	// (e.g. from a concurrent stub edit) fails before anything is inserted.
	const expanded = expandStubs(await stubsOf(input.device_type_id))
	if (Result.isError(expanded)) {
		return Result.err(new ConflictError(expanded.error.message))
	}
	const values: Omit<DeviceColumns, 'id'> = {
		device_type_id: input.device_type_id,
		device_role_id: input.device_role_id,
		site_id: deviceSiteId,
		location_id: deviceLocationId,
		rack_id: mount.rack_id,
		face: mount.face,
		position_u: mount.position_u,
		shelf_id: input.shelf_id ?? null,
		status: input.status ?? 'active',
		name: input.name,
		serial: input.serial ?? null,
		warranty_end: input.warranty_end ?? null,
		device_id: input.device_id ?? null,
		tenant_id: input.tenant_id ?? null,
		cluster_id: null,
		description: input.description ?? null,
	}
	// Expansion lists rear ports before the front ports that map onto them:
	// ports without a rear port go in first, then the front ports with the
	// ids of their rear ports. Ids keep the order of the expansion.
	const plain = expanded.value.flatMap((iface, i) =>
		iface.rear_index === null ? [{ iface, i }] : [],
	)
	const fronts = expanded.value.filter((iface) => iface.rear_index !== null)
	const id = await tryWrite(
		() =>
			withTransaction(async () => {
				const db = getDb()
				const deviceId = insertedId(
					await db.insert(devices).values(values).returning({ id: devices.id }),
				)
				await insertAssignments(db, deviceId, input.employee_ids, values.tenant_id)
				await claimDeviceId(values.device_id)
				const plainIds = await insertPorts(
					db,
					deviceId,
					plain.map(({ iface }) => portValues(iface, null)),
				)
				const ids = new Map(plain.map(({ i }, n) => [i, plainIds[n] ?? null]))
				await insertPorts(
					db,
					deviceId,
					fronts.map((iface) =>
						portValues(
							iface,
							iface.rear_index === null ? null : (ids.get(iface.rear_index) ?? null),
						),
					),
				)
				return deviceId
			}),
		duplicateDeviceError,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('device', await getDevice(id.value))
}

export async function updateDevice(
	id: number,
	rawInput: DeviceUpdate,
): Promise<Result<DeviceRow, Error>> {
	const current = await getDevice(id)
	if (Result.isError(current)) {
		return current
	}
	const node = current.value
	const normalized = await normalizeShelf(rawInput, node)
	if (Result.isError(normalized)) {
		return normalized
	}
	const input = normalized.value
	const template = await getDeviceType(node.device_type_id)
	if (Result.isError(template)) {
		return template
	}
	const effectiveRackId = input.rack_id !== undefined ? input.rack_id : node.rack_id
	const mountChanged = input.rack_id !== undefined || input.position_u !== undefined
	// Another site without a location of its own drops the old location.
	const placement = await resolvePlacement({
		rack_id: effectiveRackId,
		location_id:
			input.location_id !== undefined
				? input.location_id
				: input.site_id !== undefined && input.site_id !== node.site_id
					? null
					: node.location_id,
		site_id: input.site_id !== undefined ? input.site_id : node.site_id,
	})
	if (Result.isError(placement)) {
		return placement
	}
	const deviceSiteId = placement.value.site_id
	const deviceLocationId = placement.value.location_id
	for (const guard of [
		await checkTenantExists(input.tenant_id),
		await checkEmployeeAssignments(
			input.employee_ids ?? node.employee_ids,
			input.tenant_id !== undefined ? input.tenant_id : node.tenant_id,
		),
		await checkDeviceRoleExists(input.device_role_id),
	]) {
		if (Result.isError(guard)) {
			return guard
		}
	}
	if (mountChanged || input.face !== undefined || input.name !== undefined) {
		const mount: MountInput = {
			rack_id: effectiveRackId,
			position_u: input.position_u !== undefined ? input.position_u : node.position_u,
			face: input.face !== undefined ? input.face : faceOf(node.face),
			is_full_depth: template.value.is_full_depth,
		}
		const mountCheck = await checkPlacement(input.name ?? node.name, mount, template.value, id)
		if (Result.isError(mountCheck)) {
			return mountCheck
		}
	}
	const patch: Partial<DeviceColumns> = pickDefined(input, [
		'device_role_id',
		'name',
		'status',
		'rack_id',
		'face',
		'position_u',
		'shelf_id',
		'serial',
		'warranty_end',
		'device_id',
		'tenant_id',
		'description',
	])
	if (deviceSiteId !== node.site_id) {
		patch.site_id = deviceSiteId
	}
	if (deviceLocationId !== node.location_id) {
		patch.location_id = deviceLocationId
	}
	// A cluster belongs to one tenant: a node that leaves it leaves the cluster.
	if (
		node.cluster_id !== null &&
		patch.tenant_id !== undefined &&
		patch.tenant_id !== node.tenant_id
	) {
		patch.cluster_id = null
	}
	const employeeIds = input.employee_ids
	if (!isPatchEmpty(patch) || employeeIds !== undefined) {
		// Another site or location can take the device out of its floor plan's
		// scope; another tenant moves the VMs it hosts along. A new assignment
		// is dropped before the tenant changes: the change cascades to the
		// kept assignments, which must stay members of the tenant.
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					const db = getDb()
					if (employeeIds !== undefined) {
						await db.delete(device_employees).where(eq(device_employees.device_id, id))
					}
					if (!isPatchEmpty(patch)) {
						await db.update(devices).set(patch).where(eq(devices.id, id))
						await claimDeviceId(patch.device_id)
					}
					if (employeeIds !== undefined) {
						const tenantId =
							patch.tenant_id !== undefined ? patch.tenant_id : node.tenant_id
						await insertAssignments(db, id, employeeIds, tenantId)
					}
					if (patch.tenant_id !== undefined && patch.tenant_id !== node.tenant_id) {
						await retenantHostedVms(id, patch.tenant_id)
					}
					if (
						(patch.tenant_id !== undefined && patch.tenant_id !== node.tenant_id) ||
						(patch.site_id !== undefined && patch.site_id !== node.site_id)
					) {
						// Wireless networks belong to a tenant and maybe a site.
						await pruneWirelessMemberships()
					}
					if (
						(patch.site_id !== undefined && patch.site_id !== node.site_id) ||
						(patch.location_id !== undefined && patch.location_id !== node.location_id)
					) {
						await prunePlacements()
					}
				}),
			duplicateDeviceError,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('device', node, await getDevice(id))
}

/**
 * Explicit remount: `undefined` keeps the current mount value, `null` clears
 * it. The effective mount re-validates U exactly like creation.
 */
export async function moveDevice(id: number, input: DeviceMove): Promise<Result<DeviceRow, Error>> {
	const current = await getDevice(id)
	if (Result.isError(current)) {
		return current
	}
	const node = current.value
	const template = await getDeviceType(node.device_type_id)
	if (Result.isError(template)) {
		return template
	}
	const mount: MountInput = {
		rack_id: input.rack_id !== undefined ? input.rack_id : node.rack_id,
		position_u: input.position_u !== undefined ? input.position_u : node.position_u,
		face: faceOf(node.face),
		is_full_depth: template.value.is_full_depth,
	}
	const mountCheck = await checkPlacement(node.name, mount, template.value, id)
	if (Result.isError(mountCheck)) {
		return mountCheck
	}
	const patch: Partial<DeviceColumns> = {
		rack_id: mount.rack_id,
		position_u: mount.position_u,
	}
	// A remount (other rack or a U) takes the device off its shelf.
	if (mount.rack_id !== node.rack_id || mount.position_u !== null) {
		patch.shelf_id = null
	}
	if (mount.rack_id !== null) {
		const scope = await resolvePlacement({
			rack_id: mount.rack_id,
			location_id: null,
			site_id: null,
		})
		if (Result.isError(scope)) {
			return scope
		}
		patch.site_id = scope.value.site_id
		patch.location_id = scope.value.location_id
	}
	const written = await tryWrite(() =>
		withTransaction(async () => {
			await getDb().update(devices).set(patch).where(eq(devices.id, id))
			if (
				(patch.site_id !== undefined && patch.site_id !== node.site_id) ||
				(patch.location_id !== undefined && patch.location_id !== node.location_id)
			) {
				await prunePlacements()
			}
			if (patch.site_id !== undefined && patch.site_id !== node.site_id) {
				await pruneWirelessMemberships()
			}
		}),
	)
	if (Result.isError(written)) {
		return written
	}
	return await logUpdate('device', node, await getDevice(id))
}

/**
 * Two U-mounted devices of one rack trade places in one write. Each takes
 * the other's face; the pair keeps the U range it covers: the upper device
 * moves to the bottom U of the lower one and the lower device so its top
 * meets the old top of the upper one, which keeps any gap between them.
 */
export async function swapDevices(
	id: number,
	otherId: number,
): Promise<Result<[DeviceRow, DeviceRow], Error>> {
	if (id === otherId) {
		return Result.err(new ConflictError('A device cannot swap places with itself'))
	}
	const pair: {
		node: DeviceRow
		position_u: number
		height_u: number
		face: Face
		is_full_depth: boolean
	}[] = []
	for (const deviceId of [id, otherId]) {
		const current = await getDevice(deviceId)
		if (Result.isError(current)) {
			return current
		}
		const template = await getDeviceType(current.value.device_type_id)
		if (Result.isError(template)) {
			return template
		}
		if (current.value.rack_id === null || current.value.position_u === null) {
			return Result.err(
				new ConflictError(`Device "${current.value.name}" is not mounted in a rack`),
			)
		}
		pair.push({
			node: current.value,
			position_u: current.value.position_u,
			height_u: template.value.u_height,
			face: faceOf(current.value.face),
			is_full_depth: template.value.is_full_depth,
		})
	}
	const [a, b] = pair as [(typeof pair)[number], (typeof pair)[number]]
	const rackId = a.node.rack_id as number
	if (b.node.rack_id !== rackId) {
		return Result.err(new ConflictError('Only devices in the same rack can swap places'))
	}
	const [aTarget, bTarget] = swapTargets(a, b)
	// Upper device first: its bounds/overlap error is reported first.
	const targets = a.position_u <= b.position_u ? [bTarget, aTarget] : [aTarget, bTarget]
	const rack = await findOne(racks, eq(racks.id, rackId))
	if (!rack) {
		return Result.err(new NotFoundError('Rack not found'))
	}
	const height = await rackHeightOf(rack)
	const others = (await rackSpansOf(rackId)).filter(
		(span) => span.id !== id && span.id !== otherId,
	)
	const spans = targets.map((target) => ({
		id: target.node.id,
		name: target.node.name,
		position_u: target.position_u,
		height_u: target.height_u,
		face: target.face,
		is_full_depth: target.is_full_depth,
	}))
	for (const span of spans) {
		const label = `Device "${span.name}"`
		const bounds = checkBounds(span, height, label)
		if (Result.isError(bounds)) {
			return bounds
		}
		const overlap = checkOverlap(
			span,
			[...others, ...spans.filter((s) => s.id !== span.id)],
			label,
		)
		if (Result.isError(overlap)) {
			return overlap
		}
	}
	const written = await tryWrite(() =>
		withTransaction(async () => {
			for (const target of targets) {
				await getDb()
					.update(devices)
					.set({ position_u: target.position_u, face: target.face })
					.where(eq(devices.id, target.node.id))
			}
		}),
	)
	if (Result.isError(written)) {
		return written
	}
	const after: DeviceRow[] = []
	for (const node of [a.node, b.node]) {
		const row = await getDevice(node.id)
		if (Result.isError(row)) {
			return row
		}
		after.push(row.value)
	}
	await logUpdates('device', [
		[a.node, after[0] as DeviceRow],
		[b.node, after[1] as DeviceRow],
	])
	return Result.ok([after[0] as DeviceRow, after[1] as DeviceRow])
}

const deviceModuleOwner: ModuleOwner<DeviceRow> = {
	target: 'device',
	objectType: 'device',
	load: getDevice,
}

/** Attaches a module to the device or replaces its data (see `setObjectModule`). */
export function setDeviceModule(
	id: number,
	key: ModuleKey,
	data: unknown,
): Promise<Result<DeviceRow, Error>> {
	return setObjectModule(deviceModuleOwner, id, key, data)
}

/** Detaches a module from the device. */
export function removeDeviceModule(id: number, key: ModuleKey): Promise<Result<DeviceRow, Error>> {
	return removeObjectModule(deviceModuleOwner, id, key)
}

/** Deletes a device with its ports and jacks; its floor-plan marker goes with it. */
export async function deleteDevice(id: number): Promise<Result<DeviceRow, Error>> {
	const current = await getDevice(id)
	if (Result.isError(current)) {
		return current
	}
	// Cabled ports stay consistent: remove cables first so no peer is left
	// pointing at a deleted interface (FK + connected flag both matter).
	if (await deviceHasCables(id)) {
		return Result.err(
			new ConflictError('Device still has connected cables; disconnect them first'),
		)
	}
	if (await deviceHasVirtualMachines(id)) {
		return Result.err(
			new ConflictError('Device still hosts virtual machines; move or delete them first'),
		)
	}
	const deleted = await tryWrite(() =>
		withTransaction(async () => {
			const db = getDb()
			await db.delete(interfaces).where(eq(interfaces.device_id, id))
			await db.delete(panel_jacks).where(eq(panel_jacks.device_id, id))
			await deleteExternalLinks('device', id)
			await db.delete(devices).where(eq(devices.id, id))
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('device', current.value)
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

const INTERFACE_NAME_IN_USE = 'This device already has an interface with this name on this side'

const templateKey = (side: string | null, name: string): string => `${side ?? ''}:${name}`

/** PoE types of a device type's template ports, keyed by side and name. */
async function poeTypesOf(deviceTypeId: number): Promise<Map<string, PoeType | null>> {
	const byKey = new Map<string, PoeType | null>()
	for (const stub of await stubsOf(deviceTypeId)) {
		const names = expandStub(stub.prefix, stub.count, stub.digits, stub.start)
		for (const name of Result.isOk(names) ? names.value : []) {
			byKey.set(templateKey(stub.side, name), stub.side === null ? stub.poe_type : null)
		}
	}
	return byKey
}

export async function listInterfaces(deviceId: number): Promise<Result<DevicePortJson[], Error>> {
	const [device] = await getDb()
		.select({ device_type_id: devices.device_type_id })
		.from(devices)
		.where(eq(devices.id, deviceId))
	if (!device) {
		return Result.err(new NotFoundError('Device not found'))
	}
	const [poeTypes, rows] = await Promise.all([
		poeTypesOf(device.device_type_id),
		getDb()
			.select()
			.from(interfaces)
			.where(eq(interfaces.device_id, deviceId))
			// Creation order, not name order: stub expansion inserts eth1..eth24
			// sequentially, so the list reads back in natural port order
			// (lexicographic name order would put eth10 before eth2).
			.orderBy(asc(interfaces.id)),
	])
	const wireless = await wirelessLinksOf(
		deviceId,
		rows.filter((row) => WIFI_KINDS.has(row.kind)).map((row) => row.id),
	)
	return Result.ok(
		rows.map((row) => ({
			...row,
			// Ports match their template on `template_name ?? name`.
			poe_type: poeTypes.get(templateKey(row.side, row.template_name ?? row.name)) ?? null,
			wireless: wireless.get(row.id) ?? [],
		})),
	)
}

export interface InterfaceListParams extends ListParams {
	device?: number
	connected?: boolean
	/**
	 * Tenant scope for scoped editors/viewers: restricts the list to
	 * interfaces whose device sits in the scope tenant (strict — shared
	 * `NULL` rows are excluded). `undefined` means unconstrained.
	 */
	scopeTenantIds?: readonly number[]
}

/** One interface row for the global list view, with its device's name. */
export interface InterfaceListItem extends InterfaceJson {
	device_name: string
}

/**
 * Global interface list across devices. Ordered by device name, then port
 * creation order (stub expansion inserts eth1..ethN sequentially, so each
 * device's ports read back in natural order — lexicographic name order
 * would put eth10 before eth2).
 */
export async function listAllInterfaces(
	params: InterfaceListParams,
): Promise<Page<InterfaceListItem>> {
	const db = getDb()
	const where = and(
		or(
			searchCondition(params.search, [
				interfaces.name,
				interfaces.kind,
				devices.name,
				interfaces.mac,
				sql`array_to_string(${interfaces.ip_addresses}, ' ')`,
			]),
			macSearchCondition(params.search, interfaces.mac),
		),
		params.device !== undefined ? eq(interfaces.device_id, params.device) : undefined,
		params.connected !== undefined ? eq(interfaces.connected, params.connected) : undefined,
		scopeCondition(devices.tenant_id, params.scopeTenantIds),
	)
	const [rows, [totalRow]] = await Promise.all([
		db
			.select({ iface: interfaces, device_name: devices.name })
			.from(interfaces)
			.innerJoin(devices, eq(interfaces.device_id, devices.id))
			.where(where)
			.orderBy(asc(devices.name), asc(interfaces.id))
			.limit(params.limit)
			.offset(offsetOf(params)),
		db
			.select({ n: count() })
			.from(interfaces)
			.innerJoin(devices, eq(interfaces.device_id, devices.id))
			.where(where),
	])
	return pageOf(
		rows.map((r) => ({ ...r.iface, device_name: r.device_name })),
		totalRow?.n ?? 0,
		params,
	)
}

export async function getInterface(
	deviceId: number,
	ifaceId: number,
): Promise<Result<InterfaceJson, Error>> {
	const row = await findOne(
		interfaces,
		and(eq(interfaces.id, ifaceId), eq(interfaces.device_id, deviceId)),
	)
	if (!row) {
		return Result.err(new NotFoundError('Interface not found on this device'))
	}
	return Result.ok(row)
}

/** Port names are unique per device and side (normal, front, rear). */
function interfaceNameTaken(
	deviceId: number,
	side: PortSide | null,
	name: string,
): Promise<boolean> {
	return isTaken(
		interfaces,
		and(
			eq(interfaces.device_id, deviceId),
			side === null ? isNull(interfaces.side) : eq(interfaces.side, side),
			eq(interfaces.name, name),
		),
	)
}

/**
 * Guards the pass-through mapping of a front port: the rear port is a rear
 * port of the same device, the position lies within its positions, and no
 * other front port takes that slot. `excludeId` skips the port being updated.
 */
async function checkRearMapping(
	deviceId: number,
	rearPortId: number,
	position: number,
	excludeId?: number,
): Promise<Result<undefined, Error>> {
	const rear = await findOne(
		interfaces,
		and(eq(interfaces.id, rearPortId), eq(interfaces.device_id, deviceId)),
	)
	if (rear?.side !== 'rear') {
		return Result.err(new NotFoundError('Rear port not found on this device'))
	}
	if (position > rear.positions) {
		return Result.err(
			new ConflictError(`Rear port ${rear.name} has only ${rear.positions} positions`),
		)
	}
	const taken = await findOne(
		interfaces,
		and(eq(interfaces.rear_port_id, rearPortId), eq(interfaces.rear_port_position, position)),
	)
	if (taken && taken.id !== excludeId) {
		return Result.err(
			new ConflictError(
				`Position ${position} of rear port ${rear.name} is taken by front port ${taken.name}`,
			),
		)
	}
	return Result.ok(undefined)
}

const REAR_SLOT_OR_NAME_TAKEN = 'Port name or rear port position is already taken'
const NOT_AN_OUTLET = 'Only outlets (single-position rear ports) have a location'

/**
 * Pass-through fields of a port patch: positions only on rear ports (and
 * never below a mapped front port's position), the rear mapping only on
 * front ports, `patched` only on panel ports and never unset while cabled.
 */
async function checkPassThroughPatch(
	iface: InterfaceJson,
	input: InterfaceUpdate,
): Promise<Result<undefined, Error>> {
	if (input.positions !== undefined && input.positions !== iface.positions) {
		if (iface.side !== 'rear') {
			return Result.err(new ConflictError('Positions are only allowed on rear ports'))
		}
		if (input.positions > 1 && iface.jack_id !== null) {
			return Result.err(
				new ConflictError(`Port ${iface.name} is in a jack; ungroup the jack first`),
			)
		}
		const locationId = input.location_id !== undefined ? input.location_id : iface.location_id
		if (input.positions > 1 && locationId !== null) {
			return Result.err(new ConflictError(NOT_AN_OUTLET))
		}
		const beyond = await findOne(
			interfaces,
			and(
				eq(interfaces.rear_port_id, iface.id),
				sql`${interfaces.rear_port_position} > ${input.positions}`,
			),
		)
		if (beyond) {
			return Result.err(
				new ConflictError(
					`Front port ${beyond.name} uses position ${beyond.rear_port_position ?? ''}`,
				),
			)
		}
	}
	if (input.patched !== undefined && iface.side === null) {
		return Result.err(new ConflictError('Only patch-panel ports can be unpatched'))
	}
	if (input.patched === false && iface.patched && iface.connected) {
		return Result.err(
			new ConflictError(`Interface ${iface.name} is connected; disconnect it first`),
		)
	}
	if (input.rear_port_id !== undefined || input.rear_port_position !== undefined) {
		if (iface.side !== 'front') {
			return Result.err(
				new ConflictError('A rear port mapping is only allowed on front ports'),
			)
		}
		return checkRearMapping(
			iface.device_id,
			input.rear_port_id ?? iface.rear_port_id ?? 0,
			input.rear_port_position ?? iface.rear_port_position ?? 1,
			iface.id,
		)
	}
	return Result.ok(undefined)
}

export async function addInterface(
	deviceId: number,
	input: InterfaceCreate,
): Promise<Result<InterfaceJson, Error>> {
	const device = await getDevice(deviceId)
	if (Result.isError(device)) {
		return device
	}
	const side = input.side ?? null
	if (await interfaceNameTaken(deviceId, side, input.name)) {
		return Result.err(new DuplicateError(INTERFACE_NAME_IN_USE))
	}
	const rearPosition = input.rear_port_position ?? 1
	if (input.rear_port_id !== undefined) {
		const mapping = await checkRearMapping(deviceId, input.rear_port_id, rearPosition)
		if (Result.isError(mapping)) {
			return mapping
		}
	}
	const kind = input.kind ?? 'ethernet'
	const ip = resolveIpConfig(NO_IP_CONFIG, input, isNetworkPort(kind, side))
	if (Result.isError(ip)) {
		return ip
	}
	const row: Omit<InterfaceRow, 'id'> = {
		...NO_IP_CONFIG,
		...ip.value,
		device_id: deviceId,
		name: input.name,
		template_name: null,
		kind,
		connected: false,
		enabled: input.enabled ?? true,
		side,
		positions: input.positions ?? 1,
		rear_port_id: input.rear_port_id ?? null,
		rear_port_position: input.rear_port_id === undefined ? null : rearPosition,
		location_id: null,
		jack_id: null,
		patched: true,
		wan: false,
		wan_provider: null,
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb().insert(interfaces).values(row).returning({ id: interfaces.id }),
			),
		REAR_SLOT_OR_NAME_TAKEN,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('interface', await getInterface(deviceId, id.value))
}

/**
 * A renamed template port stays linked to the template port it stands for,
 * until it gets that name back. Ports the template does not know stay unlinked.
 */
async function templateLinkAfterRename(
	deviceId: number,
	iface: InterfaceJson,
	name: string,
): Promise<Result<string | null, Error>> {
	if (iface.template_name !== null) {
		return Result.ok(name === iface.template_name ? null : iface.template_name)
	}
	const device = await getDevice(deviceId)
	if (Result.isError(device)) {
		return device
	}
	const expected = expandStubs(await stubsOf(device.value.device_type_id))
	const known =
		Result.isOk(expected) &&
		expected.value.some((port) => port.side === iface.side && port.name === iface.name)
	return Result.ok(known ? iface.name : null)
}

/**
 * WAN columns a port patch writes (empty when it changes none): only network
 * ports are WAN ports, and only WAN ports name a provider; unsetting WAN
 * clears the provider.
 */
function resolveWan(
	iface: InterfaceJson,
	input: InterfaceUpdate,
): Result<Partial<Pick<InterfaceRow, 'wan' | 'wan_provider'>>, Error> {
	const wan = input.wan ?? iface.wan
	const stored = input.wan_provider !== undefined ? input.wan_provider : iface.wan_provider
	const provider = wan ? stored : null
	if (wan && !isNetworkPort(input.kind ?? iface.kind, iface.side)) {
		return Result.err(new ConflictError('Only network ports can be WAN ports'))
	}
	if (!wan && input.wan_provider) {
		return Result.err(new ConflictError('Only WAN ports name a provider'))
	}
	return Result.ok({
		...(wan !== iface.wan ? { wan } : {}),
		...(provider !== iface.wan_provider ? { wan_provider: provider } : {}),
	})
}

export async function updateInterface(
	deviceId: number,
	ifaceId: number,
	input: InterfaceUpdate,
): Promise<Result<InterfaceJson, Error>> {
	const current = await getInterface(deviceId, ifaceId)
	if (Result.isError(current)) {
		return current
	}
	const iface = current.value
	if (
		input.name !== undefined &&
		input.name !== iface.name &&
		(await interfaceNameTaken(deviceId, iface.side, input.name))
	) {
		return Result.err(new DuplicateError(INTERFACE_NAME_IN_USE))
	}
	const shape = await checkPassThroughPatch(iface, input)
	if (Result.isError(shape)) {
		return shape
	}
	const ip = resolveIpConfig(iface, input, isNetworkPort(input.kind ?? iface.kind, iface.side))
	if (Result.isError(ip)) {
		return ip
	}
	const wan = resolveWan(iface, input)
	if (Result.isError(wan)) {
		return wan
	}
	const kindChanged = input.kind !== undefined && input.kind !== iface.kind
	const wireless = input.wireless
	if (wireless !== undefined) {
		const device = await getDevice(deviceId)
		if (Result.isError(device)) {
			return device
		}
		const valid = await checkMemberships(
			{ kind: input.kind ?? iface.kind, side: iface.side },
			device.value,
			wireless,
		)
		if (Result.isError(valid)) {
			return valid
		}
	}
	const wirelessBefore = wireless === undefined ? null : await membershipsOf(ifaceId)
	const relocated = input.location_id !== undefined && input.location_id !== iface.location_id
	if (relocated) {
		const location = await checkOutletLocation(deviceId, iface, input.location_id ?? null)
		if (Result.isError(location)) {
			return location
		}
	}
	const patch: Partial<InterfaceRow> = pickDefined(input, [
		'name',
		'kind',
		'positions',
		'rear_port_id',
		'rear_port_position',
		'location_id',
		'enabled',
		'patched',
	])
	Object.assign(patch, ip.value, wan.value)
	if (input.name !== undefined && input.name !== iface.name) {
		const link = await templateLinkAfterRename(deviceId, iface, input.name)
		if (Result.isError(link)) {
			return link
		}
		patch.template_name = link.value
	}
	if (!isPatchEmpty(patch) || wireless !== undefined) {
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					if (!isPatchEmpty(patch)) {
						await getDb()
							.update(interfaces)
							.set(patch)
							.where(eq(interfaces.id, ifaceId))
					}
					if (relocated) {
						// The ports of a jack share its location.
						await relocateJackSiblings(iface, input.location_id ?? null)
					}
					if (wireless !== undefined) {
						await writeMemberships(ifaceId, wireless)
					} else if (kindChanged) {
						// A port that is no Wi-Fi port anymore leaves its networks.
						await pruneWirelessMemberships()
					}
				}),
			REAR_SLOT_OR_NAME_TAKEN,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	const after = await getInterface(deviceId, ifaceId)
	if (wirelessBefore === null || Result.isError(after)) {
		return await logUpdate('interface', current.value, after)
	}
	// Membership changes show in the port's change entry.
	await logUpdates('interface', [
		[
			{ ...current.value, wireless: wirelessBefore },
			{ ...after.value, wireless: await membershipsOf(ifaceId) },
		],
	])
	return after
}

/** The outlet lies on a floor plan, by itself or through its jack. */
async function isPlacedOutlet(iface: InterfaceJson): Promise<boolean> {
	const placement = await findOne(
		floorplan_drawing_placements,
		or(
			eq(floorplan_drawing_placements.interface_id, iface.id),
			iface.jack_id === null
				? undefined
				: eq(floorplan_drawing_placements.jack_id, iface.jack_id),
		),
	)
	return placement !== undefined
}

/**
 * A manually set outlet location: only on an outlet that is not placed (a
 * placed one takes it from its floor plan); the location must exist and,
 * when both carry a tenant, share the panel's tenant (a shared panel may
 * feed a tenant's room).
 */
async function checkOutletLocation(
	deviceId: number,
	iface: InterfaceJson,
	locationId: number | null,
): Promise<Result<undefined, Error>> {
	if (iface.side !== 'rear' || iface.positions !== 1) {
		return Result.err(new ConflictError(NOT_AN_OUTLET))
	}
	if (await isPlacedOutlet(iface)) {
		return Result.err(
			new ConflictError(
				`Outlet ${iface.name} is placed on a floor plan, which sets its location`,
			),
		)
	}
	if (locationId === null) {
		return Result.ok(undefined)
	}
	const device = await getDevice(deviceId)
	if (Result.isError(device)) {
		return device
	}
	const location = await findOne(locations, eq(locations.id, locationId))
	if (!location) {
		return Result.err(new NotFoundError('Location not found'))
	}
	if (
		location.tenant_id !== null &&
		device.value.tenant_id !== null &&
		location.tenant_id !== device.value.tenant_id
	) {
		return Result.err(
			new ConflictError("Location belongs to another tenant than the outlet's panel"),
		)
	}
	return Result.ok(undefined)
}

/**
 * Gives the other ports of the jack of `port` the location `locationId`
 * (one changelog entry per changed port). Runs on the caller's `getDb()`.
 */
async function relocateJackSiblings(port: InterfaceJson, locationId: number | null): Promise<void> {
	if (port.jack_id === null) {
		return
	}
	const siblings = await getDb()
		.select()
		.from(interfaces)
		.where(
			and(
				eq(interfaces.jack_id, port.jack_id),
				ne(interfaces.id, port.id),
				sql`${interfaces.location_id} is distinct from ${locationId}`,
			),
		)
	if (siblings.length === 0) {
		return
	}
	await getDb()
		.update(interfaces)
		.set({ location_id: locationId })
		.where(
			inArray(
				interfaces.id,
				siblings.map((sibling) => sibling.id),
			),
		)
	await logUpdates(
		'interface',
		siblings.map((sibling): [InterfaceJson, InterfaceJson] => [
			sibling,
			{ ...sibling, location_id: locationId },
		]),
	)
}

export interface OutletListParams extends ListParams, TenantFilterParams {
	sort: OutletListQuery['sort']
	order: 'asc' | 'desc'
	site?: number[]
	/** Locations whose outlets, and those of their descendants, are listed. */
	location?: number[]
	connected?: boolean
}

/** Ids of `ids` and all their descendant locations, as a subquery. */
function locationSubtree(ids: number[]): SQL {
	return sql`(
		with recursive subtree(id) as (
			select l.id from ${locations} l where l.id in (${sql.join(
				ids.map((id) => sql`${id}::integer`),
				sql`, `,
			)})
			union
			select l.id from ${locations} l join subtree on l.parent_id = subtree.id
		)
		select id from subtree
	)`
}

/**
 * One page of outlets (rear ports with a location), with their panel,
 * location, site and the port cabled to them. Tenant filters apply to the
 * panel's tenant; a peer outside `scopeTenantIds` stays anonymous.
 */
export async function listOutletPage(params: OutletListParams): Promise<Page<OutletJson>> {
	const peer = alias(interfaces, 'peer_iface')
	const peerDevice = alias(devices, 'peer_device')
	const ends = cableEnds()
	const where = and(
		isNotNull(interfaces.location_id),
		searchCondition(params.search, [interfaces.name, devices.name, locations.name, sites.name]),
		params.site ? inArray(locations.site_id, params.site) : undefined,
		params.location
			? sql`${interfaces.location_id} in ${locationSubtree(params.location)}`
			: undefined,
		params.connected === undefined ? undefined : eq(interfaces.connected, params.connected),
		...tenantConditions(devices.tenant_id, params),
	)
	const orderColumn = {
		panel: devices.name,
		port: interfaces.name,
		location: locations.name,
		site: sites.name,
		peer: peerDevice.name,
	}[params.sort]
	const db = getDb()
	const [rows, [total]] = await Promise.all([
		db
			.select({
				id: interfaces.id,
				name: interfaces.name,
				connected: interfaces.connected,
				device_id: devices.id,
				device_name: devices.name,
				location_id: locations.id,
				location_name: locations.name,
				site_id: sites.id,
				site_name: sites.name,
				peer_device_id: peerDevice.id,
				peer_device_name: peerDevice.name,
				peer_device_tenant_id: peerDevice.tenant_id,
				peer_interface_name: peer.name,
			})
			.from(interfaces)
			.innerJoin(devices, eq(devices.id, interfaces.device_id))
			.innerJoin(locations, eq(locations.id, interfaces.location_id))
			.innerJoin(sites, eq(sites.id, locations.site_id))
			.leftJoin(ends.table, eq(ends.interface_id, interfaces.id))
			.leftJoin(peer, eq(peer.id, ends.peer_interface_id))
			.leftJoin(peerDevice, eq(peerDevice.id, peer.device_id))
			.where(where)
			.orderBy(
				orderOf(orderColumn, params.order),
				asc(devices.name),
				asc(devices.id),
				asc(interfaces.id),
			)
			.limit(params.limit)
			.offset(offsetOf(params)),
		db
			.select({ value: count() })
			.from(interfaces)
			.innerJoin(devices, eq(devices.id, interfaces.device_id))
			.innerJoin(locations, eq(locations.id, interfaces.location_id))
			.innerJoin(sites, eq(sites.id, locations.site_id))
			.where(where),
	])
	const items = rows.map(
		({
			peer_device_id,
			peer_device_name,
			peer_device_tenant_id,
			peer_interface_name,
			...row
		}): OutletJson => ({
			...row,
			connected: row.connected,
			peer:
				peer_device_id === null || !inScope(peer_device_tenant_id, params.scopeTenantIds)
					? null
					: {
							device_id: peer_device_id,
							device_name: peer_device_name ?? '',
							interface_name: peer_interface_name ?? '',
						},
		}),
	)
	return pageOf(items, total?.value ?? 0, params)
}

/** Ports of the `deviceIds` with their addresses, per device in creation order. */
export async function listDevicePorts(
	deviceIds: readonly number[],
): Promise<Map<number, Pick<InterfaceRow, 'name' | 'ip_addresses'>[]>> {
	if (deviceIds.length === 0) {
		return new Map()
	}
	const rows = await getDb()
		.select({
			device_id: interfaces.device_id,
			name: interfaces.name,
			ip_addresses: interfaces.ip_addresses,
		})
		.from(interfaces)
		.where(inArray(interfaces.device_id, [...deviceIds]))
		.orderBy(asc(interfaces.id))
	return Map.groupBy(rows, (row) => row.device_id)
}
