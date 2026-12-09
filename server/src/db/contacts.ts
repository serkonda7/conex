import { Result } from 'better-result'
import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import type { ContactRoleCreate, ContactRoleUpdate, EmployeeContact } from 'shared/src/schemas'
import { contact_roles, employees, tenant_contacts, tenants } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { ConflictError, DuplicateError } from './errors'
import {
	allIdsExist,
	checkNoDependents,
	findById,
	insertedId,
	isPatchEmpty,
	isTaken,
	type ListParams,
	orderOf,
	type Page,
	pageRows,
	pickDefined,
	scopeCondition,
	searchCondition,
	tryWrite,
} from './list'

// ---------------------------------------------------------------------------
// Contact roles: shared catalog data (no tenant column), readable by every
// authenticated user, writable only by global editors/admins.
// ---------------------------------------------------------------------------

export type ContactRoleRow = typeof contact_roles.$inferSelect

const CONTACT_ROLE_NAME_IN_USE = 'Contact role name is already in use'

export interface ContactRoleListParams extends ListParams {
	sort: 'name' | 'description'
	order: 'asc' | 'desc'
}

export async function listContactRoles(
	params: ContactRoleListParams,
): Promise<Page<ContactRoleRow>> {
	const orderColumn =
		params.sort === 'description' ? contact_roles.description : contact_roles.name
	return await pageRows(
		contact_roles,
		searchCondition(params.search, [contact_roles.name, contact_roles.description]),
		[orderOf(orderColumn, params.order), asc(contact_roles.name), asc(contact_roles.id)],
		params,
	)
}

export function getContactRole(id: number): Promise<Result<ContactRoleRow, Error>> {
	return findById(contact_roles, id, 'Contact role not found')
}

export async function createContactRole(
	input: ContactRoleCreate,
): Promise<Result<ContactRoleRow, Error>> {
	if (await isTaken(contact_roles, eq(contact_roles.name, input.name))) {
		return Result.err(new DuplicateError(CONTACT_ROLE_NAME_IN_USE))
	}
	const row: Omit<ContactRoleRow, 'id'> = {
		name: input.name,
		description: input.description ?? null,
	}
	const id = await tryWrite(
		async () =>
			insertedId(
				await getDb().insert(contact_roles).values(row).returning({ id: contact_roles.id }),
			),
		CONTACT_ROLE_NAME_IN_USE,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('contact_role', await getContactRole(id.value))
}

export async function updateContactRole(
	id: number,
	input: ContactRoleUpdate,
): Promise<Result<ContactRoleRow, Error>> {
	const current = await getContactRole(id)
	if (Result.isError(current)) {
		return current
	}
	if (
		input.name !== undefined &&
		(await isTaken(contact_roles, eq(contact_roles.name, input.name), id))
	) {
		return Result.err(new DuplicateError(CONTACT_ROLE_NAME_IN_USE))
	}
	const patch = pickDefined(input, ['name', 'description'])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(contact_roles).set(patch).where(eq(contact_roles.id, id)),
			CONTACT_ROLE_NAME_IN_USE,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('contact_role', current.value, await getContactRole(id))
}

export async function deleteContactRole(id: number): Promise<Result<ContactRoleRow, Error>> {
	const current = await getContactRole(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			tenant_contacts,
			eq(tenant_contacts.contact_role_id, id),
			'Contact role is still assigned to contact persons; remove it from the employees first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() =>
		getDb().delete(contact_roles).where(eq(contact_roles.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('contact_role', current.value)
}

// ---------------------------------------------------------------------------
// Contact persons of tenants
// ---------------------------------------------------------------------------

/** A contact person with what the tenant page shows of the employee. */
export interface TenantContactPersonJson {
	employee_id: number
	employee_name: string
	contact_role_id: number | null
	contact_role_name: string | null
	active: boolean
	title: string | null
	emails: (typeof employees.$inferSelect)['emails']
	phones: (typeof employees.$inferSelect)['phones']
}

/**
 * Contact persons of a tenant with the employee's contact details, by role
 * (general contacts last), then by name.
 */
export async function tenantContactPersonsOf(tenantId: number): Promise<TenantContactPersonJson[]> {
	return await getDb()
		.select({
			employee_id: tenant_contacts.employee_id,
			employee_name: employees.name,
			contact_role_id: tenant_contacts.contact_role_id,
			contact_role_name: contact_roles.name,
			active: employees.active,
			title: employees.title,
			emails: employees.emails,
			phones: employees.phones,
		})
		.from(tenant_contacts)
		.innerJoin(employees, eq(employees.id, tenant_contacts.employee_id))
		.leftJoin(contact_roles, eq(contact_roles.id, tenant_contacts.contact_role_id))
		.where(eq(tenant_contacts.tenant_id, tenantId))
		.orderBy(
			sql`${contact_roles.name} asc nulls last`,
			asc(employees.name),
			asc(tenant_contacts.id),
		)
}

/** Contact roles of the selected employee, by tenant and role id (change-log snapshots). */
// jsonb, not a row array: the column list of `EmployeeRow` takes one SQL value.
// Qualified by hand: interpolated columns render unqualified, and `id` would
// bind to `tenant_contacts`.
export const employeeContacts: SQL<EmployeeContact[]> = sql<EmployeeContact[]>`coalesce((
	select jsonb_agg(jsonb_build_object(
		'tenant_id', "tc"."tenant_id",
		'contact_role_id', "tc"."contact_role_id"
	) order by "tc"."tenant_id", "tc"."contact_role_id" nulls first)
	from ${tenant_contacts} as "tc"
	where "tc"."employee_id" = ${employees}."id"
), '[]'::jsonb)`

/** Contact roles must lie in the employee's tenants (`tenantIds`); their roles must exist. */
export function checkEmployeeContacts(
	contacts: readonly EmployeeContact[],
	tenantIds: readonly number[],
): Promise<Result<undefined, Error>> {
	if (contacts.some((c) => !tenantIds.includes(c.tenant_id))) {
		return Promise.resolve(
			Result.err(new ConflictError("Contact roles must be in the employee's tenants")),
		)
	}
	return allIdsExist(
		contact_roles,
		contact_roles.id,
		contacts.flatMap((c) => (c.contact_role_id === null ? [] : [c.contact_role_id])),
		'Contact role not found',
	)
}

/** Removes the contact roles of an employee (caller runs it in a transaction). */
export async function clearEmployeeContacts(employeeId: number): Promise<void> {
	await getDb().delete(tenant_contacts).where(eq(tenant_contacts.employee_id, employeeId))
}

/** Adds contact roles of an employee, after {@link clearEmployeeContacts} and its memberships. */
export async function insertEmployeeContacts(
	employeeId: number,
	contacts: readonly EmployeeContact[],
): Promise<void> {
	if (contacts.length > 0) {
		await getDb()
			.insert(tenant_contacts)
			.values(contacts.map((c) => ({ employee_id: employeeId, ...c })))
	}
}

/** Where an employee is a contact person: tenant and role, by tenant name. */
export interface EmployeeContactRoleJson {
	tenant_id: number
	tenant_name: string
	contact_role_id: number | null
	contact_role_name: string | null
}

/** Contact roles of an employee, in the tenants of `scope` (`undefined` = all). */
export async function listEmployeeContactRoles(
	employeeId: number,
	scope?: readonly number[],
): Promise<EmployeeContactRoleJson[]> {
	return await getDb()
		.select({
			tenant_id: tenant_contacts.tenant_id,
			tenant_name: tenants.name,
			contact_role_id: tenant_contacts.contact_role_id,
			contact_role_name: contact_roles.name,
		})
		.from(tenant_contacts)
		.innerJoin(tenants, eq(tenants.id, tenant_contacts.tenant_id))
		.leftJoin(contact_roles, eq(contact_roles.id, tenant_contacts.contact_role_id))
		.where(
			and(
				eq(tenant_contacts.employee_id, employeeId),
				scopeCondition(tenant_contacts.tenant_id, scope),
			),
		)
		.orderBy(
			asc(tenants.name),
			sql`${contact_roles.name} asc nulls last`,
			asc(tenant_contacts.id),
		)
}
