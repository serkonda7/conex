import { Result } from 'better-result'
import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import { employees, tenant_contacts, tenants } from '../schema'
import { getDb } from './connection'
import { ConflictError } from './errors'
import { scopeCondition } from './list'

// ---------------------------------------------------------------------------
// Contact persons of tenants
// ---------------------------------------------------------------------------

/** A contact person with what the tenant page shows of the employee. */
export interface TenantContactPersonJson {
	employee_id: number
	employee_name: string
	active: boolean
	title: string | null
	emails: (typeof employees.$inferSelect)['emails']
	phones: (typeof employees.$inferSelect)['phones']
}

/** Contact persons of a tenant with the employee's contact details, by name. */
export async function tenantContactPersonsOf(tenantId: number): Promise<TenantContactPersonJson[]> {
	return await getDb()
		.select({
			employee_id: tenant_contacts.employee_id,
			employee_name: employees.name,
			active: employees.active,
			title: employees.title,
			emails: employees.emails,
			phones: employees.phones,
		})
		.from(tenant_contacts)
		.innerJoin(employees, eq(employees.id, tenant_contacts.employee_id))
		.where(eq(tenant_contacts.tenant_id, tenantId))
		.orderBy(asc(employees.name), asc(tenant_contacts.id))
}

/** Tenants the selected employee is a contact person of, ascending (change-log snapshots). */
// Qualified by hand: interpolated columns render unqualified, and `id` would
// bind to `tenant_contacts`.
export const employeeContactTenantIds: SQL<number[]> = sql<number[]>`coalesce((
	select jsonb_agg("tc"."tenant_id" order by "tc"."tenant_id")
	from ${tenant_contacts} as "tc"
	where "tc"."employee_id" = ${employees}."id"
), '[]'::jsonb)`

/** Contact tenants must be tenants of the employee (`tenantIds`). */
export function checkEmployeeContacts(
	contactTenantIds: readonly number[],
	tenantIds: readonly number[],
): Result<undefined, Error> {
	return contactTenantIds.every((id) => tenantIds.includes(id))
		? Result.ok(undefined)
		: Result.err(new ConflictError("Contact persons must be in the employee's tenants"))
}

/** Removes the contact tenants of an employee (caller runs it in a transaction). */
export async function clearEmployeeContacts(employeeId: number): Promise<void> {
	await getDb().delete(tenant_contacts).where(eq(tenant_contacts.employee_id, employeeId))
}

/** Adds contact tenants of an employee, after {@link clearEmployeeContacts} and its memberships. */
export async function insertEmployeeContacts(
	employeeId: number,
	contactTenantIds: readonly number[],
): Promise<void> {
	if (contactTenantIds.length > 0) {
		await getDb()
			.insert(tenant_contacts)
			.values(contactTenantIds.map((tenant_id) => ({ employee_id: employeeId, tenant_id })))
	}
}

/** A tenant an employee is a contact person of. */
export interface EmployeeContactTenantJson {
	tenant_id: number
	tenant_name: string
}

/** Tenants an employee is a contact person of, in `scope` (`undefined` = all), by name. */
export async function listEmployeeContactTenants(
	employeeId: number,
	scope?: readonly number[],
): Promise<EmployeeContactTenantJson[]> {
	return await getDb()
		.select({ tenant_id: tenant_contacts.tenant_id, tenant_name: tenants.name })
		.from(tenant_contacts)
		.innerJoin(tenants, eq(tenants.id, tenant_contacts.tenant_id))
		.where(
			and(
				eq(tenant_contacts.employee_id, employeeId),
				scopeCondition(tenant_contacts.tenant_id, scope),
			),
		)
		.orderBy(asc(tenants.name), asc(tenant_contacts.tenant_id))
}
