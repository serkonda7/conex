/**
 * What the plan view's search and popovers show beyond a plan's drawing, for
 * the plan and the other floors of its building: the employees at the desks of
 * linked rooms and desks, the outlets located at those desks, and the devices
 * in the placed racks.
 */
import { Result } from 'better-result'
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { type FloorplanOccupantsJson, MAX_LOCATION_DEPTH } from 'shared/src/schemas'
import {
	devices,
	employee_desks,
	employees,
	floorplan_drawing_placements,
	floorplan_drawings,
	interfaces,
	locations,
	racks,
} from '../schema'
import { getDb } from './connection'
import { listDrawingStack } from './floorplan_drawings'
import { firstJackPort, linkedLocationIds, portDevice } from './floorplan_markers'
import { scopeCondition } from './list'

/**
 * Visible desks that are, or lie below, one of `linked`, each with `within`:
 * the desk and its ancestors, nearest first.
 */
async function desksWithin(
	linked: number[],
	scopeTenantIds: readonly number[] | undefined,
): Promise<Map<number, number[]>> {
	const found = new Map<number, number[]>()
	if (linked.length === 0) {
		return found
	}
	const rows = await getDb()
		.select({
			id: locations.id,
			parent_id: locations.parent_id,
			type: locations.type,
			tenant_id: locations.tenant_id,
		})
		.from(locations)
		.where(
			inArray(
				locations.site_id,
				getDb()
					.select({ id: locations.site_id })
					.from(locations)
					.where(inArray(locations.id, linked)),
			),
		)
	const byId = new Map(rows.map((row) => [row.id, row]))
	const wanted = new Set(linked)
	for (const desk of rows) {
		if (
			desk.type !== 'desk' ||
			(scopeTenantIds !== undefined && !scopeTenantIds.includes(desk.tenant_id))
		) {
			continue
		}
		const within: number[] = []
		for (
			let at: (typeof rows)[number] | undefined = desk;
			at && within.length < MAX_LOCATION_DEPTH;
			at = at.parent_id === null ? undefined : byId.get(at.parent_id)
		) {
			within.push(at.id)
		}
		if (within.some((id) => wanted.has(id))) {
			found.set(desk.id, within)
		}
	}
	return found
}

/**
 * Employees, desk outlets and racked devices of the plan `id` and its
 * building's other floors. A scoped requester gets the desks, devices and
 * outlet panels of their tenants only.
 */
export async function listDrawingOccupants(
	id: number,
	scopeTenantIds?: readonly number[],
): Promise<Result<FloorplanOccupantsJson, Error>> {
	const stack = await listDrawingStack(id, scopeTenantIds)
	if (Result.isError(stack)) {
		return stack
	}
	const ids = [id, ...stack.value.map((floor) => floor.id)]
	const plans = await getDb()
		.select({
			desks: floorplan_drawings.desks,
			desk_groups: floorplan_drawings.desk_groups,
			rooms: floorplan_drawings.rooms,
		})
		.from(floorplan_drawings)
		.where(inArray(floorplan_drawings.id, ids))
	const desks = await desksWithin(
		[...new Set(plans.flatMap((plan) => linkedLocationIds({ ...plan, trays: [] })))],
		scopeTenantIds,
	)
	const deskIds = [...desks.keys()]

	const [seated, outlets, racked] = await Promise.all([
		deskIds.length === 0
			? []
			: getDb()
					.select({
						id: employees.id,
						name: employees.name,
						location_id: employee_desks.location_id,
						location_name: locations.name,
					})
					.from(employee_desks)
					.innerJoin(employees, eq(employees.id, employee_desks.employee_id))
					.innerJoin(locations, eq(locations.id, employee_desks.location_id))
					.where(
						and(
							inArray(employee_desks.location_id, deskIds),
							scopeCondition(employee_desks.tenant_id, scopeTenantIds),
						),
					)
					.orderBy(asc(employees.name), asc(employees.id)),
		deskIds.length === 0
			? []
			: getDb()
					.select({
						placement_id: floorplan_drawing_placements.id,
						location_id: interfaces.location_id,
					})
					.from(floorplan_drawing_placements)
					.innerJoin(
						interfaces,
						sql`${interfaces.id} = coalesce(${floorplan_drawing_placements.interface_id}, ${firstJackPort(floorplan_drawing_placements.jack_id)})`,
					)
					.innerJoin(portDevice, eq(portDevice.id, interfaces.device_id))
					.where(
						and(
							inArray(floorplan_drawing_placements.drawing_id, ids),
							inArray(interfaces.location_id, deskIds),
							scopeCondition(portDevice.tenant_id, scopeTenantIds),
						),
					),
		getDb()
			.select({ id: devices.id, name: devices.name, rack_id: racks.id })
			.from(floorplan_drawing_placements)
			.innerJoin(racks, eq(racks.id, floorplan_drawing_placements.rack_id))
			.innerJoin(devices, eq(devices.rack_id, racks.id))
			.where(
				and(
					inArray(floorplan_drawing_placements.drawing_id, ids),
					isNotNull(floorplan_drawing_placements.rack_id),
					scopeCondition(racks.tenant_id, scopeTenantIds),
					scopeCondition(devices.tenant_id, scopeTenantIds),
				),
			)
			.orderBy(asc(devices.name), asc(devices.id)),
	])
	return Result.ok({
		employees: seated.map((employee) => ({
			...employee,
			within: desks.get(employee.location_id) ?? [],
		})),
		outlets: outlets.flatMap(({ placement_id, location_id }) =>
			location_id === null ? [] : [{ placement_id, location_id }],
		),
		racked_devices: racked,
	})
}
