import { Result } from 'better-result'
import {
	and,
	asc,
	eq,
	getTableColumns,
	inArray,
	ne,
	notExists,
	notInArray,
	or,
	type SQL,
	sql,
} from 'drizzle-orm'
import { alias, unionAll } from 'drizzle-orm/pg-core'
import type { EmployeeCreate, EmployeeListQuery, EmployeeUpdate } from 'shared/src/schemas'
import {
	device_employees,
	employee_desks,
	employee_tenants,
	employees,
	role_permissions,
	tenants,
	users,
	virtual_machines,
} from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import {
	checkEmployeeContacts,
	clearEmployeeContacts,
	employeeContactTenantIds,
	insertEmployeeContacts,
} from './contacts'
import { checkEmployeeDesks, employeeDeskIds, writeEmployeeDesks } from './desks'
import { ConflictError, DuplicateError, NotFoundError } from './errors'
import { deleteExternalLinks } from './external_links'
import {
	checkTenantExists,
	findOne,
	insertedId,
	isPatchEmpty,
	type ListParams,
	offsetOf,
	orderOf,
	type Page,
	pageOf,
	pickDefined,
	searchCondition,
	type TenantFilterParams,
	tenantConditions,
	tryWrite,
	wireFlag,
} from './list'
import { countGlobalManagers } from './roles'
import { nextLogin } from './users'

/**
 * Employee with its tenants in membership order (first = home tenant), its
 * contact tenants and the username of its account (`login`, its primary mail
 * address), if any.
 */
export type EmployeeRow = Omit<typeof employees.$inferSelect, 'active'> & {
	/** 0/1 on the wire. */
	active: number
	tenant_ids: number[]
	/** Desks the employee sits at (locations of type `desk`), ascending. */
	desk_ids: number[]
	/** Tenants it is a contact person of, ascending. */
	contact_tenant_ids: number[]
	login: string | null
}

/** Tenant ids of the selected employee, in membership order. */
// jsonb, not an int array: Bun's driver returns int arrays as `Int32Array`.
export const employeeTenantIds: SQL<number[]> = sql<number[]>`coalesce((
	select jsonb_agg(${employee_tenants.tenant_id} order by ${employee_tenants.position})
	from ${employee_tenants}
	where ${employee_tenants.employee_id} = ${employees.id}
), '[]'::jsonb)`

/** Username of the selected employee's account, null without one. */
// Qualified by hand: interpolated columns render unqualified, and `id` would bind to `users`.
const employeeLogin: SQL<string | null> = sql<string | null>`(
	select "u"."username" from ${users} as "u" where "u"."employee_id" = ${employees}."id"
)`

/** Columns of an `EmployeeRow`. */
const employeeColumns: Omit<ReturnType<typeof getTableColumns<typeof employees>>, 'active'> & {
	active: SQL<number>
	tenant_ids: SQL<number[]>
	desk_ids: SQL<number[]>
	contact_tenant_ids: SQL<number[]>
	login: SQL<string | null>
} = {
	...getTableColumns(employees),
	active: wireFlag(employees.active),
	tenant_ids: employeeTenantIds,
	desk_ids: employeeDeskIds,
	contact_tenant_ids: employeeContactTenantIds,
	login: employeeLogin,
}

/**
 * Employees with a membership matching all `conditions` (on
 * `employee_tenants` columns); `undefined` when there are none.
 */
export function memberCondition(conditions: SQL[]): SQL | undefined {
	if (conditions.length === 0) {
		return undefined
	}
	return sql`exists (select 1 from ${employee_tenants} where ${employee_tenants.employee_id} = ${employees.id} and ${and(...conditions)})`
}

/** Employees belonging to `tenantId`. */
export function memberOf(tenantId: number): SQL | undefined {
	return memberCondition([eq(employee_tenants.tenant_id, tenantId)])
}

/** Device and VM assignments cannot expose or link contacts from another tenant. */
export async function checkEmployeeAssignment(
	employeeId: number | null | undefined,
	tenantId: number | null | undefined,
): Promise<Result<undefined, Error>> {
	if (employeeId === null || employeeId === undefined) {
		return Result.ok(undefined)
	}
	if (tenantId === null || tenantId === undefined) {
		return Result.err(new ConflictError('Select a tenant before assigning an employee'))
	}
	const membership = await findOne(
		employee_tenants,
		and(eq(employee_tenants.employee_id, employeeId), eq(employee_tenants.tenant_id, tenantId)),
	)
	return membership
		? Result.ok(undefined)
		: Result.err(new NotFoundError('Employee not found in this tenant'))
}

/** Like {@link checkEmployeeAssignment}, for the employees of a device. */
export async function checkEmployeeAssignments(
	employeeIds: readonly number[],
	tenantId: number | null | undefined,
): Promise<Result<undefined, Error>> {
	if (employeeIds.length === 0) {
		return Result.ok(undefined)
	}
	if (tenantId === null || tenantId === undefined) {
		return Result.err(new ConflictError('Select a tenant before assigning an employee'))
	}
	const members = await getDb()
		.select({ id: employee_tenants.employee_id })
		.from(employee_tenants)
		.where(
			and(
				inArray(employee_tenants.employee_id, [...employeeIds]),
				eq(employee_tenants.tenant_id, tenantId),
			),
		)
	return members.length === new Set(employeeIds).size
		? Result.ok(undefined)
		: Result.err(new NotFoundError('Employee not found in this tenant'))
}

// ---------------------------------------------------------------------------
// Employees: contact persons of tenants. Integrations link them to external
// contacts (`external_links`, entity type `employee`).
// ---------------------------------------------------------------------------

export interface EmployeeListParams extends ListParams, TenantFilterParams {
	active?: boolean
	sort: EmployeeListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listEmployees(params: EmployeeListParams): Promise<Page<EmployeeRow>> {
	const where = and(
		searchCondition(params.search, [
			employees.name,
			employees.title,
			sql`jsonb_path_query_array(${employees.emails}, '$[*].address')::text`,
			sql`jsonb_path_query_array(${employees.phones}, '$[*].number')::text`,
		]),
		params.active !== undefined ? eq(employees.active, params.active) : undefined,
		memberCondition(tenantConditions(employee_tenants.tenant_id, params)),
	)
	const orderColumn = {
		name: employees.name,
		first_name: employees.first_name,
		last_name: employees.last_name,
		salutation: employees.salutation,
		title: employees.title,
		// Primary (first) address.
		email: sql`${employees.emails}->0->>'address'`,
		// Active first.
		status: sql`not ${employees.active}`,
		description: employees.description,
	}[params.sort]
	const db = getDb()
	const [items, total] = await Promise.all([
		db
			.select(employeeColumns)
			.from(employees)
			.where(where)
			.orderBy(orderOf(orderColumn, params.order), asc(employees.name), asc(employees.id))
			.limit(params.limit)
			.offset(offsetOf(params)),
		db.$count(employees, where),
	])
	return pageOf(items, total, params)
}

/**
 * Distinct titles of the employees in `scopeTenantIds` (`undefined` = all),
 * most used first, as suggestions for the title field.
 */
export async function listEmployeeTitles(
	scopeTenantIds: readonly number[] | undefined,
): Promise<string[]> {
	const title = sql<string>`trim(${employees.title})`
	const rows = await getDb()
		.select({ title })
		.from(employees)
		.where(
			and(
				sql`nullif(${title}, '') is not null`,
				memberCondition(tenantConditions(employee_tenants.tenant_id, { scopeTenantIds })),
			),
		)
		.groupBy(title)
		.orderBy(sql`count(*) desc`, asc(title))
		.limit(500)
	return rows.map((row) => row.title)
}

export async function getEmployee(id: number): Promise<Result<EmployeeRow, Error>> {
	const [row] = await getDb()
		.select(employeeColumns)
		.from(employees)
		.where(eq(employees.id, id))
		.limit(1)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Employee not found'))
}

/** The employees with `ids`, e.g. as change-log snapshots. */
export function listEmployeesByIds(ids: readonly number[]): Promise<EmployeeRow[]> {
	if (ids.length === 0) {
		return Promise.resolve([])
	}
	return getDb()
		.select(employeeColumns)
		.from(employees)
		.where(inArray(employees.id, [...ids]))
}

/**
 * Tenants of an employee with home tenant `tenantId`: that one first, then
 * with `wholeGroup` the other tenants of its group, by name.
 */
export async function membershipTenantIds(
	tenantId: number,
	wholeGroup: boolean,
): Promise<number[]> {
	if (!wholeGroup) {
		return [tenantId]
	}
	const home = getDb()
		.select({ group: tenants.tenant_group_id })
		.from(tenants)
		.where(eq(tenants.id, tenantId))
	const rows = await getDb()
		.select({ id: tenants.id })
		.from(tenants)
		.where(and(eq(tenants.tenant_group_id, home), ne(tenants.id, tenantId)))
		.orderBy(asc(tenants.name), asc(tenants.id))
	return [tenantId, ...rows.map((r) => r.id)]
}

/**
 * Re-derives the memberships of the employees covering a whole tenant group,
 * after tenants joined or left groups. Call inside the group change's
 * transaction: a dropped membership still referenced by an assignment fails it.
 * Set-based {@link membershipTenantIds} and {@link writeMemberships}.
 */
export async function syncGroupMemberships(): Promise<void> {
	const db = getDb()
	const home = alias(tenants, 'home')
	const coversGroup = eq(employees.whole_group, true)
	// Memberships in a tenant that is neither the home one nor in its group.
	await db.delete(employee_tenants).where(
		and(
			inArray(
				employee_tenants.employee_id,
				db.select({ id: employees.id }).from(employees).where(coversGroup),
			),
			notExists(
				db
					.select({ one: sql`1` })
					.from(employees)
					.innerJoin(home, eq(home.id, employees.tenant_id))
					.innerJoin(tenants, eq(tenants.id, employee_tenants.tenant_id))
					.where(
						and(
							eq(employees.id, employee_tenants.employee_id),
							or(
								eq(tenants.id, home.id),
								eq(tenants.tenant_group_id, home.tenant_group_id),
							),
						),
					),
			),
		),
	)
	await db
		.insert(employee_tenants)
		.select(
			unionAll(
				db
					.select({
						employee_id: employees.id,
						tenant_id: employees.tenant_id,
						position: sql<number>`0`.as('position'),
					})
					.from(employees)
					.where(coversGroup),
				db
					.select({
						employee_id: employees.id,
						tenant_id: tenants.id,
						position:
							sql<number>`row_number() over (partition by ${employees.id} order by ${tenants.name}, ${tenants.id})`.as(
								'position',
							),
					})
					.from(employees)
					.innerJoin(home, eq(home.id, employees.tenant_id))
					.innerJoin(
						tenants,
						and(
							eq(tenants.tenant_group_id, home.tenant_group_id),
							ne(tenants.id, home.id),
						),
					)
					.where(coversGroup),
			),
		)
		.onConflictDoUpdate({
			target: [employee_tenants.employee_id, employee_tenants.tenant_id],
			set: { position: sql`excluded.position` },
		})
}

/**
 * Sets the memberships of an employee to `tenantIds`, in order. Kept
 * memberships are updated in place, so assignments referencing them stay valid.
 */
async function writeMemberships(employeeId: number, tenantIds: readonly number[]): Promise<void> {
	const db = getDb()
	await db
		.delete(employee_tenants)
		.where(
			and(
				eq(employee_tenants.employee_id, employeeId),
				notInArray(employee_tenants.tenant_id, [...tenantIds]),
			),
		)
	await db
		.insert(employee_tenants)
		.values(
			tenantIds.map((tenant_id, position) => ({
				employee_id: employeeId,
				tenant_id,
				position,
			})),
		)
		.onConflictDoUpdate({
			target: [employee_tenants.employee_id, employee_tenants.tenant_id],
			set: { position: sql`excluded.position` },
		})
}

export async function createEmployee(input: EmployeeCreate): Promise<Result<EmployeeRow, Error>> {
	const tenant = await checkTenantExists(input.tenant_id)
	if (Result.isError(tenant)) {
		return tenant
	}
	const tenantIds = await membershipTenantIds(input.tenant_id, input.whole_group)
	const desks = await checkEmployeeDesks(input.desk_ids, tenantIds)
	if (Result.isError(desks)) {
		return desks
	}
	const contacts = checkEmployeeContacts(input.contact_tenant_ids, tenantIds)
	if (Result.isError(contacts)) {
		return contacts
	}
	// `name` is generated from first + last name.
	const row: Omit<typeof employees.$inferInsert, 'id'> = {
		first_name: input.first_name ?? null,
		last_name: input.last_name,
		salutation: input.salutation ?? null,
		tenant_id: input.tenant_id,
		whole_group: input.whole_group,
		title: input.title ?? null,
		emails: input.emails,
		phones: input.phones,
		active: input.active,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	const id = await tryWrite(() =>
		withTransaction(async () => {
			const created = insertedId(
				await getDb().insert(employees).values(row).returning({ id: employees.id }),
			)
			await writeMemberships(created, tenantIds)
			await writeEmployeeDesks(getDb(), created, input.desk_ids)
			await insertEmployeeContacts(created, input.contact_tenant_ids)
			return created
		}),
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('employee', await getEmployee(id.value))
}

/**
 * The account of an employee signs in with its primary mail address, which
 * follows the mail list (see `nextLogin`); only user managers
 * (`mayChangeLogin`) change it.
 */
export async function updateEmployee(
	id: number,
	input: EmployeeUpdate,
	opts: { mayChangeLogin: boolean },
): Promise<Result<EmployeeRow, Error>> {
	const current = await getEmployee(id)
	if (Result.isError(current)) {
		return current
	}
	const login =
		input.emails === undefined
			? Result.ok(null)
			: await nextLogin(id, current.value.emails, input.emails, opts.mayChangeLogin)
	if (Result.isError(login)) {
		return login
	}
	const tenantIds =
		input.tenant_id === undefined && input.whole_group === undefined
			? undefined
			: await membershipTenantIds(
					input.tenant_id ?? current.value.tenant_id,
					input.whole_group ?? current.value.whole_group,
				)
	if (input.tenant_id !== undefined) {
		const tenant = await checkTenantExists(input.tenant_id)
		if (Result.isError(tenant)) {
			return tenant
		}
	}
	if (tenantIds !== undefined) {
		const removed = current.value.tenant_ids.filter((t) => !tenantIds.includes(t))
		if (removed.length > 0 && (await hasAssignments(id, removed))) {
			return Result.err(
				new ConflictError(
					'Employee still has assigned devices or virtual machines in a removed tenant; unassign them first',
				),
			)
		}
	}
	// Contact tenants must stay tenants of the employee; replacing them frees removed tenants.
	const contacts = checkEmployeeContacts(
		input.contact_tenant_ids ?? current.value.contact_tenant_ids,
		tenantIds ?? current.value.tenant_ids,
	)
	if (Result.isError(contacts)) {
		return contacts
	}
	// Desks must stay in tenants of the employee; replacing them frees removed tenants.
	const deskIds = input.desk_ids ?? current.value.desk_ids
	const desks = await checkEmployeeDesks(deskIds, tenantIds ?? current.value.tenant_ids)
	if (Result.isError(desks)) {
		return desks
	}
	if (input.active === false && current.value.active === 1 && (await isLastManager(id))) {
		return Result.err(
			new ConflictError(
				'The employee has the last account able to manage users; it cannot be deactivated',
			),
		)
	}
	const patch = pickDefined(input, [
		'first_name',
		'last_name',
		'salutation',
		'tenant_id',
		'whole_group',
		'title',
		'emails',
		'phones',
		'description',
		'comments',
		'active',
	])
	const membershipsChanged =
		tenantIds !== undefined &&
		JSON.stringify(tenantIds) !== JSON.stringify(current.value.tenant_ids)
	const nextAccount = login.value
	const nextDesks = input.desk_ids
	const nextContacts = input.contact_tenant_ids
	if (
		!isPatchEmpty(patch) ||
		membershipsChanged ||
		nextDesks !== undefined ||
		nextContacts !== undefined
	) {
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					if (!isPatchEmpty(patch)) {
						await getDb().update(employees).set(patch).where(eq(employees.id, id))
					}
					if (nextDesks !== undefined) {
						// Before the memberships: a removed tenant frees its desks.
						await getDb()
							.delete(employee_desks)
							.where(eq(employee_desks.employee_id, id))
					}
					if (nextContacts !== undefined) {
						// Likewise for its contact tenants.
						await clearEmployeeContacts(id)
					}
					if (membershipsChanged) {
						await writeMemberships(id, tenantIds)
					}
					if (nextDesks !== undefined) {
						await writeEmployeeDesks(getDb(), id, nextDesks)
					}
					if (nextContacts !== undefined) {
						await insertEmployeeContacts(id, nextContacts)
					}
					if (nextAccount) {
						await getDb()
							.update(users)
							.set({ username: nextAccount.username })
							.where(eq(users.id, nextAccount.userId))
					}
				}),
			() =>
				new DuplicateError(
					`${nextAccount?.username ?? 'The address'} is already the username of another account`,
				),
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('employee', current.value, await getEmployee(id))
}

/** Whether a device or virtual machine (in one of `tenantIds`) is assigned to the employee. */
async function hasAssignments(id: number, tenantIds?: number[]): Promise<boolean> {
	return (
		(await findOne(
			device_employees,
			and(
				eq(device_employees.employee_id, id),
				tenantIds ? inArray(device_employees.tenant_id, tenantIds) : undefined,
			),
		)) !== undefined ||
		(await findOne(
			virtual_machines,
			and(
				eq(virtual_machines.employee_id, id),
				tenantIds ? inArray(virtual_machines.tenant_id, tenantIds) : undefined,
			),
		)) !== undefined
	)
}

/** Whether the employee's account is the last global one able to manage users. */
async function isLastManager(id: number): Promise<boolean> {
	const [account] = await getDb()
		.select({ id: users.id })
		.from(users)
		.innerJoin(role_permissions, eq(role_permissions.role_id, users.role_id))
		.where(and(eq(users.employee_id, id), eq(role_permissions.permission, 'users.manage')))
		.limit(1)
	return account !== undefined && (await countGlobalManagers({ excludeUserId: account.id })) === 0
}

export async function deleteEmployee(id: number): Promise<Result<EmployeeRow, Error>> {
	const current = await getEmployee(id)
	if (Result.isError(current)) {
		return current
	}
	if (await findOne(users, eq(users.employee_id, id))) {
		return Result.err(new ConflictError('Employee still has a user account; delete it first'))
	}
	if (await hasAssignments(id)) {
		return Result.err(
			new ConflictError(
				'Employee still has assigned devices or virtual machines; unassign them first',
			),
		)
	}
	const deleted = await tryWrite(() =>
		withTransaction(async () => {
			const db = getDb()
			await deleteExternalLinks('employee', id)
			await db.delete(employee_desks).where(eq(employee_desks.employee_id, id))
			await clearEmployeeContacts(id)
			await db.delete(employees).where(eq(employees.id, id))
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('employee', current.value)
}
