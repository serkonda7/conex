import type { Client } from '../../generated/client/types.gen'
import {
	deleteGroupsById,
	getGroups,
	getGroupsById,
	postGroups,
	postGroupsById,
} from '../../generated/sdk.gen'
import type {
	GetGroupsByIdResponse,
	GetGroupsData,
	GetGroupsResponse,
	PostGroupsByIdData,
	PostGroupsByIdResponse,
	PostGroupsData,
	PostGroupsResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateGroupBody = PostGroupsData['body']
export type GroupsListQuery = GetGroupsData['query']
export type UpdateGroupBody = PostGroupsByIdData['body']

/**
 * Groups: CRUD for asset/user groups.
 */
export function createGroupsResource(client: Client) {
	return {
		/**
		 * Create a new group.
		 */
		async create(body: CreateGroupBody): Promise<OctojaResult<PostGroupsResponse>> {
			return toResult(postGroups({ body, client }), 'octoja.groups.create')
		},
		/**
		 * List groups, optionally filtered by a `search` term.
		 */
		async list(query?: GroupsListQuery): Promise<OctojaResult<GetGroupsResponse>> {
			return toResult(getGroups({ query, client }), 'octoja.groups.list')
		},
		/**
		 * Delete the group identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(deleteGroupsById({ path: { id }, client }), 'octoja.groups.remove')
		},
		/**
		 * Read the group identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetGroupsByIdResponse>> {
			return toResult(getGroupsById({ path: { id }, client }), 'octoja.groups.get')
		},
		/**
		 * Update the group identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateGroupBody,
		): Promise<OctojaResult<PostGroupsByIdResponse>> {
			return toResult(postGroupsById({ path: { id }, body, client }), 'octoja.groups.update')
		},
	}
}

export type GroupsResource = ReturnType<typeof createGroupsResource>
