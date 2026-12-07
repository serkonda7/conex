import { getConfig } from '../config'
import { user_rate_limit } from './rate_limit'

const DEFAULT_LIMITS = { maxRequests: 30, windowSeconds: 300 }

/**
 * Per-user limit on model calls (`[ai.rateLimit]`). One instance, so every
 * route that generates draws on the same budget; mount after `authMiddleware`.
 */
export const ai_rate_limit = user_rate_limit(() => getConfig().ai?.rateLimit ?? DEFAULT_LIMITS)
