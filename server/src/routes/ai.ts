import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { Hono } from 'hono'
import { type AiChatReplyJson, AiChatSchema, type AiStatusJson } from 'shared/src/schemas'
import { ASSISTANT_SYSTEM_PROMPT } from '../ai/prompt'
import { getAiProvider } from '../ai/provider'
import { getConfig } from '../config'
import { ai_rate_limit } from '../middleware/ai_rate_limit'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { allowSlowResponse } from '../util/slow_response'

/**
 * In-app AI assistant (`ai.use`). Stateless: the client sends the whole
 * conversation each turn; nothing is stored.
 */
export const aiApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('ai.use'))
	.get('/status', async (c) => {
		const provider = await getAiProvider()
		const status: AiStatusJson = Result.isOk(provider)
			? {
					enabled: true,
					provider: provider.value.id,
					model: provider.value.model,
					web: provider.value.web,
				}
			: {
					enabled: false,
					provider: getConfig().ai?.provider ?? null,
					model: null,
					web: false,
				}
		return c.json(status)
	})
	.post(
		'/chat',
		ai_rate_limit,
		vValidator('json', AiChatSchema, onValidationError),
		async (c) => {
			const provider = await getAiProvider()
			if (Result.isError(provider)) {
				return sendResult(c, provider)
			}
			allowSlowResponse(c)
			const { id } = provider.value
			// Aborted with the request, so a closed tab stops the (billed) generation.
			const reply = await provider.value.generate(
				{ system: ASSISTANT_SYSTEM_PROMPT, messages: c.req.valid('json').messages },
				c.req.raw.signal,
			)
			return sendResult(
				c,
				reply.map(
					(r): AiChatReplyJson => ({
						text: r.text,
						provider: id,
						model: r.model,
						truncated: r.truncated,
					}),
				),
			)
		},
	)
