import { every } from 'hono/combine'
import { getConfig } from '../config'
import { requireGlobalPermissionMiddleware, requirePermissionMiddleware } from './permissions'
import { user_rate_limit } from './rate_limit'

const DEFAULT_LIMITS = { maxRequests: 30, windowSeconds: 300 }

/**
 * Per-user limit on model calls (`[ai.rateLimit]`). One instance, so every
 * route that generates draws on the same budget; mount after `authMiddleware`.
 */
export const ai_rate_limit = user_rate_limit(() => getConfig().ai?.rateLimit ?? DEFAULT_LIMITS)

/**
 * Guard of the catalog `ai-update/generate` routes: global `edit` (the
 * proposal is applied catalog-wide), `ai.use` and the shared rate limit.
 */
export const ai_update_guard = every(
	requireGlobalPermissionMiddleware('edit'),
	requirePermissionMiddleware('ai.use'),
	ai_rate_limit,
)
