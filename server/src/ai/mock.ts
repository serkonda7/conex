import { Result } from 'better-result'
import type { AiModel, AiProvider, AiReply, AiRequest } from './provider'

/**
 * Canned replies for `[integrations] mode = "mock"` (development, e2e):
 * contacts nobody and costs nothing. A prompt with a fenced YAML or JSON
 * block gets that block back unchanged (a task that "changes nothing"), any
 * other one is echoed.
 */
export const mockProvider: AiProvider = {
	model: 'mock',
	generate(req: AiRequest): Promise<Result<AiReply, Error>> {
		const block = /^```(?:yaml|json)\n[\s\S]*?\n```$/m.exec(req.prompt)?.[0]
		return Promise.resolve(
			Result.ok({
				text:
					block ??
					`Mock reply (integrations are mocked). You wrote:\n\n> ${req.prompt.slice(0, 500).replaceAll('\n', '\n> ')}`,
				model: 'mock',
				truncated: false,
				sources: [],
			}),
		)
	},
}

/** Free models of the mock mode, so the settings page works without opencode. */
export const MOCK_MODELS: AiModel[] = [
	{ id: 'big-pickle', name: 'Big Pickle', variants: [] },
	{
		id: 'deepseek-v4.1-flash-free',
		name: 'DeepSeek V4.1 Flash Free',
		variants: ['low', 'high', 'max'],
	},
	{ id: 'hy4-flash-free', name: 'Hy4 Flash Free', variants: [] },
]
