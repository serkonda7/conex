import { Result } from 'better-result'
import type { AiModelJson, AiSourceJson } from 'shared/src/schemas'
import { type AppConfig, getConfig } from '../config'
import { ServiceUnavailableError } from '../db/errors'
import { getGlobalSettings } from '../db/global_settings'
import { createClaudeProvider, listClaudeModels } from './claude'
import { MOCK_MODELS, mockProvider } from './mock'

/** One stateless generation with web research: a single user prompt. */
export interface AiRequest {
	system: string
	prompt: string
}

export interface AiReply {
	text: string
	/** Model that answered (may differ from the configured one after a fallback). */
	model: string
	/** Cut off at the output token limit. */
	truncated: boolean
	/** Web pages the reply rests on. */
	sources: AiSource[]
}

/** One web page of a researched reply (`AiSourceJson`). */
export type AiSource = AiSourceJson

/**
 * A backend that answers a prompt (Claude, or the mock).
 * Errors: `ExternalServiceError` (502) for provider failures,
 * `ValidationError` (422) when the model declines the request.
 */
export interface AiProvider {
	/** Configured model. */
	readonly model: string
	generate(req: AiRequest, signal?: AbortSignal): Promise<Result<AiReply, Error>>
}

/** One model a provider offers (`AiModelJson`). */
export type AiModel = AiModelJson

type AiConfig = NonNullable<AppConfig['ai']>

// Clients are built once per loaded config and model (tests swap the config object).
let cache: { config: AppConfig; model: string; provider: AiProvider } | null = null

/**
 * `[ai]` of the server config, unless no provider may be contacted: errs
 * with `ServiceUnavailableError` (503) when `[ai]` is missing or
 * `[integrations] mode = "offline"` (prompts can carry customer data, so
 * the safety switch covers them too). `mock` signals the mock mode.
 */
function aiConfig(): Result<AiConfig | 'mock', Error> {
	const config = getConfig()
	if (!config.ai) {
		return Result.err(
			new ServiceUnavailableError('The AI is not configured ([ai] in the server config)'),
		)
	}
	const mode = config.integrations.mode
	if (mode === 'offline') {
		return Result.err(
			new ServiceUnavailableError(
				'The AI provider is not contacted: integrations are offline ([integrations] mode)',
			),
		)
	}
	return Result.ok(mode === 'mock' ? 'mock' : config.ai)
}

/**
 * The configured provider with the default model of the global settings
 * (`/global-settings`), else the one of the server config. Errors as in
 * {@link aiConfig}; `mock` mode answers with canned replies instead of
 * contacting anyone.
 */
export async function getAiProvider(): Promise<Result<AiProvider, Error>> {
	const ai = aiConfig()
	if (Result.isError(ai)) {
		return ai
	}
	if (ai.value === 'mock') {
		return Result.ok(mockProvider)
	}
	const settings = await getGlobalSettings()
	if (Result.isError(settings)) {
		return settings
	}
	const { claude } = ai.value
	const model = settings.value.ai_claude_model ?? claude.model

	const config = getConfig()
	if (cache?.config === config && cache.model === model) {
		return Result.ok(cache.provider)
	}
	const created = createClaudeProvider({ ...claude, model })
	if (Result.isOk(created)) {
		cache = { config, model, provider: created.value }
	}
	return created
}

/**
 * Models the credentials of the server config can use, for picking the
 * default model; errors as in {@link aiConfig}.
 */
export async function listAiModels(): Promise<Result<AiModel[], Error>> {
	const ai = aiConfig()
	if (Result.isError(ai)) {
		return ai
	}
	if (ai.value === 'mock') {
		return Result.ok(MOCK_MODELS)
	}
	return listClaudeModels(ai.value.claude)
}
