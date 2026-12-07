import { Result } from 'better-result'
import type { AiModel, AiProvider, AiReply, AiRequest } from './provider'

/**
 * Canned replies for `[integrations] mode = "mock"` (development, e2e):
 * contacts nobody and costs nothing. A last user message with a fenced YAML
 * or JSON block gets that block back unchanged (a structured task that
 * "changes nothing"), any other one is echoed.
 */
export const mockProvider: AiProvider = {
	id: 'mock',
	model: 'mock',
	web: false,
	generate(req: AiRequest): Promise<Result<AiReply, Error>> {
		const last = req.messages.at(-1)?.text ?? ''
		const block = /^```(?:yaml|json)\n[\s\S]*?\n```$/m.exec(last)?.[0]
		return Promise.resolve(
			Result.ok({
				text:
					block ??
					`Mock reply (integrations are mocked). You wrote:\n\n> ${last.slice(0, 500).replaceAll('\n', '\n> ')}`,
				model: 'mock',
				truncated: false,
				sources: [],
			}),
		)
	},
}

/** Model lists of the mock mode, so the settings page works without a provider. */
export const MOCK_MODELS: Record<'claude' | 'opencode', AiModel[]> = {
	claude: [
		{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
		{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
		{ id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
	],
	opencode: [
		{ id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5' },
		{ id: 'anthropic/claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
	],
}
