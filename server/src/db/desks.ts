import { Result } from 'better-result'
import { and, asc, eq, inArray, type SQL, sql } from 'drizzle-orm'
import { MAX_LOCATION_DEPTH } from 'shared/src/schemas'
import { employee_desks, employee_tenants, employees, locations } from '../schema'
import { type DbHandle, getDb } from './connection'
import { ConflictError, NotFoundError } from './errors'
import { allIdsExist, findOne, inTenants, scopeCondition } from './list'

// ---------------------------------------------------------------------------
// Desks: locations of type `desk`. Employees sit at desks (`employee_desks`),
// and the devices at a desk are used by its employees. A device's desk is
// never stored: it is the device's location when that is a desk, else the
// nearest ancestor location that is one.
// ---------------------------------------------------------------------------

/** A desk as referenced from an employee or device: id and name. */
export interface DeskRef {
	id: number
	name: string
}

/** An employee as referenced from a desk: id and display name. */
export interface DeskEmployeeRef {
	id: number
	name: string
}

/**
 * Id of the desk of a device placed at the location `locationId` (a SQL
 * expression, e.g. `devices.location_id`): the location itself or its nearest
 * ancestor of type `desk`; null without one.
 */
export function deskIdOf(
	locationId: SQL | SQL.Aliased,
	scope?: readonly number[],
): SQL<number | null> {
	// The depth bound keeps corrupt (cyclic) data from looping forever.
	return sql<number | null>`(
		with recursive "chain"("id", "parent_id", "type", "tenant_id", "depth") as (
			select "l"."id", "l"."parent_id", "l"."type", "l"."tenant_id", 1 from ${locations} as "l" where "l"."id" = ${locationId}
			union all
			select "p"."id", "p"."parent_id", "p"."type", "p"."tenant_id", "c"."depth" + 1
			from ${locations} as "p" join "chain" as "c" on "p"."id" = "c"."parent_id"
			where "c"."depth" < ${MAX_LOCATION_DEPTH}
		)
		select "id" from "chain" where "type" = 'desk' and ${scope === undefined ? sql`true` : inTenants(sql`"tenant_id"`, scope)} order by "depth" limit 1
	)`
}

/**
 * Resolve a desk filter once per query. Descend only until another desk
 * takes over, mirroring the nearest-ancestor rule and depth of deskIdOf.
 */
export function atDesk(
	locationId: SQL,
	desk: number | undefined,
	employeeIds: number[] | undefined,
): SQL | undefined {
	if (desk === undefined && !employeeIds) {
		return undefined
	}
	const root = and(
		sql`d.type = 'desk'`,
		desk === undefined ? undefined : eq(sql`d.id`, desk),
		employeeIds
			? sql`d.id in (select location_id from ${employee_desks} where ${inArray(employee_desks.employee_id, employeeIds)})`
			: undefined,
	)
	return sql`${locationId} in (
		with recursive subtree(id, depth) as (
			select d.id, 1 from ${locations} d where ${root}
			union all
			select l.id, s.depth + 1 from ${locations} l join subtree s on l.parent_id = s.id
			where l.type <> 'desk' and s.depth < ${MAX_LOCATION_DEPTH}
		)
		select id from subtree
	)`
}

/** Employees at the selected desk, by name; empty without a desk. */
export function deskEmployeesOf(deskId: SQL): SQL<DeskEmployeeRef[]> {
	return sql<DeskEmployeeRef[]>`coalesce((
		select jsonb_agg(jsonb_build_object('id', "e"."id", 'name', "e"."name") order by "e"."name", "e"."id")
		from ${employee_desks} as "ed"
		join ${employees} as "e" on "e"."id" = "ed"."employee_id"
		where "ed"."location_id" = ${deskId}
	), '[]'::jsonb)`
}

/** Ids of the desks of the selected employee, ascending. */
// jsonb, not an int array: Bun's driver returns int arrays as `Int32Array`.
export const employeeDeskIds: SQL<number[]> = sql<number[]>`coalesce((
	select jsonb_agg("ed"."location_id" order by "ed"."location_id")
	from ${employee_desks} as "ed"
	where "ed"."employee_id" = ${employees}."id"
), '[]'::jsonb)`

/** The employees at the desk `locationId`, by name. */
export function listDeskEmployees(locationId: number): Promise<DeskEmployeeRef[]> {
	return getDb()
		.select({ id: employees.id, name: employees.name })
		.from(employee_desks)
		.innerJoin(employees, eq(employees.id, employee_desks.employee_id))
		.where(eq(employee_desks.location_id, locationId))
		.orderBy(asc(employees.name), asc(employees.id))
}

/** The desks of employee `employeeId` in `scope` (all when undefined), by name. */
export function listEmployeeDesks(
	employeeId: number,
	scope?: readonly number[],
): Promise<DeskRef[]> {
	return getDb()
		.select({ id: locations.id, name: locations.name })
		.from(employee_desks)
		.innerJoin(locations, eq(locations.id, employee_desks.location_id))
		.where(
			and(
				eq(employee_desks.employee_id, employeeId),
				scopeCondition(employee_desks.tenant_id, scope),
			),
		)
		.orderBy(asc(locations.name), asc(locations.id))
}

/**
 * Validates `deskIds` as desks of an employee with the tenants `tenantIds`:
 * each must be an existing location of type `desk` in one of those tenants.
 */
export async function checkEmployeeDesks(
	deskIds: readonly number[],
	tenantIds: readonly number[],
): Promise<Result<undefined, Error>> {
	if (deskIds.length === 0) {
		return Result.ok(undefined)
	}
	const rows = await getDb()
		.select({ id: locations.id, type: locations.type, tenant_id: locations.tenant_id })
		.from(locations)
		.where(inArray(locations.id, [...deskIds]))
	if (rows.length !== new Set(deskIds).size) {
		return Result.err(new NotFoundError('Desk not found'))
	}
	if (rows.some((row) => row.type !== 'desk')) {
		return Result.err(
			new ConflictError('Only locations of type desk can be assigned to employees'),
		)
	}
	if (rows.some((row) => !tenantIds.includes(row.tenant_id))) {
		return Result.err(new ConflictError('Employee does not belong to the tenant of the desk'))
	}
	return Result.ok(undefined)
}

/** Replaces the desks of `employeeId` with `deskIds` (checked before). */
export async function writeEmployeeDesks(
	db: DbHandle,
	employeeId: number,
	deskIds: readonly number[],
): Promise<void> {
	await db.delete(employee_desks).where(eq(employee_desks.employee_id, employeeId))
	if (deskIds.length === 0) {
		return
	}
	await db.insert(employee_desks).values(
		// The tenant column is the desk's tenant (composite FKs).
		(
			await db
				.select({ id: locations.id, tenant_id: locations.tenant_id })
				.from(locations)
				.where(inArray(locations.id, [...deskIds]))
		).map((desk) => ({
			employee_id: employeeId,
			location_id: desk.id,
			tenant_id: desk.tenant_id,
		})),
	)
}

/**
 * Validates `employeeIds` as the employees at a location of type `type` in
 * tenant `tenantId`: only desks have employees, and each must exist and
 * belong to the tenant.
 */
export async function checkDeskEmployees(
	employeeIds: readonly number[],
	type: string,
	tenantId: number,
): Promise<Result<undefined, Error>> {
	if (employeeIds.length === 0) {
		return Result.ok(undefined)
	}
	if (type !== 'desk') {
		return Result.err(new ConflictError('Only locations of type desk can have employees'))
	}
	const exist = await allIdsExist(employees, employees.id, employeeIds, 'Employee not found')
	if (Result.isError(exist)) {
		return exist
	}
	const members = await getDb()
		.select({ id: employee_tenants.employee_id })
		.from(employee_tenants)
		.where(
			and(
				eq(employee_tenants.tenant_id, tenantId),
				inArray(employee_tenants.employee_id, [...employeeIds]),
			),
		)
	if (members.length !== employeeIds.length) {
		return Result.err(new ConflictError('Employee does not belong to the tenant of the desk'))
	}
	return Result.ok(undefined)
}

/** Replaces the employees at desk `locationId` of tenant `tenantId` with `employeeIds` (checked before). */
export async function writeDeskEmployees(
	db: DbHandle,
	locationId: number,
	tenantId: number,
	employeeIds: readonly number[],
): Promise<void> {
	await db.delete(employee_desks).where(eq(employee_desks.location_id, locationId))
	if (employeeIds.length === 0) {
		return
	}
	await db.insert(employee_desks).values(
		employeeIds.map((employeeId) => ({
			employee_id: employeeId,
			location_id: locationId,
			tenant_id: tenantId,
		})),
	)
}

/** Whether the employee sits at a desk (in one of `tenantIds`, when given). */
export async function hasDesks(employeeId: number, tenantIds?: number[]): Promise<boolean> {
	return (
		(await findOne(
			employee_desks,
			and(
				eq(employee_desks.employee_id, employeeId),
				tenantIds ? inArray(employee_desks.tenant_id, tenantIds) : undefined,
			),
		)) !== undefined
	)
}

/** Whether any employee sits at one of the locations `locationIds`. */
export async function hasDeskEmployees(locationIds: readonly number[]): Promise<boolean> {
	return (
		(await findOne(employee_desks, inArray(employee_desks.location_id, [...locationIds]))) !==
		undefined
	)
}
