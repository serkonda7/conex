import type { Client } from '../../generated/client/types.gen'
import { getTags, getTagsRenamePreview, postTagsRename } from '../../generated/sdk.gen'
import type {
	GetTagsData,
	GetTagsRenamePreviewData,
	GetTagsRenamePreviewResponse,
	GetTagsResponse,
	PostTagsRenameData,
	PostTagsRenameResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type TagsRenamePreviewQuery = GetTagsRenamePreviewData['query']
export type TagsListQuery = GetTagsData['query']
export type RenameTagBody = PostTagsRenameData['body']

/**
 * Tags: listing tags by category and previewing/performing tag renames.
 */
export function createTagsResource(client: Client) {
	return {
		/**
		 * Preview the impact of renaming a tag.
		 */
		async renamePreview(
			query?: TagsRenamePreviewQuery,
		): Promise<OctojaResult<GetTagsRenamePreviewResponse>> {
			return toResult(getTagsRenamePreview({ query, client }), 'octoja.tags.renamePreview')
		},
		/**
		 * List tags, optionally filtered by `category`.
		 */
		async list(query?: TagsListQuery): Promise<OctojaResult<GetTagsResponse>> {
			return toResult(getTags({ query, client }), 'octoja.tags.list')
		},
		/**
		 * Rename a tag.
		 */
		async rename(body: RenameTagBody): Promise<OctojaResult<PostTagsRenameResponse>> {
			return toResult(postTagsRename({ body, client }), 'octoja.tags.rename')
		},
	}
}

export type TagsResource = ReturnType<typeof createTagsResource>
