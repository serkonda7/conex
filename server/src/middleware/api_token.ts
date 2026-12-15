import { createMiddleware } from 'hono/factory'
import { type ApiTokenIdentity, authenticateApiToken } from '../db/api_tokens'
import { jsonError } from '../util/http'

/**
 * External API auth: `Authorization: Bearer <API token>` (see
 * `db/api_tokens.ts`). Sets `apiToken`; no session, no user.
 */
export const apiTokenMiddleware = createMiddleware<{
	Variables: { apiToken: ApiTokenIdentity }
}>(async (c, next) => {
	const header = c.req.header('Authorization') ?? ''
	const match = /^Bearer\s+(\S+)$/i.exec(header)
	const token = match?.[1] ? await authenticateApiToken(match[1]) : null
	if (!token) {
		return jsonError(c, 'Unauthorized', 401, { 'WWW-Authenticate': 'Bearer' })
	}
	c.set('apiToken', token)
	await next()
})
