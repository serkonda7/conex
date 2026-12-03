import { vValidator } from '@hono/valibot-validator'
import { Hono } from 'hono'
import { OutletListQuerySchema } from 'shared/src/schemas'
import { listTenantScope } from '../authz'
import { listOutletPage } from '../db/devices'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { listQueryParams } from './crud'

/** Outlets: read-only list; outlets are edited on their patch panel. */
export const outletsApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get('/', vValidator('query', OutletListQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		const scope = await listTenantScope(c, query.tenant, query.tenant_group)
		if (scope instanceof Response) {
			return scope
		}
		return c.json(
			await listOutletPage({
				...listQueryParams(query),
				site: query.site,
				location: query.location,
				connected: query.connected,
				...scope,
			}),
		)
	})
