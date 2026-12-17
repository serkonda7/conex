import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { Hono } from 'hono'
import { DocumentTextBodySchema } from 'shared/src/documents'
import {
	AttachmentFileReplaceSchema,
	DeleteQuerySchema,
	DocumentTextListQuerySchema,
	DocumentTextParamsSchema,
	EntityParamsSchema,
	TenantCreateSchema,
	TenantListQuerySchema,
	TenantUpdateSchema,
} from 'shared/src/schemas'
import { checkTenant, requestScope, requestUser, requireGlobalScope } from '../authz'
import { listDocumentTexts, reviewDocumentText, setDocumentText } from '../db/document_texts'
import {
	createTenant,
	deleteTenant,
	getTenantContext,
	getTenantPage,
	listTenants,
	setTenantLogo,
	updateTenant,
} from '../db/tenancy'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCreated, sendResult } from '../util/result_response'
import { uploadLimit, uploadOf } from './attachments'
import { listQueryParams } from './crud'

/**
 * Tenants are the scope boundary itself: scoped editors/viewers see exactly
 * their own tenant row and cannot create, rename, or delete tenants — only
 * global editors/admins may reshape the boundary (a scoped editor creating
 * tenants could otherwise escape its own scope).
 */
export const tenantsApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get('/', vValidator('query', TenantListQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		return c.json(
			await listTenants({
				...listQueryParams(query),
				group: query.group,
				scopeTenantIds: requestScope(c),
			}),
		)
	})
	.post(
		'/',
		requirePermissionMiddleware('edit'),
		vValidator('json', TenantCreateSchema, onValidationError),
		async (c) => {
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot create tenants') ??
				sendCreated(c, await createTenant(c.req.valid('json')))
			)
		},
	)
	.get('/context', async (c) => sendResult(c, await getTenantContext(requestScope(c))))
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const result = await getTenantPage(c.req.valid('param').id)
		if (Result.isError(result)) {
			return sendResult(c, result)
		}
		// A tenant row is "its own" tenant: scoped requesters see only theirs.
		return checkTenant(c, result.value.id) ?? c.json(result.value)
	})
	.patch(
		'/:id',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', TenantUpdateSchema, onValidationError),
		async (c) => {
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot rename tenants') ??
				sendResult(c, await updateTenant(c.req.valid('param').id, c.req.valid('json')))
			)
		},
	)
	// Customer logo: an image attachment of the tenant, shown on its page.
	// Changed like the other tenant edits (global scope only).
	.put(
		'/:id/logo',
		requirePermissionMiddleware('edit'),
		uploadLimit,
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('form', AttachmentFileReplaceSchema, onValidationError),
		async (c) => {
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot change tenant logos') ??
				sendResult(
					c,
					await setTenantLogo(
						c.req.valid('param').id,
						await uploadOf(c.req.valid('form').file),
						requestUser(c).id,
					),
				)
			)
		},
	)
	// Per-customer section texts of the document templates. Read with the
	// tenant's view; written by global users with edit.
	.get(
		'/:id/document-texts',
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', DocumentTextListQuerySchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				checkTenant(c, id) ??
				sendResult(c, await listDocumentTexts(id, c.req.valid('query').template))
			)
		},
	)
	.put(
		'/:id/document-texts/:template/:section',
		requirePermissionMiddleware('edit'),
		vValidator('param', DocumentTextParamsSchema, onValidationError),
		vValidator('json', DocumentTextBodySchema, onValidationError),
		async (c) => {
			const { id, template, section } = c.req.valid('param')
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot edit document texts') ??
				checkTenant(c, id) ??
				sendResult(
					c,
					await setDocumentText(
						id,
						template,
						section,
						c.req.valid('json').body,
						requestUser(c).id,
					),
				)
			)
		},
	)
	// Confirms a text is still correct: resets its review date.
	.post(
		'/:id/document-texts/:template/:section/review',
		requirePermissionMiddleware('edit'),
		vValidator('param', DocumentTextParamsSchema, onValidationError),
		async (c) => {
			const { id, template, section } = c.req.valid('param')
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot edit document texts') ??
				checkTenant(c, id) ??
				sendResult(c, await reviewDocumentText(id, template, section, requestUser(c).id))
			)
		},
	)
	.delete(
		'/:id/logo',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot change tenant logos') ??
				sendResult(c, await setTenantLogo(c.req.valid('param').id, null, requestUser(c).id))
			)
		},
	)
	.delete(
		'/:id',
		requirePermissionMiddleware('delete'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', DeleteQuerySchema, onValidationError),
		async (c) => {
			return (
				requireGlobalScope(c, 'Tenant-scoped users cannot delete tenants') ??
				sendResult(
					c,
					await deleteTenant(c.req.valid('param').id, c.req.valid('query').confirm),
				)
			)
		},
	)
