/**
 * API tokens: credentials of external systems for the external API
 * (`routes/external.ts`), managed under users and roles (`users.manage`,
 * `routes/api_tokens.ts`). A token acts for no user; it may be limited to
 * one tenant, and expires after the days chosen on creation (at most a
 * year). Only the SHA-256 of the secret is stored: the secret is
 * returned once, on creation, and a lost one is replaced by a new token.
 */
import { createHash, randomBytes } from 'node:crypto'
import { Result } from 'better-result'
import { and, eq, gt } from 'drizzle-orm'
import type {
	ApiTokenCreate,
	ApiTokenCreatedJson,
	ApiTokenJson,
	ApiTokenListQuery,
	AuditApiTokenDetail,
} from 'shared/src/schemas'
import { api_tokens, tenants } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { NotFoundError } from './errors'
import {
	checkTenantExists,
	insertedRow,
	type ListParams,
	orderOf,
	type Page,
	pageRows,
	searchCondition,
	tryWrite,
} from './list'

/** Marks conex tokens, so secret scanners and people can tell them apart. */
const TOKEN_PREFIX = 'cnx_'

/** Characters of the secret kept to tell tokens apart (prefix included). */
const SHOWN_CHARS = 12

/** Seconds between two `last_used_at` writes of one token. */
const LAST_USED_RESOLUTION_S = 60

type ApiTokenRow = typeof api_tokens.$inferSelect

/** The token an external request authenticated with. */
export interface ApiTokenIdentity {
	id: number
	name: string
	tenant_id: number | null
}

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex')
}

function apiTokenJson(row: ApiTokenRow): ApiTokenJson {
	return {
		id: row.id,
		name: row.name,
		prefix: row.prefix,
		tenant_id: row.tenant_id,
		created_at: row.created_at,
		created_by: row.created_by,
		expires_at: row.expires_at,
		last_used_at: row.last_used_at,
	}
}

export interface ApiTokenListParams extends ListParams {
	sort: ApiTokenListQuery['sort']
	order: 'asc' | 'desc'
}

export async function listApiTokens(params: ApiTokenListParams): Promise<Page<ApiTokenJson>> {
	const orderColumn = {
		name: api_tokens.name,
		created_at: api_tokens.created_at,
		expires_at: api_tokens.expires_at,
		last_used_at: api_tokens.last_used_at,
	}[params.sort]
	const page = await pageRows(
		api_tokens,
		searchCondition(params.search, [api_tokens.name, api_tokens.prefix]),
		[orderOf(orderColumn, params.order), orderOf(api_tokens.id, params.order)],
		params,
	)
	return { ...page, items: page.items.map(apiTokenJson) }
}

/** Creates a token; the result carries the secret, which is not stored. */
export async function createApiToken(
	input: ApiTokenCreate,
	createdBy: string,
): Promise<Result<ApiTokenCreatedJson, Error>> {
	const tenant = await checkTenantExists(input.tenant_id)
	if (Result.isError(tenant)) {
		return tenant
	}
	const now = nowSeconds()
	const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
	const row = await tryWrite(
		async () =>
			insertedRow(
				await getDb()
					.insert(api_tokens)
					.values({
						name: input.name,
						token_hash: hashToken(token),
						prefix: token.slice(0, SHOWN_CHARS),
						tenant_id: input.tenant_id ?? null,
						created_at: now,
						created_by: createdBy,
						expires_at: now + input.valid_days * 24 * 60 * 60,
					})
					.returning(),
			),
		'API token name is already in use',
	)
	return Result.isError(row) ? row : Result.ok({ ...apiTokenJson(row.value), token })
}

/** Audit log detail of a token, with its tenant's current name. */
export async function apiTokenAuditDetail(token: ApiTokenJson): Promise<AuditApiTokenDetail> {
	let tenantName: string | null = null
	if (token.tenant_id !== null) {
		const [row] = await getDb()
			.select({ name: tenants.name })
			.from(tenants)
			.where(eq(tenants.id, token.tenant_id))
			.limit(1)
		tenantName = row?.name ?? `#${token.tenant_id}`
	}
	return {
		token_id: token.id,
		token_name: token.name,
		prefix: token.prefix,
		tenant_name: tenantName,
		expires_at: token.expires_at,
	}
}

/** Deletes (revokes) a token: requests with it fail from now on. */
export async function deleteApiToken(id: number): Promise<Result<ApiTokenJson, Error>> {
	const [row] = await getDb().delete(api_tokens).where(eq(api_tokens.id, id)).returning()
	return row ? Result.ok(apiTokenJson(row)) : Result.err(new NotFoundError('API token not found'))
}

/**
 * The unexpired token `secret` belongs to, or null. Records the use, at most once
 * per minute, so the list shows stale tokens.
 */
export async function authenticateApiToken(secret: string): Promise<ApiTokenIdentity | null> {
	if (!secret.startsWith(TOKEN_PREFIX)) {
		return null
	}
	const now = nowSeconds()
	const [row] = await getDb()
		.select()
		.from(api_tokens)
		.where(and(eq(api_tokens.token_hash, hashToken(secret)), gt(api_tokens.expires_at, now)))
		.limit(1)
	if (!row) {
		return null
	}
	if (row.last_used_at === null || now - row.last_used_at >= LAST_USED_RESOLUTION_S) {
		await getDb().update(api_tokens).set({ last_used_at: now }).where(eq(api_tokens.id, row.id))
	}
	return { id: row.id, name: row.name, tenant_id: row.tenant_id }
}
