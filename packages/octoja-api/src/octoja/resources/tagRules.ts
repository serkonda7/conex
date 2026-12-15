import type { Client } from '../../generated/client/types.gen'
import {
	deleteTagRulesById,
	getTagRules,
	getTagRulesById,
	postTagRules,
	postTagRulesById,
} from '../../generated/sdk.gen'
import type {
	GetTagRulesByIdResponse,
	GetTagRulesData,
	GetTagRulesResponse,
	PostTagRulesByIdData,
	PostTagRulesByIdResponse,
	PostTagRulesData,
	PostTagRulesResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type CreateTagRuleBody = PostTagRulesData['body']
export type TagRulesListQuery = GetTagRulesData['query']
export type UpdateTagRuleBody = PostTagRulesByIdData['body']

/**
 * Tag rules: CRUD for rules that assign tags automatically.
 */
export function createTagRulesResource(client: Client) {
	return {
		/**
		 * Create a new tag rule.
		 */
		async create(body: CreateTagRuleBody): Promise<OctojaResult<PostTagRulesResponse>> {
			return toResult(postTagRules({ body, client }), 'octoja.tagRules.create')
		},
		/**
		 * List tag rules, optionally filtered by a `search` term.
		 */
		async list(query?: TagRulesListQuery): Promise<OctojaResult<GetTagRulesResponse>> {
			return toResult(getTagRules({ query, client }), 'octoja.tagRules.list')
		},
		/**
		 * Delete the tag rule identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteTagRulesById({ path: { id }, client }),
				'octoja.tagRules.remove',
			)
		},
		/**
		 * Read the tag rule identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetTagRulesByIdResponse>> {
			return toResult(getTagRulesById({ path: { id }, client }), 'octoja.tagRules.get')
		},
		/**
		 * Update the tag rule identified by `id`.
		 */
		async update(
			id: string,
			body: UpdateTagRuleBody,
		): Promise<OctojaResult<PostTagRulesByIdResponse>> {
			return toResult(
				postTagRulesById({ path: { id }, body, client }),
				'octoja.tagRules.update',
			)
		},
	}
}

export type TagRulesResource = ReturnType<typeof createTagRulesResource>
