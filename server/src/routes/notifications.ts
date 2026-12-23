import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import type { Context } from 'hono'
import { Hono } from 'hono'
import {
	EntityParamsSchema,
	type NotificationCountJson,
	NotificationListQuerySchema,
	type NotificationStateResultJson,
	NotificationStateUpdateSchema,
} from 'shared/src/schemas'
import { checkListTenantParam, listTenantScope, requestScope, requestUser } from '../authz'
import {
	countOpenNotifications,
	getNotification,
	listNotifications,
	type NotificationViewer,
	setNotificationState,
} from '../db/notifications'
import { authMiddleware } from '../middleware/auth'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { listQueryParams } from './crud'

function viewerOf(c: Context): NotificationViewer {
	return { permissions: requestUser(c).permissions, scopeTenantIds: requestScope(c) }
}

/**
 * Notification queue: results of background actions to verify. No
 * permission of its own: each notification names the permission it needs,
 * and tenant-scoped users see their tenants' only. Anyone who sees one may
 * mark it done or reopen it. Written by the producers (`db/notifications.ts`).
 */
export const notificationsApp = new Hono()
	.use(authMiddleware)
	.get('/', vValidator('query', NotificationListQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		for (const tenant of query.tenant ?? []) {
			const denied = checkListTenantParam(c, tenant)
			if (denied) {
				return denied
			}
		}
		const scope = await listTenantScope(c, undefined, query.tenant_group)
		if (scope instanceof Response) {
			return scope
		}
		return sendResult(
			c,
			await listNotifications(viewerOf(c), {
				...listQueryParams(query),
				state: query.state,
				kind: query.kind,
				tenants: query.tenant,
				...scope,
			}),
		)
	})
	.get('/count', async (c) =>
		c.json<NotificationCountJson>({ open: await countOpenNotifications(viewerOf(c)) }),
	)
	.post(
		'/state',
		vValidator('json', NotificationStateUpdateSchema, onValidationError),
		async (c) => {
			const { ids, state } = c.req.valid('json')
			const user = requestUser(c)
			const updated = await setNotificationState(viewerOf(c), user, ids, state)
			if (Result.isError(updated)) {
				return sendResult(c, updated)
			}
			return c.json<NotificationStateResultJson>({ updated: updated.value })
		},
	)
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) =>
		sendResult(c, await getNotification(viewerOf(c), c.req.valid('param').id)),
	)
