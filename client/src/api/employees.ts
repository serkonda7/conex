/**
 * Employees API wrappers: typed calls for the contact persons of tenants
 * over the hono RPC client. Errors surface as `Result.err` with the server's
 * `{ error }` message.
 */
import type { Result } from 'better-result'
import type { EmployeeRow } from 'server/src/db/employees'
import type {
	DeviceServiceJson,
	EmployeeCreate,
	EmployeeListQuery,
	EmployeeUpdate,
	Page,
} from 'shared/src/types'
import {
	by_id,
	client,
	failed,
	fetch_all_pages,
	getPage,
	paging,
	to_query,
	to_result,
} from './client'

export type { EmployeeRow }

/** An employee with the desks it sits at (`{id, name}`, in the requester's scope). */
export type EmployeeDetail = EmployeeRow & { desks: { id: number; name: string }[] }

export type EmployeeSort = EmployeeListQuery['sort']

export async function fetch_employees(
	filters?: Partial<EmployeeListQuery>,
): Promise<Result<Page<EmployeeRow>, Error>> {
	return getPage<EmployeeRow>(
		client.employees.$get({
			query: to_query({
				...paging(filters),
				tenant: filters?.tenant,
				tenant_group: filters?.tenant_group,
				active: filters?.active,
				sort: filters?.sort ?? 'last_name',
				order: filters?.order ?? 'asc',
			}),
		}),
		failed.list('noun.employee'),
	)
}

export async function fetch_employee(id: number): Promise<Result<EmployeeDetail, Error>> {
	const res = await client.employees[':id'].$get(by_id(id))
	return to_result<EmployeeDetail>(res, failed.load('noun.employee'))
}

/** Managed bundles whose rules match an employee and its primary tenant's SLA for them. */
export async function fetch_employee_service(
	id: number,
): Promise<Result<DeviceServiceJson, Error>> {
	const res = await client.employees[':id'].service.$get(by_id(id))
	return to_result<DeviceServiceJson>(res, failed.load('noun.serviceLevel'))
}

/** Complete contact options, including tenants with more than one page of employees. */
export async function fetch_all_employees(
	filters?: Partial<EmployeeListQuery>,
): Promise<Result<EmployeeRow[], Error>> {
	return fetch_all_pages((page) => fetch_employees({ ...filters, ...page }))
}

/** Titles in use, most used first, as suggestions for the title field. */
export async function fetch_employee_titles(): Promise<Result<string[], Error>> {
	const res = await client.employees.titles.$get()
	return to_result<string[]>(res, failed.list('noun.employee'))
}

export async function create_employee(input: EmployeeCreate): Promise<Result<EmployeeRow, Error>> {
	const res = await client.employees.$post({ json: input })
	return to_result<EmployeeRow>(res, failed.create('noun.employee'))
}

export async function update_employee(
	id: number,
	patch: EmployeeUpdate,
): Promise<Result<EmployeeRow, Error>> {
	const res = await client.employees[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<EmployeeRow>(res, failed.update('noun.employee'))
}

export async function delete_employee(id: number): Promise<Result<unknown, Error>> {
	const res = await client.employees[':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.employee'))
}
