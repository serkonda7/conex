/**
 * Users API wrappers: account management (`users.manage`) over the hono RPC
 * client. Errors surface as `Result.err` with the server's `{ error }`
 * message.
 */
import type { Result } from 'better-result'
import type { Page, UserCreate, UserJson, UserListQuery, UserUpdate } from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type { UserJson }

export type UserSort = UserListQuery['sort']

export async function fetch_users(
	filters?: Partial<UserListQuery>,
): Promise<Result<Page<UserJson>, Error>> {
	return getPage<UserJson>(
		filters,
		(paged) =>
			client.users.$get({
				query: to_query({
					...paged,
					role: filters?.role,
					tenant: filters?.tenant,
					employee: filters?.employee,
					sort: filters?.sort ?? 'username',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.user'),
	)
}

export async function fetch_user(id: number): Promise<Result<UserJson, Error>> {
	const res = await client.users[':id'].$get(by_id(id))
	return to_result<UserJson>(res, failed.load('noun.user'))
}

export async function create_user(input: UserCreate): Promise<Result<UserJson, Error>> {
	const res = await client.users.$post({ json: input })
	return to_result<UserJson>(res, failed.create('noun.user'))
}

export async function update_user(id: number, patch: UserUpdate): Promise<Result<UserJson, Error>> {
	const res = await client.users[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<UserJson>(res, failed.update('noun.user'))
}

export async function delete_user(id: number): Promise<Result<unknown, Error>> {
	const res = await client.users[':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.user'))
}
