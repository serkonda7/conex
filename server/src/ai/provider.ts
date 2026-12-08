import { Result } from 'better-result'
import type {
	AiChoiceJson,
	AiGenerate,
	AiModelJson,
	AiSourceJson,
	AiStatusJson,
} from 'shared/src/schemas'
import { type AppConfig, getConfig } from '../config'
import { ServiceUnavailableError, ValidationError } from '../db/errors'
import { type GlobalSettings, getGlobalSettings } from '../db/global_settings'
import { MOCK_MODELS, mockProvider } from './mock'
import { createOpencodeProvider, listFreeModels } from './opencode'

/** One stateless generation with web research: a single user prompt. */
export interface AiRequest {
	system: string
	prompt: string
}

export interface AiReply {
	text: string
	/** Model that answered. */
	model: string
	/** Cut off at the output token limit. */
	truncated: boolean
	/** Web pages the reply rests on. */
	sources: AiSource[]
}

/** One web page of a researched reply (`AiSourceJson`). */
export type AiSource = AiSourceJson

/**
 * A backend that answers a prompt (opencode, or the mock).
 * Errors: `ExternalServiceError` (502) for provider failures,
 * `RateLimitedError` (429) when the model's free quota is used up,
 * `ValidationError` (422) when the model declines the request.
 */
export interface AiProvider {
	/** Chosen model. */
	readonly model: string
	generate(req: AiRequest, signal?: AbortSignal): Promise<Result<AiReply, Error>>
}

/** One free model (`AiModelJson`). */
export type AiModel = AiModelJson

type AiConfig = NonNullable<AppConfig['ai']>

// Free models change often, so generations check the model is still free;
// the list is kept this long (tests swap the config object).
const FREE_MODELS_TTL_MS = 5 * 60_000
let freeModels: { config: AppConfig; at: number; models: AiModel[] } | null = null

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

/** Defaults and choices of the global settings (`AiStatusJson`). */
function aiChoices(settings: GlobalSettings): Omit<AiStatusJson, 'enabled'> {
	return {
		model: settings.ai_model,
		variant: settings.ai_variant,
		choices: settings.ai_choices,
	}
}

/** `GET /ai/status`; disabled under the errors of {@link aiConfig} and without a default model. */
export async function getAiStatus(): Promise<AiStatusJson> {
	const disabled: AiStatusJson = { enabled: false, model: null, variant: null, choices: [] }
	if (Result.isError(aiConfig())) {
		return disabled
	}
	const settings = await getGlobalSettings()
	if (Result.isError(settings) || settings.value.ai_model === null) {
		return disabled
	}
	return { enabled: true, ...aiChoices(settings.value) }
}

/**
 * A provider for the user's `choice` of model and variant, else the defaults
 * of the global settings (`/global-settings`). Errors as in {@link aiConfig};
 * `ServiceUnavailableError` (503) while no default model is chosen;
 * `ValidationError` (422) for a choice the global settings do not offer, a
 * model that is no longer free or a variant it does not have. `mock` mode
 * answers with canned replies instead of contacting anyone.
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
	const offer = aiChoices(settings.value)
	if (offer.model === null) {
		return Result.err(
			new ServiceUnavailableError('No AI model is chosen (Administration → Global settings)'),
		)
	}
	// Checked in mock mode too, so the choices can be tried without contacting anyone.
	const model = choice.model ?? offer.model
	const variant = choice.model === undefined ? offer.variant : (choice.variant ?? null)
	const offered =
		(model === offer.model && variant === offer.variant) ||
		offer.choices.some((c: AiChoiceJson) => c.id === model && c.variant === variant)
	if (!offered) {
		return Result.err(
			new ValidationError(`${model} with variant ${variant ?? 'default'} is not offered`),
		)
	}
	if (ai.value.mock) {
		return Result.ok(mockProvider)
	}

	const free = await cachedFreeModels(ai.value.ai)
	if (Result.isError(free)) {
		return free
	}
	const listed = free.value.find((m) => m.id === model)
	if (!listed) {
		return Result.err(
			new ValidationError(
				`${model} is no longer a free OpenCode model; choose another one under global settings`,
			),
		)
	}
	if (variant !== null && !listed.variants.includes(variant)) {
		return Result.err(new ValidationError(`${model} has no variant ${variant}`))
	}
	return Result.ok(createOpencodeProvider(ai.value.ai.opencode, { model, variant }))
}

async function cachedFreeModels(ai: AiConfig): Promise<Result<AiModel[], Error>> {
	const config = getConfig()
	if (freeModels?.config === config && Date.now() - freeModels.at < FREE_MODELS_TTL_MS) {
		return Result.ok(freeModels.models)
	}
	const listed = await listFreeModels(ai.opencode)
	if (Result.isOk(listed)) {
		freeModels = { config, at: Date.now(), models: listed.value }
	}
	return listed
}

/** The free models opencode offers, for the global settings; errors as in {@link aiConfig}. */
export async function listAiModels(): Promise<Result<AiModel[], Error>> {
	const ai = aiConfig()
	if (Result.isError(ai)) {
		return ai
	}
	if (ai.value.mock) {
		return Result.ok(MOCK_MODELS)
	}
	// The settings page shows the current list; generations reuse it.
	freeModels = null
	return cachedFreeModels(ai.value.ai)
}
