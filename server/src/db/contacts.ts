import { Result } from 'better-result'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type {
	ContactRoleCreate,
	ContactRoleUpdate,
	TenantContact,
	TenantContactJson,
} from 'shared/src/schemas'
import { contact_roles, employees, tenant_contacts, tenants } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { checkEmployeeAssignments } from './employees'
import { DuplicateError, NotFoundError } from './errors'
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
			'Contact role is still assigned to contact persons; remove it from the tenants first',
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
export interface TenantContactPersonJson extends TenantContactJson {
	active: boolean
	title: string | null
	emails: (typeof employees.$inferSelect)['emails']
	phones: (typeof employees.$inferSelect)['phones']
}

/** Contact persons of a tenant in display order, with names (changelog snapshots). */
export async function tenantContactsOf(tenantId: number): Promise<TenantContactJson[]> {
	return (await tenantContactPersonsOf(tenantId)).map((c) => ({
		employee_id: c.employee_id,
		employee_name: c.employee_name,
		contact_role_id: c.contact_role_id,
		contact_role_name: c.contact_role_name,
	}))
}

/** Contact persons of a tenant in display order, with the employee's contact details. */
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
		.orderBy(asc(tenant_contacts.position), asc(tenant_contacts.id))
}

/** Contact persons must be employees of the tenant; their roles must exist. */
export async function checkTenantContacts(
	contacts: readonly TenantContact[] | undefined,
	tenantId: number,
): Promise<Result<undefined, Error>> {
	if (contacts === undefined || contacts.length === 0) {
		return Result.ok(undefined)
	}
	const members = await checkEmployeeAssignments(
		contacts.map((c) => c.employee_id),
		tenantId,
	)
	if (Result.isError(members)) {
		return members
	}
	return await checkContactRoles(contacts)
}

/**
 * Like {@link checkTenantContacts}, for a tenant about to be created in group
 * `groupId`: its only members are the employees covering that whole group.
 */
export async function checkNewTenantContacts(
	contacts: readonly TenantContact[],
	groupId: number | null,
): Promise<Result<undefined, Error>> {
	if (contacts.length === 0) {
		return Result.ok(undefined)
	}
	const ids = [...new Set(contacts.map((c) => c.employee_id))]
	const members =
		groupId === null
			? []
			: await getDb()
					.select({ id: employees.id })
					.from(employees)
					.innerJoin(tenants, eq(tenants.id, employees.tenant_id))
					.where(
						and(
							inArray(employees.id, ids),
							eq(employees.whole_group, true),
							eq(tenants.tenant_group_id, groupId),
						),
					)
	if (members.length !== ids.length) {
		return Result.err(new NotFoundError('Employee not found in this tenant'))
	}
	return await checkContactRoles(contacts)
}

function checkContactRoles(contacts: readonly TenantContact[]): Promise<Result<undefined, Error>> {
	return allIdsExist(
		contact_roles,
		contact_roles.id,
		contacts.flatMap((c) => (c.contact_role_id === null ? [] : [c.contact_role_id])),
		'Contact role not found',
	)
}

/** Replaces the contact persons of a tenant (caller runs it in a transaction). */
export async function writeTenantContacts(
	tenantId: number,
	contacts: readonly TenantContact[],
): Promise<void> {
	await getDb().delete(tenant_contacts).where(eq(tenant_contacts.tenant_id, tenantId))
	if (contacts.length > 0) {
		await getDb()
			.insert(tenant_contacts)
			.values(contacts.map((c, position) => ({ tenant_id: tenantId, ...c, position })))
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
		.orderBy(asc(tenants.name), asc(tenant_contacts.position))
}
