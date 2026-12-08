import Anthropic from '@anthropic-ai/sdk'
import { Result } from 'better-result'
import type { AiEffort } from 'shared/src/schemas'
import type { AppConfig } from '../config'
import { AbortedError, ExternalServiceError, ValidationError } from '../db/errors'
import type { AiModel, AiProvider, AiReply, AiRequest, AiSource } from './provider'

type ClaudeConfig = NonNullable<AppConfig['ai']>['claude']

// Models that accept server-side refusal fallbacks (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set([
	'claude-fable-5-2',
	'claude-fable-5-1',
	'claude-opus-5-5',
	'claude-opus-5',
	'claude-sonnet-5-5',
])

// Searches and page fetches the model may make per reply (each).
const WEB_MAX_USES = 5
// Bounds what one fetched page (a long datasheet or manual) adds to the context.
const WEB_FETCH_MAX_TOKENS = 50_000
// Paused research turns that get resumed before giving up.
const MAX_CONTINUATIONS = 4
const MAX_SOURCES = 10

// Models before Claude 4.6 only take the web tools without dynamic filtering.
const BASIC_WEB_TOOL_MODELS = /^claude-(3-|(opus|sonnet|haiku)-4(-[0-5])?(-\d{8})?$)/

/**
 * Anthropic's server-side search and fetch; both run within the API call.
 * Called directly, not from code (dynamic filtering): only then does the API
 * count `max_uses` across the resumed requests of a paused turn.
 */
function webTools(model: string): Anthropic.Beta.BetaToolUnion[] {
	const direct = { max_uses: WEB_MAX_USES, allowed_callers: ['direct' as const] }
	const search = { ...direct, name: 'web_search' } as const
	const fetch = {
		...direct,
		name: 'web_fetch',
		max_content_tokens: WEB_FETCH_MAX_TOKENS,
		citations: { enabled: true },
	} as const
	return BASIC_WEB_TOOL_MODELS.test(model)
		? [
				{ ...search, type: 'web_search_20250305' },
				{ ...fetch, type: 'web_fetch_20250910' },
			]
		: [
				{ ...search, type: 'web_search_20260318' },
				{ ...fetch, type: 'web_fetch_20260318' },
			]
}

/** Text of a reply; text on either side of a tool call stays on separate lines. */
function textOf(blocks: readonly Anthropic.Beta.BetaContentBlock[]): string {
	let text = ''
	let afterTool = false
	for (const block of blocks) {
		if (block.type === 'text') {
			// Citations split one sentence into several blocks, so no separator there.
			text += afterTool && text ? `\n\n${block.text}` : block.text
			afterTool = false
		} else if (block.type === 'server_tool_use') {
			afterTool = true
		}
	}
	return text
}

/**
 * Pages the reply cites or fetched; when it names none (a bare code block
 * carries no citations), the search results it had.
 */
function sourcesOf(blocks: readonly Anthropic.Beta.BetaContentBlock[]): AiSource[] {
	const used: AiSource[] = []
	const found: AiSource[] = []
	for (const block of blocks) {
		if (block.type === 'text') {
			for (const citation of block.citations ?? []) {
				if (citation.type === 'web_search_result_location') {
					used.push({ url: citation.url, title: citation.title })
				}
			}
		} else if (
			block.type === 'web_fetch_tool_result' &&
			block.content.type === 'web_fetch_result'
		) {
			used.push({ url: block.content.url, title: block.content.content.title })
		} else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
			// A failed search answers with an error object instead of a list.
			found.push(...block.content.map(({ url, title }) => ({ url, title })))
		}
	}
	const unique = new Map<string, AiSource>()
	for (const source of used.length > 0 ? used : found) {
		// Shown as links, so nothing but web addresses.
		if (/^https?:\/\//i.test(source.url) && !unique.has(source.url)) {
			unique.set(source.url, source)
		}
	}
	return [...unique.values()].slice(0, MAX_SOURCES)
}

/**
 * Claude through the Messages API with `model` and `effort` (null = the
 * model's default). Credentials: `apiKey` from the config,
 * else the SDK's own lookup (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
 * an `ant auth login` profile). Streams internally so long replies do not
 * hit HTTP timeouts, and returns the final message.
 */
export function createClaudeProvider(
	cfg: ClaudeConfig,
	{ model, effort }: { model: string; effort: AiEffort | null },
): Result<AiProvider, Error> {
	const created = createClient(cfg)
	if (Result.isError(created)) {
		return created
	}
	const client = created.value
	const fallback = FALLBACK_MODELS.has(model)

	return Result.ok({
		model,
		async generate(req: AiRequest, signal?: AbortSignal): Promise<Result<AiReply, Error>> {
			const messages: Anthropic.Beta.BetaMessageParam[] = [
				{ role: 'user', content: req.prompt },
			]
			const blocks: Anthropic.Beta.BetaContentBlock[] = []
			try {
				for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
					const message = await client.beta.messages
						.stream(
							{
								model,
								max_tokens: cfg.maxTokens,
								system: req.system,
								messages,
								tools: webTools(model),
								...(effort && { output_config: { effort } }),
								// A declined request is retried on a fallback model in the same call.
								...(fallback && {
									betas: ['server-side-fallback-2026-07-01'],
									fallbacks: 'default' as const,
								}),
							},
							{ signal },
						)
						.finalMessage()

					if (message.stop_reason === 'refusal') {
						return Result.err(new ValidationError('The AI declined this request'))
					}
					blocks.push(...message.content)
					// A long tool run pauses the turn; sending it back resumes it.
					if (message.stop_reason === 'pause_turn') {
						messages.push({ role: 'assistant', content: message.content })
						continue
					}
					return Result.ok({
						text: textOf(blocks),
						model: message.model,
						truncated: message.stop_reason === 'max_tokens',
						sources: sourcesOf(blocks),
					})
				}
				return Result.err(
					new ExternalServiceError('Claude did not finish its web research, try again'),
				)
			} catch (err) {
				return Result.err(claudeError(err))
			}
		},
	})
}

/** Models the credentials can use (Models API), newest first. */
export async function listClaudeModels(cfg: ClaudeConfig): Promise<Result<AiModel[], Error>> {
	const created = createClient(cfg)
	if (Result.isError(created)) {
		return created
	}
	try {
		const models: AiModel[] = []
		for await (const info of created.value.models.list()) {
			models.push({ id: info.id, name: info.display_name })
		}
		return Result.ok(models)
	} catch (err) {
		return Result.err(claudeError(err))
	}
}

function createClient(cfg: ClaudeConfig): Result<Anthropic, Error> {
	try {
		return Result.ok(new Anthropic(cfg.apiKey ? { apiKey: cfg.apiKey } : {}))
	} catch (err) {
		return Result.err(
			new ExternalServiceError(`Claude client could not be created: ${errorMessage(err)}`),
		)
	}
}

function claudeError(err: unknown): Error {
	if (err instanceof Anthropic.APIUserAbortError) {
		return new AbortedError('Claude request aborted')
	}
	if (err instanceof Anthropic.APIConnectionError) {
		return new ExternalServiceError('Claude API is unreachable')
	}
	if (err instanceof Anthropic.AuthenticationError) {
		return new ExternalServiceError('Claude API rejected the credentials')
	}
	if (err instanceof Anthropic.RateLimitError) {
		return new ExternalServiceError('Claude API rate limit reached, try again later')
	}
	if (err instanceof Anthropic.APIError) {
		return new ExternalServiceError(
			`Claude API error ${err.status ?? ''}: ${err.message}`.trim(),
		)
	}
	return new ExternalServiceError(`Claude request failed: ${errorMessage(err)}`)
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err)
}
