/**
 * Microsoft Graph access shared by the calendar sync and the M365
 * integration, on top of `fetch`. Every call returns a `Result` with a
 * `GraphApiError` on failure.
 *
 * Auth is the OAuth 2.0 client-credentials flow of an Entra app; each feature
 * brings its own app registration and permissions (least privilege). Tokens
 * are cached per tenant/app/secret.
 */
import { createHash } from 'node:crypto'
import { Result } from 'better-result'
import { ensureIntegrationsLive } from '../config'

export interface GraphCredentials {
	ms_tenant_id: string
	client_id: string
	client_secret: string
}

/** HTTP failure of a Graph or token call; `status` null when nothing came back. */
export class GraphApiError extends Error {
	constructor(
		message: string,
		readonly status: number | null,
		readonly code: string | null = null,
	) {
		super(message)
		this.name = 'GraphApiError'
	}
}

/** True for a 404 (resource gone). */
export function isGraphNotFound(error: Error): boolean {
	return error instanceof GraphApiError && error.status === 404
}

const LOGIN_URL = 'https://login.microsoftonline.com'
const GRAPH_URL = 'https://graph.microsoft.com/v1.0'
const SCOPE = 'https://graph.microsoft.com/.default'

/** Upper bound for `getAll`, against a server that keeps returning next links. */
const MAX_PAGES = 1000

/** Per attempt, including the response body. */
const TIMEOUT_MS = 60_000

/** Throttled or temporarily unavailable. */
const RETRY_STATUSES: ReadonlySet<number> = new Set([429, 503, 504])
const MAX_RETRIES = 3
/** First wait without a `Retry-After`; doubles with each retry. */
const RETRY_DELAY_MS = 3000
const MAX_RETRY_DELAY_MS = 180_000

/** Tokens are renewed this long before they expire. */
const EXPIRY_MARGIN_MS = 5 * 60_000

interface TokenResponse {
	access_token?: string
	/** Lifetime in seconds. */
	expires_in?: number
}

/** Error bodies: Entra sends `error` as a string, Graph as an object. */
interface ErrorBody {
	error?: string | { code?: string; message?: string }
	error_description?: string
}

interface Page<T> {
	value?: T[]
	'@odata.nextLink'?: string
}

/** Cached per tenant/app/secret, so tokens outlive one `GraphClient`. */
const tokens = new Map<string, { token: string; expiresAt: number }>()

function tokenKey(creds: GraphCredentials): string {
	return createHash('sha256')
		.update(`${creds.ms_tenant_id}\n${creds.client_id}\n${creds.client_secret}`)
		.digest('hex')
}

/** Wait before retry `attempt` (from 0): `Retry-After` in seconds or as a date, else a backoff. */
function retryDelay(res: Response, attempt: number): number {
	const header = res.headers.get('Retry-After')
	const seconds = Number(header)
	const wait = header
		? Number.isNaN(seconds)
			? Date.parse(header) - Date.now()
			: seconds * 1000
		: NaN
	const delay = Number.isNaN(wait) ? RETRY_DELAY_MS * 2 ** attempt : wait
	return Math.min(MAX_RETRY_DELAY_MS, Math.max(0, delay))
}

/** Error of a refused request; Entra descriptions append trace ids and timestamps. */
function responseError(what: string, status: number, text: string): GraphApiError {
	const body = Result.try((): ErrorBody | null => JSON.parse(text)).unwrapOr(null)
	const error = body?.error
	const code = (typeof error === 'string' ? error : error?.code) || null
	const message = typeof error === 'string' ? body?.error_description : error?.message
	const detail = message?.split(/\s+Trace ID:|\r?\n/)[0] || code || `HTTP ${status}`
	return new GraphApiError(`Microsoft Graph ${what} failed: ${detail}`, status, code)
}

/** Sends a request, retrying while throttled; undefined for an empty response. */
async function send<T>(
	what: string,
	url: string,
	init: RequestInit,
): Promise<Result<T | undefined, GraphApiError>> {
	return Result.tryPromise({
		try: async () => {
			for (let attempt = 0; ; attempt++) {
				const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
				const text = await res.text()
				if (res.ok) {
					return text ? (JSON.parse(text) as T) : undefined
				}
				if (!RETRY_STATUSES.has(res.status) || attempt >= MAX_RETRIES) {
					throw responseError(what, res.status, text)
				}
				await Bun.sleep(retryDelay(res, attempt))
			}
		},
		catch: (e: unknown) =>
			e instanceof GraphApiError
				? e
				: new GraphApiError(
						`Microsoft Graph ${what} failed: ${e instanceof Error ? e.message : String(e)}`,
						null,
					),
	})
}

/** One app registration in one Entra tenant. */
export class GraphClient {
	constructor(private readonly creds: GraphCredentials) {}

	/**
	 * Cached access token or a new client-credentials request. Every call needs
	 * one, so the `ensureIntegrationsLive` guard sits here.
	 */
	async token(): Promise<Result<string, GraphApiError>> {
		const live = ensureIntegrationsLive('Microsoft Graph')
		if (Result.isError(live)) {
			return Result.err(new GraphApiError(live.error.message, null))
		}
		const key = tokenKey(this.creds)
		const cached = tokens.get(key)
		if (cached && cached.expiresAt > Date.now()) {
			return Result.ok(cached.token)
		}
		const res = await send<TokenResponse>(
			'token request',
			`${LOGIN_URL}/${encodeURIComponent(this.creds.ms_tenant_id)}/oauth2/v2.0/token`,
			{
				method: 'POST',
				body: new URLSearchParams({
					grant_type: 'client_credentials',
					client_id: this.creds.client_id,
					client_secret: this.creds.client_secret,
					scope: SCOPE,
				}),
			},
		)
		if (Result.isError(res)) {
			return res
		}
		const token = res.value?.access_token
		if (!token) {
			return Result.err(
				new GraphApiError('Microsoft Graph token request returned no access token', null),
			)
		}
		const lifetime = (res.value?.expires_in ?? 0) * 1000
		tokens.set(key, { token, expiresAt: Date.now() + lifetime - EXPIRY_MARGIN_MS })
		return Result.ok(token)
	}

	/**
	 * Requests `path`, relative to the API version and with its query;
	 * `what` names the call in error messages.
	 */
	async call<T>(
		what: string,
		method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
		path: string,
		body?: unknown,
	): Promise<Result<T | undefined, GraphApiError>> {
		const token = await this.token()
		if (Result.isError(token)) {
			return token
		}
		const headers: Record<string, string> = { Authorization: `Bearer ${token.value}` }
		if (body !== undefined) {
			headers['Content-Type'] = 'application/json'
		}
		return send<T>(what, GRAPH_URL + path, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		})
	}

	/** Every item of a collection: follows `@odata.nextLink`. */
	async getAll<T>(what: string, path: string): Promise<Result<T[], GraphApiError>> {
		const items: T[] = []
		let next = path
		for (let n = 0; n < MAX_PAGES; n++) {
			const page = await this.call<Page<T>>(what, 'GET', next)
			if (Result.isError(page)) {
				return page
			}
			items.push(...(page.value?.value ?? []))
			const link = page.value?.['@odata.nextLink']
			if (!link) {
				return Result.ok(items)
			}
			// The token must not go to another host.
			if (!link.startsWith(`${GRAPH_URL}/`)) {
				return Result.err(
					new GraphApiError(`Microsoft Graph ${what} returned a foreign next link`, null),
				)
			}
			next = link.slice(GRAPH_URL.length)
		}
		return Result.err(
			new GraphApiError(`Microsoft Graph ${what} returned too many pages`, null),
		)
	}
}
