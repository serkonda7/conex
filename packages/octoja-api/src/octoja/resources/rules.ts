import type { Client } from '../../generated/client/types.gen'
import { postRulesPreviewClauseMatches, postRulesPreviewDevices } from '../../generated/sdk.gen'
import type {
	PostRulesPreviewClauseMatchesData,
	PostRulesPreviewClauseMatchesResponse,
	PostRulesPreviewDevicesData,
	PostRulesPreviewDevicesResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type PreviewClauseMatchesBody = PostRulesPreviewClauseMatchesData['body']
export type PreviewMatchingDevicesBody = PostRulesPreviewDevicesData['body']

/**
 * Rules: previews for clause matches and matching devices.
 */
export function createRulesResource(client: Client) {
	return {
		/**
		 * Preview which assets match a rule's clauses.
		 */
		async previewClauseMatches(
			body: PreviewClauseMatchesBody,
		): Promise<OctojaResult<PostRulesPreviewClauseMatchesResponse>> {
			return toResult(
				postRulesPreviewClauseMatches({ body, client }),
				'octoja.rules.previewClauseMatches',
			)
		},
		/**
		 * Preview devices matching the given criteria.
		 */
		async previewDevices(
			body: PreviewMatchingDevicesBody,
		): Promise<OctojaResult<PostRulesPreviewDevicesResponse>> {
			return toResult(
				postRulesPreviewDevices({ body, client }),
				'octoja.rules.previewDevices',
			)
		},
	}
}

export type RulesResource = ReturnType<typeof createRulesResource>
