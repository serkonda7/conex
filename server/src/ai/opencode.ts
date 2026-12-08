import { Result } from 'better-result'
import * as v from 'valibot'
import type { AppConfig } from '../config'
import { AbortedError, ExternalServiceError, RateLimitedError, ValidationError } from '../db/errors'
import { getTrimmedEnv } from '../util/server_root'
import type { AiModel, AiProvider, AiReply, AiRequest, AiSource } from './provider'

export type OpencodeConfig = NonNullable<AppConfig['ai']>['opencode']

// `opencode serve` uses HTTP Basic auth with this fixed user name.
const OPENCODE_USER = 'opencode'
// OpenCode Zen, the provider of OpenCode's own models; its free ones are offered.
const ZEN_PROVIDER = 'opencode'
// Quick calls (model list, session setup and cleanup); generation uses `timeoutSeconds`.
const CALL_TIMEOUT_MS = 15_000
// Pause before waiting again while the agent has not picked up the prompt yet.
const POLL_MS = 1000
const MESSAGE_PAGE = 200
const MAX_MESSAGE_PAGES = 20
const MAX_SOURCES = 10

/**
 * Only the web tools: the agent must not touch files, shell or anything else
 * of the opencode host, and must not stop to ask for a permission.
 */
const PERMISSIONS = [
	{ action: '*', resource: '*', effect: 'deny' },
	{ action: 'webfetch', resource: '*', effect: 'allow' },
	{ action: 'websearch', resource: '*', effect: 'allow' },
]

const ModelListSchema = v.object({
	data: v.array(
		v.looseObject({
			id: v.string(),
			providerID: v.string(),
			name: v.string(),
			type: v.optional(v.string()),
			enabled: v.optional(v.boolean()),
			cost: v.optional(v.array(v.looseObject({ input: v.number(), output: v.number() })), []),
			capabilities: v.optional(v.looseObject({ tools: v.optional(v.boolean()) })),
			variants: v.optional(v.array(v.looseObject({ id: v.string() })), []),
		}),
	),
})

const SessionSchema = v.object({ data: v.looseObject({ id: v.string() }) })

const StructuredErrorSchema = v.looseObject({
	type: v.string(),
	message: v.string(),
	status: v.optional(v.number()),
	retryAfterMs: v.optional(v.number()),
})

type StructuredError = v.InferOutput<typeof StructuredErrorSchema>

const ToolSchema = v.looseObject({
	type: v.literal('tool'),
	name: v.string(),
	state: v.looseObject({
		status: v.string(),
		input: v.optional(v.record(v.string(), v.unknown()), {}),
		content: v.optional(
			v.array(v.looseObject({ type: v.string(), text: v.optional(v.string()) })),
			[],
		),
	}),
})

const AssistantSchema = v.looseObject({
	type: v.literal('assistant'),
	model: v.looseObject({ id: v.string() }),
	content: v.array(v.unknown()),
	finish: v.optional(v.string()),
	error: v.optional(StructuredErrorSchema),
})

type Assistant = v.InferOutput<typeof AssistantSchema>

const IdleSchema = v.looseObject({
	type: v.literal('idle'),
	outcome: v.string(),
	error: v.optional(StructuredErrorSchema),
})

const MessagePageSchema = v.object({
	data: v.array(v.unknown()),
	cursor: v.optional(v.looseObject({ next: v.optional(v.nullable(v.string())) })),
})

const ApiErrorSchema = v.looseObject({ _tag: v.string(), message: v.optional(v.string()) })

/** One `opencode serve` call; JSON in and out. */
async function call(
	cfg: OpencodeConfig,
	method: 'GET' | 'POST' | 'DELETE',
	path: string,
	signal: AbortSignal,
	body?: unknown,
): Promise<Result<unknown, Error>> {
	let res: Response
	try {
		res = await fetch(`${cfg.url.replace(/\/+$/, '')}${path}`, {
			method,
			headers: {
				...(body !== undefined && { 'content-type': 'application/json' }),
				...authHeader(cfg),
			},
			...(body !== undefined && { body: JSON.stringify(body) }),
			signal,
		})
	} catch (err) {
		if (signal.aborted) {
			return Result.err(abortError(signal))
		}
		return Result.err(new ExternalServiceError(`opencode is unreachable: ${errorMessage(err)}`))
	}
	const json: unknown = await res.json().catch(() => null)
	if (!res.ok) {
		return Result.err(new ExternalServiceError(apiError(res.status, json)))
	}
	return Result.ok(json)
}

function parse<T>(
	schema: v.GenericSchema<unknown, T>,
	value: Result<unknown, Error>,
): Result<T, Error> {
	if (Result.isError(value)) {
		return value
	}
	const parsed = v.safeParse(schema, value.value)
	return parsed.success
		? Result.ok(parsed.output)
		: Result.err(new ExternalServiceError('opencode returned an unexpected response'))
}

/** Password: `password` from the config, else `OPENCODE_SERVER_PASSWORD`. */
function authHeader(cfg: OpencodeConfig): Record<string, string> {
	const password = cfg.password ?? getTrimmedEnv('OPENCODE_SERVER_PASSWORD')
	return password ? { authorization: `Basic ${btoa(`${OPENCODE_USER}:${password}`)}` } : {}
}

function apiError(status: number, body: unknown): string {
	if (status === 401) {
		return 'opencode rejected the password (OPENCODE_SERVER_PASSWORD)'
	}
	const parsed = v.safeParse(ApiErrorSchema, body)
	const detail = parsed.success ? `${parsed.output._tag}: ${parsed.output.message ?? ''}` : ''
	return `opencode error ${status}${detail ? ` (${detail.trim()})` : ''}`
}

/** Timed out (`timeoutSeconds`) or aborted by the client. */
function abortError(signal: AbortSignal): Error {
	return signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError'
		? new ExternalServiceError('opencode did not answer in time')
		: new AbortedError('opencode request aborted')
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err)
}

/**
 * The free chat models of OpenCode Zen with tool use (web research needs it),
 * by name. Free = no price for input or output in any pricing tier.
 */
export async function listFreeModels(cfg: OpencodeConfig): Promise<Result<AiModel[], Error>> {
	const list = parse(
		ModelListSchema,
		await call(cfg, 'GET', '/api/model', AbortSignal.timeout(CALL_TIMEOUT_MS)),
	)
	if (Result.isError(list)) {
		return list
	}
	// Right after its start, opencode lists no models at all until its plugins settle.
	if (list.value.data.length === 0) {
		return Result.err(
			new ExternalServiceError('opencode has not loaded its models yet, try again shortly'),
		)
	}
	return Result.ok(
		list.value.data
			.filter(
				(m) =>
					m.providerID === ZEN_PROVIDER &&
					(m.type ?? 'chat') === 'chat' &&
					m.enabled !== false &&
					m.capabilities?.tools !== false &&
					m.cost.length > 0 &&
					m.cost.every((c) => c.input === 0 && c.output === 0),
			)
			.map((m) => ({
				id: m.id,
				name: m.name,
				variants: m.variants.map((variant) => variant.id).filter((id) => id !== 'default'),
			}))
			.sort((a, b) => a.name.localeCompare(b.name)),
	)
}

/**
 * A free Zen model through an opencode agent session: the agent may only
 * search and fetch web pages (`PERMISSIONS`). Each generation runs in a
 * session of its own that is deleted afterwards, so opencode keeps neither
 * prompt nor reply. `variant` null = the model's default.
 */
export function createOpencodeProvider(
	cfg: OpencodeConfig,
	{ model, variant }: { model: string; variant: string | null },
): AiProvider {
	return {
		model,
		async generate(req: AiRequest, signal?: AbortSignal): Promise<Result<AiReply, Error>> {
			const deadline = AbortSignal.timeout(cfg.timeoutSeconds * 1000)
			const abort = signal ? AbortSignal.any([signal, deadline]) : deadline
			const session = parse(
				SessionSchema,
				await call(cfg, 'POST', '/api/session', abort, {
					title: 'conex',
					model: { providerID: ZEN_PROVIDER, id: model, ...(variant && { variant }) },
					permissions: PERMISSIONS,
				}),
			)
			if (Result.isError(session)) {
				return session
			}
			const id = encodeURIComponent(session.value.data.id)
			try {
				return await run(cfg, id, req, model, abort)
			} finally {
				// Stops an agent still at work (aborted, timed out), then drops the transcript.
				const cleanup = AbortSignal.timeout(CALL_TIMEOUT_MS)
				if (abort.aborted) {
					await call(cfg, 'POST', `/api/session/${id}/interrupt`, cleanup)
				}
				await call(cfg, 'DELETE', `/api/session/${id}`, cleanup)
			}
		},
	}
}

/** Prompts session `id`, waits for the agent to finish and reads its reply. */
async function run(
	cfg: OpencodeConfig,
	id: string,
	req: AiRequest,
	model: string,
	abort: AbortSignal,
): Promise<Result<AiReply, Error>> {
	// A session has no system prompt of its own beside the agent's.
	const prompted = await call(cfg, 'POST', `/api/session/${id}/prompt`, abort, {
		text: `${req.system}\n\n${req.prompt}`,
	})
	if (Result.isError(prompted)) {
		return prompted
	}
	for (;;) {
		const waited = await call(cfg, 'POST', `/api/experimental/session/${id}/wait`, abort)
		if (Result.isError(waited)) {
			return waited
		}
		const messages = await readMessages(cfg, id, abort)
		if (Result.isError(messages)) {
			return messages
		}
		const idle = messages.value.flatMap((m) => {
			const parsed = v.safeParse(IdleSchema, m)
			return parsed.success ? [parsed.output] : []
		})[0]
		if (idle) {
			const assistants = messages.value.flatMap((m) => {
				const parsed = v.safeParse(AssistantSchema, m)
				return parsed.success ? [parsed.output] : []
			})
			return replyOf(idle, assistants, model)
		}
		// Waiting returns at once while the agent has not started yet.
		const slept = await sleep(POLL_MS, abort)
		if (Result.isError(slept)) {
			return slept
		}
	}
}

/** All messages of session `id`, oldest first. */
async function readMessages(
	cfg: OpencodeConfig,
	id: string,
	abort: AbortSignal,
): Promise<Result<unknown[], Error>> {
	const messages: unknown[] = []
	let query = `order=asc&limit=${MESSAGE_PAGE}`
	for (let page = 0; page < MAX_MESSAGE_PAGES; page++) {
		const res = parse(
			MessagePageSchema,
			await call(cfg, 'GET', `/api/session/${id}/message?${query}`, abort),
		)
		if (Result.isError(res)) {
			return res
		}
		messages.push(...res.value.data)
		const next = res.value.cursor?.next
		if (!next || res.value.data.length === 0) {
			break
		}
		query = `cursor=${encodeURIComponent(next)}&limit=${MESSAGE_PAGE}`
	}
	return Result.ok(messages)
}

function sleep(ms: number, abort: AbortSignal): Promise<Result<void, Error>> {
	return new Promise((resolve) => {
		const done = (): void => {
			clearTimeout(timer)
			abort.removeEventListener('abort', done)
			resolve(abort.aborted ? Result.err(abortError(abort)) : Result.ok(undefined))
		}
		const timer = setTimeout(done, ms)
		abort.addEventListener('abort', done)
	})
}

/** The final answer (the last assistant message) of a finished run. */
function replyOf(
	idle: v.InferOutput<typeof IdleSchema>,
	assistants: Assistant[],
	model: string,
): Result<AiReply, Error> {
	const last = assistants.at(-1)
	if (idle.outcome === 'failed') {
		return Result.err(runError(idle.error ?? last?.error, model))
	}
	if (idle.outcome !== 'succeeded' || !last) {
		return Result.err(new ExternalServiceError('opencode stopped before the AI answered'))
	}
	if (last.finish === 'content-filter') {
		return Result.err(new ValidationError('The AI declined this request'))
	}
	if (last.finish === 'error') {
		return Result.err(runError(last.error, model))
	}
	const text = last.content
		.flatMap((part) =>
			typeof part === 'object' &&
			part !== null &&
			'type' in part &&
			part.type === 'text' &&
			'text' in part &&
			typeof part.text === 'string'
				? [part.text]
				: [],
		)
		.join('\n\n')
	return Result.ok({
		text,
		model: last.model.id,
		truncated: last.finish === 'length',
		sources: sourcesOf(assistants),
	})
}

/** Free quota used up: 429, so a bulk run pauses; anything else: 502. */
function runError(error: StructuredError | undefined, model: string): Error {
	if (!error) {
		return new ExternalServiceError('opencode reported a failed run')
	}
	if (error.type === 'provider.free-limit' || error.status === 429) {
		const wait = error.retryAfterMs ? ` for about ${duration(error.retryAfterMs)}` : ''
		return new RateLimitedError(
			`The free usage limit of ${model} is reached${wait}; pick another model or try again later`,
		)
	}
	return new ExternalServiceError(`opencode: ${error.message}`)
}

/** `retryAfterMs` as `40 min` or `11 h`. */
function duration(ms: number): string {
	const minutes = Math.ceil(ms / 60_000)
	return minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 60)} h`
}

// Search results arrive as markdown, one `## [title](url)` heading per hit.
const SEARCH_HIT = /^#{1,6}[ \t]+\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)\)/gim

/**
 * Pages the agent fetched; when it fetched none, the hits of its searches.
 * Titles come from the search hits.
 */
function sourcesOf(assistants: readonly Assistant[]): AiSource[] {
	const fetched: string[] = []
	const found = new Map<string, string>()
	for (const message of assistants) {
		for (const part of message.content) {
			const tool = v.safeParse(ToolSchema, part)
			if (!tool.success || tool.output.state.status !== 'completed') {
				continue
			}
			const { name, state } = tool.output
			if (name === 'webfetch' && typeof state.input.url === 'string') {
				fetched.push(state.input.url)
			} else if (name === 'websearch') {
				for (const content of state.content) {
					for (const [, title, url] of (content.text ?? '').matchAll(SEARCH_HIT)) {
						if (url && !found.has(url)) {
							found.set(url, title?.trim() ?? '')
						}
					}
				}
			}
		}
	}
	const urls = fetched.length > 0 ? fetched : [...found.keys()]
	// Shown as links, so nothing but web addresses.
	const unique = [...new Set(urls.filter((url) => /^https?:\/\//i.test(url)))]
	return unique.slice(0, MAX_SOURCES).map((url) => ({ url, title: found.get(url) || null }))
}
