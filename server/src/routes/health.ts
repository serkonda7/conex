import { Hono } from 'hono'
import type { HealthDetailsJson } from 'shared/src/schemas'
import { databaseHealth } from '../db/health'
import { authMiddleware } from '../middleware/auth'
import { requireGlobalPermissionMiddleware } from '../middleware/permissions'
import { profilingSnapshot } from '../util/profiling'

const VERSION = '0.1.0'

/**
 * `/health` stays public and minimal (load balancers, plugins and the e2e
 * setup poll it); `/health/details` adds basic profiling for global
 * `settings.manage` holders, like the global settings.
 */
export const healthApp = new Hono()
	.get('/', (c) => c.json({ status: 'ok' as const, version: VERSION }))
	.get(
		'/details',
		authMiddleware,
		requireGlobalPermissionMiddleware('settings.manage'),
		async (c) => {
			const [profile, database] = await Promise.all([profilingSnapshot(), databaseHealth()])
			const body: HealthDetailsJson = { status: 'ok', version: VERSION, ...profile, database }
			return c.json(body)
		},
	)
