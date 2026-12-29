/**
 * Objects on floor plans, shared by the plans' service (`floorplan_drawings.ts`)
 * and the services whose changes reach the plans: the outlet SQL helpers, an
 * owner's scope, the checks of placed outlets, the plans an object is on,
 * outlet locations set by the plans, pruning markers that left their plan's
 * scope, and the floor-plan part of delete guards.
 *
 * An outlet is a single-position rear port of a patch panel outside any
 * jack, or a jack of such ports; a placed jack stands for all of its ports.
 */
import { Result } from 'better-result'
import { and, asc, eq, inArray, isNotNull, or, type SQL, sql } from 'drizzle-orm'
import { alias, type PgColumn } from 'drizzle-orm/pg-core'
import type {
	DeleteContentsJson,
	DeleteQuery,
	FloorplanImpactJson,
	FloorplanLinkJson,
	FloorplanLinksQuery,
	FloorplanOutletJson,
	FloorplanOutletPortJson,
	FloorplanPortJson,
} from 'shared/src/schemas'
import {
	cables,
	devices,
	floorplan_drawing_placements,
	floorplan_drawings,
	interfaces,
	locations,
	panel_jacks,
	racks,
	sites,
} from '../schema'
import { buildChildrenMap } from '../services/hierarchy'
import { nowSeconds } from '../util/time'
import { cableEnds } from './cables'
import { logUpdates } from './changelog'
import { getDb } from './connection'
import type { InterfaceJson } from './devices'
import { DeleteImpactError, ValidationError } from './errors'
import { inScope, inTenants, scopeCondition } from './list'

/** Owner of a floor plan: exactly one of the two ids is set. */
export interface PlanOwner {
	site_id?: number
	location_id?: number
}

/** Panel device of a placed outlet (rear port); `devices` itself is the placed device. */
export const portDevice = alias(devices, 'port_device')

/**
 * The next `updated_at` of a plan: now, but always later than the stored one,
 * so two changes within a second stay apart (`base_updated_at` of a save).
 */
export function nextUpdatedAt(): SQL<number> {
	return sql<number>`greatest(${nowSeconds()}::bigint, ${floorplan_drawings.updated_at} + 1)`
}

/**
 * Marks the plans holding the markers matching `where` as changed, so a save
 * based on their former state is refused. For marker changes such a save would
 * silently undo; call before them, the row lock makes a running save finish
 * first. Runs on the caller's `getDb()` (its transaction).
 */
export async function touchDrawings(where: SQL): Promise<void> {
	await getDb()
		.update(floorplan_drawings)
		.set({ updated_at: nextUpdatedAt() })
		.where(
			inArray(
				floorplan_drawings.id,
				getDb()
					.select({ id: floorplan_drawing_placements.drawing_id })
					.from(floorplan_drawing_placements)
					.where(where),
			),
		)
}

/** First port of a jack: it stands for the jack's panel and tenant. */
export function firstJackPort(jackId: SQL | PgColumn): SQL<number | null> {
	return sql<
		number | null
	>`(select min(jp.id) from ${interfaces} jp where jp.jack_id = ${jackId})`
}

/**
 * The outlet of the `interfaces` row (the port, or any port of its jack) is
 * cabled to a rear port: a link between panels, not an outlet.
 */
export const panelLinkedSql: SQL<boolean> = sql<boolean>`exists (
	select 1 from ${cables} c
	join ${interfaces} op on op.id in (c.a_interface_id, c.b_interface_id)
	join ${interfaces} peer on peer.id = case when c.a_interface_id = op.id then c.b_interface_id else c.a_interface_id end
	where peer.side = 'rear' and (op.id = ${interfaces.id} or op.jack_id = ${interfaces.jack_id})
)`

/** A marker places the outlet of the `interfaces` row: the port itself, or its jack. */
export const outletPlacedSql: SQL = or(
	eq(floorplan_drawing_placements.interface_id, interfaces.id),
	and(
		isNotNull(interfaces.jack_id),
		eq(floorplan_drawing_placements.jack_id, interfaces.jack_id),
	),
) as SQL

/** An outlet: a single rear port, or a jack of several. */
export interface OutletKey {
	interface_id: number | null
	jack_id: number | null
}

/** Ports of each outlet in `keys`, in port order (`FloorplanPortJson.ports`). */
export async function outletPorts(
	keys: OutletKey[],
): Promise<(key: OutletKey) => FloorplanOutletPortJson[]> {
	const ids = keys.flatMap((key) => (key.jack_id === null ? (key.interface_id ?? []) : []))
	const jackIds = keys.flatMap((key) => key.jack_id ?? [])
	const rows =
		ids.length === 0 && jackIds.length === 0
			? []
			: await getDb()
					.select({
						id: interfaces.id,
						name: interfaces.name,
						kind: interfaces.kind,
						connected: interfaces.connected,
						jack_id: interfaces.jack_id,
					})
					.from(interfaces)
					.where(
						or(
							ids.length === 0 ? undefined : inArray(interfaces.id, ids),
							jackIds.length === 0 ? undefined : inArray(interfaces.jack_id, jackIds),
						),
					)
					.orderBy(asc(interfaces.id))
	const toPort = (row: (typeof rows)[number]): FloorplanOutletPortJson => ({
		id: row.id,
		name: row.name,
		kind: row.kind,
		connected: row.connected,
	})
	const byJack = Map.groupBy(rows, (row) => row.jack_id)
	const byId = Map.groupBy(rows, (row) => row.id)
	return (key: OutletKey): FloorplanOutletPortJson[] => {
		const matches =
			key.jack_id !== null ? byJack.get(key.jack_id) : byId.get(key.interface_id ?? 0)
		return matches?.map(toPort) ?? []
	}
}

/** Outlet details of a placement or candidate row, or `null` when it is no outlet. */
export function portOf(
	row: {
		port_device_id: number | null
		port_device_name: string | null
		port_name: string | null
	},
	ports: FloorplanOutletPortJson[],
): FloorplanPortJson | null {
	return row.port_device_id === null
		? null
		: {
				device_id: row.port_device_id,
				device_name: row.port_device_name ?? '',
				name: row.port_name ?? '',
				connected: ports.some((port) => port.connected),
				ports,
			}
}

/** Name of an outlet with `panel_jacks` joined to it: its jack's, else its port's. */
const outletPortNameSql: SQL<string> = sql<string>`coalesce(${panel_jacks.name}, ${interfaces.name})`

/** `PP-A 12`: an outlet's label on plans and in palettes. */
export const outletNameSql: SQL<string> = sql<string>`${portDevice.name} || ' ' || ${outletPortNameSql}`

/** Outlet columns selected alongside a placement or candidate (`portOf`). */
export const portColumns: {
	port_device_id: typeof portDevice.id
	port_device_name: typeof portDevice.name
	port_name: SQL<string>
} = {
	port_device_id: portDevice.id,
	port_device_name: portDevice.name,
	port_name: outletPortNameSql,
}

/**
 * Locations a plan owner contains: `null` for a site (all of it), else the
 * location itself and its descendants.
 */
export async function ownerLocations(owner: PlanOwner): Promise<number[] | null> {
	if (owner.location_id === undefined) {
		return null
	}
	const ids = [owner.location_id]
	const [root] = await getDb()
		.select({ site_id: locations.site_id })
		.from(locations)
		.where(eq(locations.id, owner.location_id))
	if (!root) {
		return ids
	}
	const children = buildChildrenMap(
		await getDb()
			.select({ id: locations.id, parent_id: locations.parent_id })
			.from(locations)
			.where(eq(locations.site_id, root.site_id)),
	)
	for (let i = 0; i < ids.length; i++) {
		ids.push(...(children.get(ids[i] as number) ?? []))
	}
	return ids
}

/** Rack or device columns lying in the owner's scope (see `ownerLocations`). */
export function containedIn(
	columns: { site_id: PgColumn; location_id: PgColumn },
	owner: PlanOwner,
	locationIds: number[] | null,
): SQL {
	return locationIds === null
		? eq(columns.site_id, owner.site_id ?? 0)
		: inArray(columns.location_id, locationIds)
}

/** SQL twin of `!visibleTo`: shared (`NULL`) tenants lie outside too. */
export function outsideScope(tenant: SQL, scopeTenantIds: readonly number[]): SQL {
	return sql`not coalesce(${inTenants(tenant, scopeTenantIds)}, false)`
}

export function visibleTo(
	tenant: number | null,
	scopeTenantIds: readonly number[] | undefined,
): boolean {
	return inScope(tenant, scopeTenantIds)
}

/** Site of a plan owner: the site itself, or the site of the owning location. */
export async function siteOfOwner(owner: PlanOwner): Promise<number | null> {
	if (owner.site_id !== undefined) {
		return owner.site_id
	}
	const [row] = await getDb()
		.select({ site_id: locations.site_id })
		.from(locations)
		.where(eq(locations.id, owner.location_id ?? 0))
	return row?.site_id ?? null
}

/**
 * Placed outlets exist, are visible, are single-position rear ports in no
 * jack, or jacks, and their panels lie in the owner's site. Missing and
 * invisible ports and jacks get the same message.
 */
export async function checkOutlets(
	owner: PlanOwner,
	interfaceIds: number[],
	jackIds: number[],
	scopeTenantIds: readonly number[] | undefined,
): Promise<Result<undefined, Error>> {
	if (interfaceIds.length === 0 && jackIds.length === 0) {
		return Result.ok(undefined)
	}
	const columns = {
		id: interfaces.id,
		jack_id: interfaces.jack_id,
		side: interfaces.side,
		positions: interfaces.positions,
		tenant_id: portDevice.tenant_id,
		site_id: portDevice.site_id,
	}
	const portRows =
		interfaceIds.length === 0
			? []
			: await getDb()
					.select({
						...columns,
						name: sql<string>`${portDevice.name} || ' ' || ${interfaces.name}`,
					})
					.from(interfaces)
					.innerJoin(portDevice, eq(portDevice.id, interfaces.device_id))
					.where(inArray(interfaces.id, interfaceIds))
	// A jack's first port stands for it (`firstJackPort`).
	const jackRows =
		jackIds.length === 0
			? []
			: await getDb()
					.select({ ...columns, name: outletNameSql })
					.from(panel_jacks)
					.innerJoin(interfaces, sql`${interfaces.id} = ${firstJackPort(panel_jacks.id)}`)
					.innerJoin(portDevice, eq(portDevice.id, interfaces.device_id))
					.where(inArray(panel_jacks.id, jackIds))
	const siteId = await siteOfOwner(owner)
	const outlets = [
		...interfaceIds.map((portId) => ({
			row: portRows.find((port) => port.id === portId),
			missing: `Port #${portId} not found`,
			isJack: false,
		})),
		...jackIds.map((jackId) => ({
			row: jackRows.find((jack) => jack.jack_id === jackId),
			missing: `Jack #${jackId} not found`,
			isJack: true,
		})),
	]
	for (const { row, missing, isJack } of outlets) {
		if (!row || !visibleTo(row.tenant_id, scopeTenantIds)) {
			return Result.err(new ValidationError(missing))
		}
		if (row.side !== 'rear' || row.positions !== 1) {
			return Result.err(
				new ValidationError(
					`Port "${row.name}" is not an outlet (a single-position rear port)`,
				),
			)
		}
		if (!isJack && row.jack_id !== null) {
			return Result.err(
				new ValidationError(`Port "${row.name}" is in a jack; place the jack instead`),
			)
		}
		if (row.site_id === null || row.site_id !== siteId) {
			return Result.err(
				new ValidationError(`Outlet "${row.name}" is outside this floor plan's site`),
			)
		}
	}
	return Result.ok(undefined)
}

type Point = [number, number]

/** Even-odd test: `point` lies inside the polygon `points`. */
function containsPoint(points: readonly Point[], [x, y]: Point): boolean {
	let inside = false
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		const [xi, yi] = points[i] as Point
		const [xj, yj] = points[j] as Point
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
			inside = !inside
		}
	}
	return inside
}

/** Area of a polygon (shoelace). */
function polygonArea(points: readonly Point[]): number {
	let twice = 0
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		const [xi, yi] = points[i] as Point
		const [xj, yj] = points[j] as Point
		twice += xj * yi - xi * yj
	}
	return Math.abs(twice) / 2
}

/** Plans whose rooms, desks, desk groups or cable trays link to `locationId` (a value or a column). */
export function linksLocationSql(locationId: number | SQL | PgColumn): SQL<boolean> {
	return sql<boolean>`(
		exists (select 1 from jsonb_array_elements(${floorplan_drawings.rooms}) r where (r->>'location_id')::int = ${locationId})
		or exists (select 1 from jsonb_array_elements(${floorplan_drawings.desks}) d where (d->>'location_id')::int = ${locationId})
		or exists (select 1 from jsonb_array_elements(${floorplan_drawings.trays}) t where (t->>'location_id')::int = ${locationId})
		or exists (
			select 1 from jsonb_array_elements(${floorplan_drawings.desk_groups}) g,
			jsonb_array_elements(g->'location_ids') l
			where l <> 'null'::jsonb and l::int = ${locationId}
		)
	)`
}

/** Ids of the plans whose rooms, desks or desk groups link to one of `locationIds`. */
export async function plansLinking(locationIds: number[]): Promise<number[]> {
	if (locationIds.length === 0) {
		return []
	}
	const rows = await getDb()
		.select({ id: floorplan_drawings.id })
		.from(floorplan_drawings)
		.where(or(...locationIds.map((locationId) => linksLocationSql(locationId))))
	return rows.map((row) => row.id)
}

/**
 * Sets the location of the outlets placed on the plans `drawingIds` (every
 * port of a placed jack) from where their marker lies: the smallest room
 * linking to an existing location that contains it, else the plan's own
 * location (none on a site's plan). One changelog entry per changed port.
 * Runs on the caller's `getDb()` (its transaction).
 */
export async function inferOutletLocations(drawingIds: number[]): Promise<void> {
	if (drawingIds.length === 0) {
		return
	}
	const placements = await getDb()
		.select({
			drawing_id: floorplan_drawing_placements.drawing_id,
			interface_id: floorplan_drawing_placements.interface_id,
			jack_id: floorplan_drawing_placements.jack_id,
			x: floorplan_drawing_placements.x,
			y: floorplan_drawing_placements.y,
		})
		.from(floorplan_drawing_placements)
		.where(
			and(
				inArray(floorplan_drawing_placements.drawing_id, drawingIds),
				or(
					isNotNull(floorplan_drawing_placements.interface_id),
					isNotNull(floorplan_drawing_placements.jack_id),
				),
			),
		)
	if (placements.length === 0) {
		return
	}
	const plans = await getDb()
		.select({
			id: floorplan_drawings.id,
			location_id: floorplan_drawings.location_id,
			rooms: floorplan_drawings.rooms,
		})
		.from(floorplan_drawings)
		.where(inArray(floorplan_drawings.id, drawingIds))
	const roomLocationIds = [
		...new Set(plans.flatMap((plan) => plan.rooms.flatMap((room) => room.location_id ?? []))),
	]
	const existing = new Set(
		roomLocationIds.length === 0
			? []
			: (
					await getDb()
						.select({ id: locations.id })
						.from(locations)
						.where(inArray(locations.id, roomLocationIds))
				).map((row) => row.id),
	)
	const rooms = plans
		.flatMap((plan) =>
			plan.rooms.flatMap((room) =>
				room.location_id !== undefined && existing.has(room.location_id)
					? [
							{
								drawing_id: plan.id,
								location_id: room.location_id,
								points: room.points,
								size: polygonArea(room.points),
							},
						]
					: [],
			),
		)
		.sort((a, b) => a.size - b.size)
	const planLocation = new Map(plans.map((plan) => [plan.id, plan.location_id]))
	const byPort = new Map<number, number | null>()
	const byJack = new Map<number, number | null>()
	for (const placement of placements) {
		const room = rooms.find(
			(candidate) =>
				candidate.drawing_id === placement.drawing_id &&
				containsPoint(candidate.points, [placement.x, placement.y]),
		)
		const locationId = room?.location_id ?? planLocation.get(placement.drawing_id) ?? null
		if (placement.interface_id !== null) {
			byPort.set(placement.interface_id, locationId)
		} else if (placement.jack_id !== null) {
			byJack.set(placement.jack_id, locationId)
		}
	}
	const ports = await getDb()
		.select()
		.from(interfaces)
		.where(
			or(
				byPort.size === 0 ? undefined : inArray(interfaces.id, [...byPort.keys()]),
				byJack.size === 0 ? undefined : inArray(interfaces.jack_id, [...byJack.keys()]),
			),
		)
	const changed: [InterfaceJson, InterfaceJson][] = []
	for (const port of ports) {
		const locationId = byPort.has(port.id)
			? byPort.get(port.id)
			: port.jack_id === null
				? undefined
				: byJack.get(port.jack_id)
		if (locationId === undefined || locationId === port.location_id) {
			continue
		}
		await getDb()
			.update(interfaces)
			.set({ location_id: locationId })
			.where(eq(interfaces.id, port.id))
		changed.push([port, { ...port, location_id: locationId }])
	}
	await logUpdates('interface', changed)
}

/**
 * Removes markers whose rack or device no longer lies in its plan owner's
 * scope (see `ownerLocations`), and outlets whose panel left the owner's
 * site, after a site, location, rack or device change. Runs on the caller's
 * `getDb()` (its transaction).
 */
export async function prunePlacements(): Promise<void> {
	await getDb().execute(sql`
		delete from ${floorplan_drawing_placements} fp
		using ${floorplan_drawings} p
		where p.id = fp.drawing_id
		and (fp.interface_id is not null or fp.jack_id is not null)
		and not exists (
			select 1
			from ${interfaces} i
			join ${devices} d on d.id = i.device_id
			where i.id = coalesce(
				fp.interface_id,
				(select min(jp.id) from ${interfaces} jp where jp.jack_id = fp.jack_id)
			)
			and d.site_id = coalesce(
				p.site_id,
				(select l.site_id from ${locations} l where l.id = p.location_id)
			)
		)
	`)
	await getDb().execute(sql`
		delete from ${floorplan_drawing_placements} fp
		using ${floorplan_drawings} p
		where p.id = fp.drawing_id
		and fp.interface_id is null
		and fp.jack_id is null
		and not exists (
			select 1
			from (
				select site_id, location_id from ${racks} where id = fp.rack_id
				union all
				select site_id, location_id from ${devices} where id = fp.device_id
			) o
			where o.site_id = p.site_id
			or p.location_id in (
				with recursive ancestors(id) as (
					select o.location_id
					union
					select l.parent_id from ${locations} l
					join ancestors on l.id = ancestors.id
					where l.parent_id is not null
				)
				select id from ancestors
			)
		)
	`)
}

/** 1 when the owner has a floor plan with walls or markers, which its delete removes too. */
async function drawingImpact(owner: PlanOwner): Promise<number> {
	const [row] = await getDb()
		.select({
			id: floorplan_drawings.id,
			walls: sql<number>`jsonb_array_length(${floorplan_drawings.walls})`,
		})
		.from(floorplan_drawings)
		.where(
			owner.site_id !== undefined
				? eq(floorplan_drawings.site_id, owner.site_id)
				: eq(floorplan_drawings.location_id, owner.location_id ?? 0),
		)
	if (!row) {
		return 0
	}
	const placed = await getDb().$count(
		floorplan_drawing_placements,
		eq(floorplan_drawing_placements.drawing_id, row.id),
	)
	return row.walls + placed > 0 ? 1 : 0
}

function hasImpact(counts: FloorplanImpactJson | DeleteContentsJson): boolean {
	return Object.values(counts).some((n) => n > 0)
}

/**
 * Refuses deleting an owner whose floor plan has content unless `confirmed`
 * (`?confirm=floorplan`); the error carries the impact for the client.
 */
export async function checkFloorplanDelete(
	owner: PlanOwner,
	confirmed: boolean,
): Promise<Result<undefined, Error>> {
	if (confirmed) {
		return Result.ok(undefined)
	}
	const impact = { drawings: await drawingImpact(owner) }
	return hasImpact(impact) ? Result.err(new DeleteImpactError(impact)) : Result.ok(undefined)
}

/**
 * Delete guard for an owner deleted together with its `contents` (all of
 * `owners` go): contents need `?confirm=contents`, which also covers the
 * floor plans; without contents, floor plans with content need
 * `?confirm=floorplan`. The error carries both for the client.
 */
export async function checkContentsDelete(
	owners: PlanOwner[],
	contents: DeleteContentsJson,
	confirm: DeleteQuery['confirm'],
): Promise<Result<undefined, Error>> {
	if (confirm === 'contents' || (confirm === 'floorplan' && !hasImpact(contents))) {
		return Result.ok(undefined)
	}
	const impact: FloorplanImpactJson = { drawings: 0 }
	for (const owner of owners) {
		impact.drawings += await drawingImpact(owner)
	}
	if (hasImpact(contents)) {
		return Result.err(new DeleteImpactError(impact, contents))
	}
	return hasImpact(impact) ? Result.err(new DeleteImpactError(impact)) : Result.ok(undefined)
}

/** Tenant of a plan's owner; needs `sites` and `locations` joined to the plan. */
const planTenantSql: SQL<number | null> = sql<
	number | null
>`coalesce(${sites.tenant_id}, ${locations.tenant_id})`

// Drizzle infers the selected row from this column map
const planLinkColumns = {
	drawing_id: floorplan_drawings.id,
	site_id: floorplan_drawings.site_id,
	location_id: floorplan_drawings.location_id,
	owner_name: sql<string>`coalesce(${sites.name}, ${locations.name})`,
}

/** Location ids the plan's desks, desk groups, rooms and cable trays link to, each once. */
export function linkedLocationIds(plan: {
	desks: { location_id?: number }[]
	desk_groups: { location_ids: (number | null)[] }[]
	rooms: { location_id?: number }[]
	trays: { location_id?: number }[]
}): number[] {
	return [
		...new Set([
			...[...plan.desks, ...plan.rooms, ...plan.trays].flatMap((item) =>
				item.location_id === undefined ? [] : [item.location_id],
			),
			...plan.desk_groups.flatMap((group) =>
				group.location_ids.filter((id): id is number => id !== null),
			),
		]),
	]
}

/**
 * For each of `locationIds` that a room, desk or desk group links to, the
 * first such plan by owner name. Plans whose owner lies outside
 * `scopeTenantIds` are left out.
 */
export async function linkingPlans(
	locationIds: readonly number[],
	scopeTenantIds?: readonly number[],
): Promise<Map<number, FloorplanLinkJson>> {
	const linking = new Map<number, FloorplanLinkJson>()
	if (locationIds.length === 0) {
		return linking
	}
	// Links stay within the owner's site, so only those sites' plans can link.
	const siteIds = getDb()
		.selectDistinct({ id: locations.site_id })
		.from(locations)
		.where(inArray(locations.id, [...locationIds]))
	const plans = await getDb()
		.select({
			...planLinkColumns,
			rooms: floorplan_drawings.rooms,
			desks: floorplan_drawings.desks,
			desk_groups: floorplan_drawings.desk_groups,
			trays: floorplan_drawings.trays,
		})
		.from(floorplan_drawings)
		.leftJoin(sites, eq(sites.id, floorplan_drawings.site_id))
		.leftJoin(locations, eq(locations.id, floorplan_drawings.location_id))
		.where(
			and(
				or(
					inArray(floorplan_drawings.site_id, siteIds),
					inArray(locations.site_id, siteIds),
				),
				scopeCondition(planTenantSql, scopeTenantIds),
			),
		)
		.orderBy(asc(planLinkColumns.owner_name), asc(floorplan_drawings.id))
	const wanted = new Set(locationIds)
	for (const { rooms, desks, desk_groups, trays, ...plan } of plans) {
		for (const id of linkedLocationIds({ rooms, desks, desk_groups, trays })) {
			if (wanted.has(id) && !linking.has(id)) {
				linking.set(id, plan)
			}
		}
	}
	return linking
}

/**
 * Plans referencing an object (`FloorplanLinkJson`): the one placing a rack,
 * device or outlet port (itself or through its jack), or those whose rooms,
 * desks or desk groups link to a location. Plans whose owner lies outside
 * `scopeTenantIds` are left out.
 */
export async function listFloorplanLinks(
	query: FloorplanLinksQuery,
	scopeTenantIds?: readonly number[],
): Promise<FloorplanLinkJson[]> {
	const columns = planLinkColumns
	const visible = scopeCondition(planTenantSql, scopeTenantIds)
	if (query.location !== undefined) {
		return getDb()
			.select(columns)
			.from(floorplan_drawings)
			.leftJoin(sites, eq(sites.id, floorplan_drawings.site_id))
			.leftJoin(locations, eq(locations.id, floorplan_drawings.location_id))
			.where(and(linksLocationSql(query.location), visible))
			.orderBy(asc(columns.owner_name), asc(floorplan_drawings.id))
	}
	const placed =
		query.interface !== undefined
			? or(
					eq(floorplan_drawing_placements.interface_id, query.interface),
					eq(
						floorplan_drawing_placements.jack_id,
						sql`(select jack_id from ${interfaces} where id = ${query.interface})`,
					),
				)
			: query.rack !== undefined
				? eq(floorplan_drawing_placements.rack_id, query.rack)
				: eq(floorplan_drawing_placements.device_id, query.device ?? 0)
	return getDb()
		.select(columns)
		.from(floorplan_drawing_placements)
		.innerJoin(
			floorplan_drawings,
			eq(floorplan_drawings.id, floorplan_drawing_placements.drawing_id),
		)
		.leftJoin(sites, eq(sites.id, floorplan_drawings.site_id))
		.leftJoin(locations, eq(locations.id, floorplan_drawings.location_id))
		.where(and(placed, visible))
}

/**
 * Placed outlets of a device (`FloorplanOutletJson`): a panel's own placed
 * rear ports, or for any other device the placed rear ports its ports are
 * cabled to directly. Plans whose owner lies outside `scopeTenantIds`, and
 * outlets on panels outside it, are left out.
 */
export async function listOutlets(
	deviceId: number,
	scopeTenantIds?: readonly number[],
): Promise<FloorplanOutletJson[]> {
	const local = alias(interfaces, 'local_iface')
	// The device's own port, or the port at the other end of the outlet's cable.
	const ends = cableEnds()
	const localId = sql<number>`coalesce(
		case when ${portDevice.id} = ${deviceId} then ${interfaces.id} end,
		${ends.peer_interface_id}
	)`
	const rows = await getDb()
		.select({
			local_interface_id: localId,
			interface_id: interfaces.id,
			jack_id: floorplan_drawing_placements.jack_id,
			drawing_id: floorplan_drawings.id,
			site_id: floorplan_drawings.site_id,
			location_id: floorplan_drawings.location_id,
			owner_name: sql<string>`coalesce(${sites.name}, ${locations.name})`,
			...portColumns,
		})
		.from(floorplan_drawing_placements)
		// Every port of a placed jack is an outlet of its own here.
		.innerJoin(
			interfaces,
			or(
				eq(interfaces.id, floorplan_drawing_placements.interface_id),
				eq(interfaces.jack_id, floorplan_drawing_placements.jack_id),
			),
		)
		.leftJoin(panel_jacks, eq(panel_jacks.id, floorplan_drawing_placements.jack_id))
		.innerJoin(portDevice, eq(portDevice.id, interfaces.device_id))
		.innerJoin(
			floorplan_drawings,
			eq(floorplan_drawings.id, floorplan_drawing_placements.drawing_id),
		)
		.leftJoin(sites, eq(sites.id, floorplan_drawings.site_id))
		.leftJoin(locations, eq(locations.id, floorplan_drawings.location_id))
		.leftJoin(ends.table, eq(ends.interface_id, interfaces.id))
		.innerJoin(local, eq(local.id, localId))
		.where(
			and(
				eq(local.device_id, deviceId),
				scopeCondition(planTenantSql, scopeTenantIds),
				scopeCondition(portDevice.tenant_id, scopeTenantIds),
			),
		)
		.orderBy(asc(interfaces.id))
	const portsOf = await outletPorts(
		rows.map((row) => ({
			interface_id: row.interface_id,
			jack_id: row.jack_id,
		})),
	)
	// Inner joins: every row is an outlet, so its port columns are set.
	return rows.map(({ port_device_id, port_device_name, port_name, jack_id, ...row }) => {
		const ports = portsOf({ interface_id: row.interface_id, jack_id })
		return {
			...row,
			port: {
				device_id: port_device_id,
				device_name: port_device_name,
				name: port_name,
				connected: ports.some((port) => port.connected),
				ports,
			},
		}
	})
}
