import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { type Context, Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import {
	type DocumentKind,
	type DocumentModel,
	type DocumentOptions,
	DocumentParamsSchema,
} from 'shared/src/documents'
import { formatValibotIssues } from 'shared/src/schemas'
import * as v from 'valibot'
import { can, checkTenant, requestScope, requestUser, requirePermission } from '../authz'
import { getConfig } from '../config'
import { ServiceUnavailableError } from '../db/errors'
import { withLogos } from '../documents/logos'
import { renderPdf } from '../documents/pdf'
import { DOCUMENTS } from '../documents/registry'
import { authMiddleware } from '../middleware/auth'
import { onValidationError } from '../middleware/validation'
import { contentDisposition, jsonError } from '../util/http'
import { sendResult } from '../util/result_response'

// Each kind validates its own options; this only types the RPC client.
const QuerySchema = v.looseObject({})

/** The document after the permission and tenant checks: the model, or the error response. */
async function buildDocument(
	c: Context,
	kind: DocumentKind,
	id: number,
	query: Record<string, unknown>,
): Promise<{ model: DocumentModel; options: DocumentOptions } | Response> {
	const definition = DOCUMENTS[kind]
	const denied = requirePermission(c, definition.permission)
	if (denied) {
		return denied
	}
	const options = v.safeParse(definition.options, query)
	if (!options.success) {
		return jsonError(c, formatValibotIssues(options.issues), 400)
	}
	// A missing object passes the gate and answers 404 from the builder.
	const tenant = await definition.tenant(id)
	const denied_tenant = checkTenant(c, tenant)
	if (denied_tenant) {
		return denied_tenant
	}
	const scope = requestScope(c)
	const built = await definition.build(id, options.output, {
		scope,
		user: requestUser(c),
		changes: can(requestUser(c), 'changelog.view'),
		tickets: can(requestUser(c), 'tickets.create'),
		billing: scope === undefined && can(requestUser(c), 'billing.manage'),
		integrations: can(requestUser(c), 'integrations.write'),
	})
	const model = Result.isError(built) ? built : await withLogos(built.value, tenant, scope)
	if (Result.isError(model)) {
		return sendResult(c, model)
	}
	return { model: model.value, options: options.output }
}

/**
 * The print page of the client with the requested options: only the kind's
 * own ones, as they were passed.
 */
function printPath(
	kind: DocumentKind,
	id: number,
	query: Record<string, unknown>,
	options: DocumentOptions,
): string {
	const search = new URLSearchParams()
	for (const key of Object.keys(options)) {
		const value = query[key]
		if (typeof value === 'string') {
			search.set(key, value)
		}
	}
	return `/print/${kind}/${id}?${search}`
}

/** Longest file name, below the limits of Windows paths. */
const MAX_FILENAME = 140

/**
 * `<title> – <subject> – <date>.pdf` for a titled document (a template's
 * name), `<kind>-<subject>-<date>.pdf` otherwise; without characters file
 * systems dislike.
 */
function pdfFilename(model: DocumentModel): string {
	const date = new Date(model.generated_at).toISOString().slice(0, 10)
	const clean = (value: string): string =>
		value
			.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.replace(/^\.+|\.+$/g, '')
	if (typeof model.title === 'string') {
		const name = [clean(model.title), clean(model.subject)].filter(Boolean).join(' – ')
		return `${name.slice(0, MAX_FILENAME - date.length - 7).trim()} – ${date}.pdf`
	}
	const subject = model.subject
		.replace(/[^\p{L}\p{N}._]+/gu, '-')
		.slice(0, 80)
		.replace(/^-+|-+$/g, '')
	return `${[model.kind.replaceAll('_', '-'), subject, date].filter(Boolean).join('-')}.pdf`
}

/** `DocumentModel`s for the print pages of the client, and those pages as PDF. */
export const documentsApp = new Hono()
	.use(authMiddleware)
	.get('/pdf-available', (c) => c.json({ available: getConfig().documents.appUrl !== undefined }))
	.get(
		'/:kind/:id',
		vValidator('param', DocumentParamsSchema, onValidationError),
		vValidator('query', QuerySchema, onValidationError),
		async (c) => {
			const { kind, id } = c.req.valid('param')
			const document = await buildDocument(c, kind, id, c.req.valid('query'))
			return document instanceof Response ? document : c.json(document.model)
		},
	)
	.get(
		'/:kind/:id/pdf',
		vValidator('param', DocumentParamsSchema, onValidationError),
		vValidator('query', QuerySchema, onValidationError),
		async (c) => {
			const { appUrl, chromePath } = getConfig().documents
			if (appUrl === undefined) {
				return sendResult(
					c,
					Result.err(new ServiceUnavailableError('PDF export is not configured')),
				)
			}
			const { kind, id } = c.req.valid('param')
			const query = c.req.valid('query')
			// Checks access before a browser starts, and names the file.
			const document = await buildDocument(c, kind, id, query)
			if (document instanceof Response) {
				return document
			}
			// Waiting and rendering outlast Bun's 10 s idle timeout.
			const server = c.env as Partial<Bun.Server<unknown>> | undefined
			server?.timeout?.(c.req.raw, 0)
			const pdf = await renderPdf({
				origin: new URL(appUrl).origin,
				path: printPath(kind, id, query, document.options),
				// `authMiddleware` accepted this very session.
				cookie: `auth_token=${getCookie(c, 'auth_token')}`,
				chromePath,
				user: requestUser(c).id,
				signal: c.req.raw.signal,
			})
			if (Result.isError(pdf)) {
				return sendResult(c, pdf)
			}
			return c.body(new Uint8Array(pdf.value), 200, {
				'Content-Type': 'application/pdf',
				'Content-Disposition': contentDisposition(
					'attachment',
					pdfFilename(document.model),
				),
				'Cache-Control': 'no-store',
			})
		},
	)
