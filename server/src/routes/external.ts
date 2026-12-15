import { vValidator } from '@hono/valibot-validator'
import { Hono } from 'hono'
import { ChangeProposalSchema } from 'shared/src/schemas'
import { proposeChange } from '../db/notifications'
import { apiTokenMiddleware } from '../middleware/api_token'
import { ip_rate_limit } from '../middleware/rate_limit'
import { onValidationError } from '../middleware/validation'
import { sendCreated } from '../util/result_response'

/**
 * External API for other systems, authenticated by API token (managed under
 * users and roles) instead of a session.
 *
 * `POST /proposals`: proposes changes to a device or employee. Nothing is
 * applied; the proposal becomes a `change_proposed` notification for users
 * with `edit` on the object's tenant. A token limited to a tenant can only
 * reach that tenant's objects (others answer 404).
 */
export const externalApp = new Hono()
	.use(ip_rate_limit(120, 60))
	.use(apiTokenMiddleware)
	.post('/proposals', vValidator('json', ChangeProposalSchema, onValidationError), async (c) => {
		const token = c.get('apiToken')
		return sendCreated(c, await proposeChange(token, c.req.valid('json')))
	})
