import type { Client } from '../../generated/client/types.gen'
import { getApiV1Tags, postApiV1TagsAssignment } from '../../generated/sdk.gen'
import type {
	GetApiV1TagsResponse,
	PostApiV1TagsAssignmentData,
	PostApiV1TagsAssignmentResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

export type TagAssignmentBody = PostApiV1TagsAssignmentData['body']

/**
 * Tags (`/api/v1/tags`): list tags and assign them to entities such as
 * tickets. Requires a technician or freelancer login.
 */
export function createTagsResource(client: Client) {
	return {
		/**
		 * List all tags.
		 */
		async list(): Promise<TanssResult<GetApiV1TagsResponse>> {
			return toResult(getApiV1Tags({ client }), 'tanss.tags.list')
		},
		/**
		 * Assign the tag `tagId` to the entity identified by `linkTypeId` /
		 * `linkId`. The caller needs access to that entity.
		 */
		async assign(
			body: TagAssignmentBody,
		): Promise<TanssResult<PostApiV1TagsAssignmentResponse>> {
			return toResult(postApiV1TagsAssignment({ body, client }), 'tanss.tags.assign')
		},
	}
}

export type TagsResource = ReturnType<typeof createTagsResource>
