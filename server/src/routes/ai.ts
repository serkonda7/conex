import { Hono } from 'hono'
import { getAiStatus } from '../ai/provider'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'

/** Whether the server's AI can be offered and what users may pick (`ai.use`). */
export const aiApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('ai.use'))
	.get('/status', async (c) => c.json(await getAiStatus()))
