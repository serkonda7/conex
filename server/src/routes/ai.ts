import { Result } from 'better-result'
import { Hono } from 'hono'
import type { AiStatusJson } from 'shared/src/schemas'
import { getAiProvider } from '../ai/provider'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'

/** Whether the server's AI can be offered (`ai.use`). */
export const aiApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('ai.use'))
	.get('/status', async (c) => {
		const provider = await getAiProvider()
		const status: AiStatusJson = Result.isOk(provider)
			? { enabled: true, model: provider.value.model }
			: { enabled: false, model: null }
		return c.json(status)
	})
