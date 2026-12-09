/**
 * Contact role API wrappers: typed calls for the roles of tenant contact
 * persons over the hono RPC client. Errors surface as `Result.err` with the
 * server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { ContactRoleRow } from 'server/src/db/contacts'
import type {
	ContactRoleCreate,
	ContactRoleListQuery,
	ContactRoleUpdate,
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

export type { ContactRoleRow }

export type ContactRoleSort = ContactRoleListQuery['sort']

export async function fetch_contact_roles(
	filters?: Partial<ContactRoleListQuery>,
): Promise<Result<Page<ContactRoleRow>, Error>> {
	return getPage<ContactRoleRow>(
		client['contact-roles'].$get({
			query: to_query({
				...paging(filters),
				sort: filters?.sort ?? 'name',
				order: filters?.order ?? 'asc',
			}),
		}),
		failed.list('noun.contactRole'),
	)
}

/** Every contact role, by name. */
export async function fetch_all_contact_roles(): Promise<Result<ContactRoleRow[], Error>> {
	return fetch_all_pages((page) => fetch_contact_roles(page))
}

export async function fetch_contact_role(id: number): Promise<Result<ContactRoleRow, Error>> {
	const res = await client['contact-roles'][':id'].$get(by_id(id))
	return to_result<ContactRoleRow>(res, failed.load('noun.contactRole'))
}

export async function create_contact_role(
	input: ContactRoleCreate,
): Promise<Result<ContactRoleRow, Error>> {
	const res = await client['contact-roles'].$post({ json: input })
	return to_result<ContactRoleRow>(res, failed.create('noun.contactRole'))
}

export async function update_contact_role(
	id: number,
	patch: ContactRoleUpdate,
): Promise<Result<ContactRoleRow, Error>> {
	const res = await client['contact-roles'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<ContactRoleRow>(res, failed.update('noun.contactRole'))
}

export async function delete_contact_role(id: number): Promise<Result<unknown, Error>> {
	const res = await client['contact-roles'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.contactRole'))
}
