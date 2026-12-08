import { Result } from 'better-result'
import {
	AI_DEFAULT_MODEL,
	type AiChoiceJson,
	type AiEffort,
	type AiGenerate,
	type AiModelJson,
	type AiSourceJson,
	type AiStatusJson,
} from 'shared/src/schemas'
import { type AppConfig, getConfig } from '../config'
import { ServiceUnavailableError, ValidationError } from '../db/errors'
import { type GlobalSettings, getGlobalSettings } from '../db/global_settings'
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

// Clients are built once per loaded config, model and effort (tests swap the config object).
let cache: { config: AppConfig; key: string; provider: AiProvider } | null = null

/**
 * `[ai]` of the server config, unless no provider may be contacted: errs
 * with `ServiceUnavailableError` (503) when `[ai]` is missing or
 * `[integrations] mode = "offline"` (prompts can carry customer data, so
 * the safety switch covers them too). `mock`: answer with canned replies.
 */
function aiConfig(): Result<{ ai: AiConfig; mock: boolean }, Error> {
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
	return Result.ok({ ai: config.ai, mock: mode === 'mock' })
}

/** Defaults and user choices (`AiStatusJson`). */
interface AiChoices {
	model: string
	effort: AiEffort | null
	choices: AiChoiceJson[]
}

/** Defaults and choices of the global settings. */
function aiChoices(settings: GlobalSettings): AiChoices {
	return {
		model: settings.ai_claude_model ?? AI_DEFAULT_MODEL,
		effort: settings.ai_effort,
		choices: settings.ai_choices,
	}
}

/** `GET /ai/status`; disabled with nothing to pick under the errors of {@link aiConfig}. */
export async function getAiStatus(): Promise<AiStatusJson> {
	const disabled: AiStatusJson = {
		enabled: false,
		model: null,
		effort: null,
		choices: [],
	}
	const ai = aiConfig()
	if (Result.isError(ai)) {
		return disabled
	}
	const settings = await getGlobalSettings()
	return Result.isError(settings) ? disabled : { enabled: true, ...aiChoices(settings.value) }
}

/**
 * The configured provider with the user's `choice` of model and effort, else
 * the defaults of the global settings (`/global-settings`). Errors as in {@link aiConfig}; `ValidationError` (422) for a
 * choice the global settings do not offer. `mock` mode answers with canned
 * replies instead of contacting anyone.
 */
export async function getAiProvider(choice: AiGenerate = {}): Promise<Result<AiProvider, Error>> {
	const ai = aiConfig()
	if (Result.isError(ai)) {
		return ai
	}
	const settings = await getGlobalSettings()
	if (Result.isError(settings)) {
		return settings
	}
	// Checked in mock mode too, so the choices can be tried without costs.
	const choices = aiChoices(settings.value)
	const model = choice.model ?? choices.model
	const effort = choice.model === undefined ? choices.effort : (choice.effort ?? null)
	const offered =
		(model === choices.model && effort === choices.effort) ||
		choices.choices.some((c) => c.id === model && c.effort === effort)
	if (!offered) {
		return Result.err(
			new ValidationError(`${model} with effort ${effort ?? 'default'} is not offered`),
		)
	}
	if (ai.value.mock) {
		return Result.ok(mockProvider)
	}

	const config = getConfig()
	const key = `${model}|${effort ?? ''}`
	if (cache?.config === config && cache.key === key) {
		return Result.ok(cache.provider)
	}
	const created = createClaudeProvider(ai.value.ai.claude, { model, effort })
	if (Result.isOk(created)) {
		cache = { config, key, provider: created.value }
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
	return ai.value.mock ? Result.ok(MOCK_MODELS) : listClaudeModels(ai.value.ai.claude)
}
