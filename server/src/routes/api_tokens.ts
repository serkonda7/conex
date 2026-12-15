import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { type Context, Hono } from 'hono'
import {
	ApiTokenCreateSchema,
	type ApiTokenJson,
	ApiTokenListQuerySchema,
	EntityParamsSchema,
} from 'shared/src/schemas'
import { requestUser } from '../authz'
import {
	apiTokenAuditDetail,
	createApiToken,
	deleteApiToken,
	listApiTokens,
} from '../db/api_tokens'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { auditRequest } from '../util/audit'
import { sendCreated, sendResult } from '../util/result_response'
import { listQueryParams } from './crud'

async function auditApiToken(
	c: Context,
	event: 'api_token.create' | 'api_token.delete',
	token: ApiTokenJson,
): Promise<void> {
	const actor = requestUser(c)
	await auditRequest(c, {
		event,
		username: actor.username,
		user_id: actor.id,
		detail: await apiTokenAuditDetail(token),
	})
}

/**
 * API token management (`users.manage`): tokens for external systems calling
 * `/external/…`. The secret is returned once, by the create call; tokens are
 * not edited, only deleted (revoked) and replaced. Creating and deleting are
 * audited.
 */
export const apiTokensApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('users.manage'))
	.get('/', vValidator('query', ApiTokenListQuerySchema, onValidationError), async (c) =>
		c.json(await listApiTokens(listQueryParams(c.req.valid('query')))),
	)
	.post('/', vValidator('json', ApiTokenCreateSchema, onValidationError), async (c) => {
		const res = await createApiToken(c.req.valid('json'), requestUser(c).username)
		if (Result.isOk(res)) {
			const { token: _secret, ...token } = res.value
			await auditApiToken(c, 'api_token.create', token)
		}
		return sendCreated(c, res)
	})
	.delete('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const res = await deleteApiToken(c.req.valid('param').id)
		if (Result.isOk(res)) {
			await auditApiToken(c, 'api_token.delete', res.value)
		}
		return sendResult(c, res)
	})
