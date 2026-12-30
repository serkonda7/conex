/**
 * Hono RPC client plus the helpers every `api/*` module shares: Result
 * wrapping with central 401 handling, query coercion, and the localized
 * fallback messages for failed requests.
 */
import { Result } from 'better-result'
import { hc } from 'hono/client'
import type { AppType } from 'server/src/index'
import { SESSION_REPLACED_CODE } from 'shared/src/session'
import type { DeleteContentsJson, FloorplanImpactJson, Page } from 'shared/src/types'
import { type PluralKey, t, tp } from '../i18n'
import { api_fetch, invalidate_queries } from '../lib/query'

/** RPC client */
export const client = hc<AppType>('/api', { fetch: api_fetch })

export type ApiResponse = Pick<Response, 'ok' | 'status' | 'json'>

/** Signals that the server rejected a request because the session is gone. */
class UnauthorizedError extends Error {
	constructor() {
		super(t('api.notSignedIn'))
		this.name = 'UnauthorizedError'
	}
}

/** A request the server answered with an error status. */
class ApiError extends Error {
	readonly status: number

	constructor(message: string, status: number) {
		super(message)
		this.name = 'ApiError'
		this.status = status
	}
}

/** Whether `error` is the server's answer with `status`. */
export function has_status(error: Error, status: number): boolean {
	return error instanceof ApiError && error.status === status
}

/**
 * A delete the server refused with 409 until the caller confirms that the
 * floor-plan data in `floorplan` goes with it (retry with `confirm: 'floorplan'`),
 * or, when set, the contained rows in `contents` too (`confirm: 'contents'`).
 */
export class DeleteImpactError extends Error {
	readonly floorplan: FloorplanImpactJson
	readonly contents: DeleteContentsJson | null

	constructor(
		message: string,
		floorplan: FloorplanImpactJson,
		contents: DeleteContentsJson | null,
	) {
		super(message)
		this.name = 'DeleteImpactError'
		this.floorplan = floorplan
		this.contents = contents
	}
}

/**
 * A floor-plan save the server refused with 409 because the plan changed since
 * its `base_updated_at` (save again without it to overwrite). `updated_at` is
 * the plan's current one, `updated_by` who saved it, when known.
 */
export class StaleDrawingError extends Error {
	readonly updated_at: number
	readonly updated_by: string | null

	constructor(updated_at: number, updated_by: string | null) {
		super(
			updated_by === null
				? t('floorplan.staleSave')
				: t('floorplan.staleSaveBy', { name: updated_by }),
		)
		this.name = 'StaleDrawingError'
		this.updated_at = updated_at
		this.updated_by = updated_by
	}
}

/** The stale floor-plan save of a 409 body, if it is one. */
function stale_drawing(data: unknown): StaleDrawingError | null {
	if (typeof data !== 'object' || !data || !('stale' in data)) {
		return null
	}
	const stale = (data as { stale: unknown }).stale
	if (typeof stale !== 'object' || !stale) {
		return null
	}
	const { updated_at, updated_by } = stale as Record<string, unknown>
	return typeof updated_at === 'number'
		? new StaleDrawingError(updated_at, typeof updated_by === 'string' ? updated_by : null)
		: null
}

/** The floor-plan impact of a 409 body, if it carries one. */
function floorplan_impact(data: unknown): FloorplanImpactJson | null {
	if (typeof data !== 'object' || !data || !('floorplan' in data)) {
		return null
	}
	const impact = (data as { floorplan: unknown }).floorplan
	if (typeof impact !== 'object' || !impact) {
		return null
	}
	const { drawings } = impact as Record<string, unknown>
	return typeof drawings === 'number' ? { drawings } : null
}

/** The contained rows of a 409 body, if it carries them. */
function delete_contents(data: unknown): DeleteContentsJson | null {
	if (typeof data !== 'object' || !data || !('contents' in data)) {
		return null
	}
	const contents = (data as { contents: unknown }).contents
	if (typeof contents !== 'object' || !contents) {
		return null
	}
	const { sites, site_groups, locations } = contents as Record<string, unknown>
	const count = (value: unknown): number => (typeof value === 'number' ? value : 0)
	return { sites: count(sites), site_groups: count(site_groups), locations: count(locations) }
}

/** Why the server rejected the session: timed out / signed out, or a newer login elsewhere. */
export type SignedOutReason = 'expired' | 'replaced'

/** Reads the reason from a 401 response body. */
export async function signed_out_reason(res: ApiResponse): Promise<SignedOutReason> {
	const data: unknown = await res.json().catch(() => null)
	const code =
		typeof data === 'object' && data !== null ? (data as { code?: unknown }).code : null
	return code === SESSION_REPLACED_CODE ? 'replaced' : 'expired'
}

/** Notified on every 401, so the UI can return to the login page. */
let unauthorized_handler: ((reason: SignedOutReason) => void) | null = null

/**
 * Registers the callback for rejected requests. A 401 can happen at any time
 * because sessions time out, so this is handled centrally instead of per call.
 */
export function set_unauthorized_handler(handler: (reason: SignedOutReason) => void): void {
	unauthorized_handler = handler
}

/** The `{ error }` message of a parsed body, or `fallback_msg` when it has none. */
function error_message(data: unknown, fallback_msg: string): string {
	if (typeof data === 'object' && data && 'error' in data) {
		return String((data as { error: unknown }).error)
	}
	return fallback_msg
}

/**
 * Wraps a fetch response in a Result: reads a typed API error on failure,
 * otherwise returns the parsed JSON body typed as `T`. Chain `.map()` on the
 * result to project a single field.
 *
 * Exported so non-RPC call sites (raw fetches) read errors through the same
 * path: uniform `{ error }` parsing plus 401 handling.
 */
export async function to_result<T>(res: ApiResponse, fallback: string): Promise<Result<T, Error>> {
	if (res.status === 401) {
		unauthorized_handler?.(await signed_out_reason(res))
		return Result.err(new UnauthorizedError())
	}
	if (!res.ok) {
		const data = await res.json().catch(() => null)
		const stale = res.status === 409 ? stale_drawing(data) : null
		if (stale) {
			return Result.err(stale)
		}
		const msg = error_message(data, `${fallback} (${res.status})`)
		const impact = res.status === 409 ? floorplan_impact(data) : null
		return Result.err(
			impact
				? new DeleteImpactError(msg, impact, delete_contents(data))
				: new ApiError(msg, res.status),
		)
	}
	return Result.ok((await res.json()) as T)
}

/**
 * Loads a paginated list. With a `page` or `limit` in `filters` that one page;
 * without either every row, so pickers and lookups never miss any.
 */
export async function getPage<T>(
	filters: PageFilters | undefined,
	request: (query: Required<PageFilters>) => Promise<ApiResponse>,
	fallback: string,
): Promise<Result<Page<T>, Error>> {
	const fetchPage = async (page?: PageFilters): Promise<Result<Page<T>, Error>> =>
		to_result<Page<T>>(await request(paging({ ...filters, ...page })), fallback)
	if (filters?.page !== undefined || filters?.limit !== undefined) {
		return fetchPage()
	}
	return (await fetch_all_pages(fetchPage)).map((items) => ({
		items,
		total: items.length,
		page: 1,
		limit: Math.max(items.length, ALL_PAGES_LIMIT),
	}))
}

/** Largest page the list endpoints serve. */
const ALL_PAGES_LIMIT = 200

/** Pages requested at once after the first. */
const ALL_PAGES_PARALLEL = 4

/**
 * Collects every page of a paginated list: `fetchPage` loads one page of
 * 200 rows. The first tells `total`, the others load a few at a time; rows
 * keep the page order and the first failed page's error wins.
 */
export async function fetch_all_pages<T>(
	fetchPage: (page: { page: number; limit: number }) => Promise<Result<Page<T>, Error>>,
): Promise<Result<T[], Error>> {
	const first = await fetchPage({ page: 1, limit: ALL_PAGES_LIMIT })
	if (Result.isError(first)) {
		return first
	}
	const rows = [...first.value.items]
	const last = Math.ceil(first.value.total / ALL_PAGES_LIMIT)
	for (let next = 2; next <= last; next += ALL_PAGES_PARALLEL) {
		const results = await Promise.all(
			Array.from({ length: Math.min(ALL_PAGES_PARALLEL, last - next + 1) }, (_, i) =>
				fetchPage({ page: next + i, limit: ALL_PAGES_LIMIT }),
			),
		)
		for (const result of results) {
			if (Result.isError(result)) {
				return result
			}
			rows.push(...result.value.items)
		}
	}
	return Result.ok(rows)
}

/**
 * Polls `load` in 1.5 s steps until `isRunning` is false, then invalidates
 * cached queries: a finished run changed server data without a write from
 * this client. A failed load returns its error without invalidating.
 */
export async function poll_run<T>(
	load: () => Promise<Result<T, Error>>,
	isRunning: (value: T) => boolean,
): Promise<Result<T, Error>> {
	for (;;) {
		await new Promise((resolve) => setTimeout(resolve, 1500))
		const res = await load()
		if (Result.isError(res)) {
			return res
		}
		if (!isRunning(res.value)) {
			invalidate_queries()
			return Result.ok(res.value)
		}
	}
}

/**
 * POSTs a JSON body via raw `fetch` and wraps the JSON response in a Result,
 * for the non-RPC call sites (`auth`, `transfer`). Chain `.map()` to discard
 * the body for void endpoints (login/setup).
 */
export async function post_json<T>(
	url: string,
	body: unknown,
	fallback: string,
	network_fallback?: string,
): Promise<Result<T, Error>> {
	try {
		const res = await api_fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		})
		return to_result<T>(res, fallback)
	} catch {
		return Result.err(new Error(network_fallback ?? fallback))
	}
}

/** Query-string value before coercion: strings pass through, numbers/booleans stringify, `undefined` omits the param. */
export type QueryValue = string | number | boolean | readonly (string | number)[] | undefined

/**
 * Coerces one query value to its string form, preserving string literals
 * (sort/order enums) so the generated RPC client types still check while
 * numbers/booleans become `String(v)`.
 */
export type CoercedQueryValue<V> = undefined extends V
	? Exclude<V, undefined> extends string
		? V
		: string | undefined
	: V extends string
		? V
		: string

/**
 * Builds the string map the hono RPC client expects from raw filter values:
 * pass numbers/booleans directly, `undefined` stays `undefined` so the param
 * is omitted.
 */
export function to_query<T extends Record<string, QueryValue>>(
	query: T,
): {
	[K in keyof T]: CoercedQueryValue<T[K]>
} {
	const out: Record<string, string | undefined> = {}
	for (const [key, value] of Object.entries(query)) {
		out[key] = value === undefined ? undefined : String(value)
	}
	return out as { [K in keyof T]: CoercedQueryValue<T[K]> }
}

/** Search and paging part of a list endpoint's filters. */
export interface PageFilters {
	search?: string
	page?: number
	limit?: number
}

/** Search and paging defaults of every list endpoint. */
export function paging(filters?: PageFilters): Required<PageFilters> {
	return {
		search: filters?.search ?? '',
		page: filters?.page ?? 1,
		limit: filters?.limit ?? ALL_PAGES_LIMIT,
	}
}

/** `:id` route param of the RPC client. */
export function by_id(id: number): { param: { id: string } } {
	return { param: { id: String(id) } }
}

/** Localized fallback messages for failed CRUD requests on `noun`. */
export const failed = {
	list: (noun: PluralKey): string => tp('api.loadFailed', 2, { noun: tp(noun, 2) }),
	load: (noun: PluralKey): string => tp('api.loadFailed', 1, { noun: tp(noun, 1) }),
	create: (noun: PluralKey): string => t('api.createFailed', { noun: tp(noun, 1) }),
	update: (noun: PluralKey): string => t('api.updateFailed', { noun: tp(noun, 1) }),
	delete: (noun: PluralKey): string => t('api.deleteFailed', { noun: tp(noun, 1) }),
}
