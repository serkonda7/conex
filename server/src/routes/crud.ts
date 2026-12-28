import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { type Context, Hono } from 'hono'
import { type DeleteQuery, DeleteQuerySchema } from 'shared/src/schemas'
import type * as v from 'valibot'
import type { TenantRefs } from '../authz'
import {
	checkRefs,
	checkTenant,
	checkUpdateTenant,
	listTenantScope,
	requireGlobalPermission,
	resolveCreateTenant,
	sendTenantRow,
} from '../authz'
import { authMiddleware } from '../middleware/auth'
import {
	requireGlobalPermissionMiddleware,
	requirePermissionMiddleware,
} from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCreated, sendResult } from '../util/result_response'

interface CrudOptions<Row> {
	listQuerySchema: v.GenericSchema
	createSchema: v.GenericSchema
	updateSchema: v.GenericSchema
	paramSchema: v.GenericSchema
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- factory bridges heterogeneous db signatures
	list: (params: any) => Promise<unknown>
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- factory bridges heterogeneous db signatures
	create: (input: any) => Promise<Result<unknown, Error>>
	get: (id: number) => Promise<Result<Row, Error>>
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- factory bridges heterogeneous db signatures
	update: (id: number, input: any) => Promise<Result<unknown, Error>>
	remove: (id: number, query: DeleteQuery) => Promise<Result<unknown, Error>>
	/**
	 * Rows whose tenant follows a parent (locations: their site): the tenant
	 * a create body gets, checked against the requester's scope instead of a
	 * `tenant_id` in the body. `undefined` when the parent is missing, which
	 * `create` then reports.
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- validated create bodies vary per entity
	createTenant?: (body: any) => Promise<number | null | undefined>
	/**
	 * Tenant-bearing rows a create body (`current` omitted) or an update body
	 * points at, for `checkRefs`; on update only the changed ones (`changedRef`).
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- validated bodies and rows vary per entity
	refs?: (body: any, current?: any) => TenantRefs
	/** Extra list filters picked from the validated query, e.g. `(q) => ({ group: q.group })`. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- validated query shapes vary per entity
	filters?: (query: any) => Record<string, unknown>
	/**
	 * Catalog create/update gate on the validated body, in place of global
	 * `edit`: a 403 response or null.
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- validated bodies vary per entity
	writeGate?: (c: Context, body: any) => Response | null
}

/** Paging and sorting fields shared by every sortable list query. */
export interface ListQueryParams {
	search: string
	page: number
	limit: number
	sort: string
	order: 'asc' | 'desc'
}

/** Extracts the shared paging/sorting params from a validated list query. */
export function listQueryParams<Q extends ListQueryParams>(
	query: Q,
): Pick<Q, 'search' | 'page' | 'limit' | 'sort' | 'order'> {
	return {
		search: query.search,
		page: query.page,
		limit: query.limit,
		sort: query.sort,
		order: query.order,
	}
}

interface ListQuery extends Record<string, unknown>, ListQueryParams {
	tenant?: number
	tenant_group?: number
}

/** Common list params plus the entity's extra filters. */
function listParams<Row>(opts: CrudOptions<Row>, query: ListQuery): Record<string, unknown> {
	return {
		...listQueryParams(query),
		...(opts.filters?.(query) ?? {}),
	}
}

/** Five-route tenant-bearing CRUD: list/create/get/patch/delete with shared gates. */
// Return type intentionally inferred — naming it erases chained-route generics
export function makeTenantApp(
	opts: CrudOptions<{ tenant_id: number | null } & Record<string, unknown>>,
) {
	return new Hono()
		.use(authMiddleware)
		.use(requirePermissionMiddleware('view'))
		.get('/', vValidator('query', opts.listQuerySchema, onValidationError), async (c) => {
			const query = c.req.valid('query') as ListQuery
			const scope = await listTenantScope(c, query.tenant, query.tenant_group)
			if (scope instanceof Response) {
				return scope
			}
			return c.json((await opts.list({ ...listParams(opts, query), ...scope })) as object)
		})
		.post(
			'/',
			requirePermissionMiddleware('edit'),
			vValidator('json', opts.createSchema, onValidationError),
			async (c) => {
				const body = c.req.valid('json') as Record<string, unknown> & {
					tenant_id?: number | null
				}
				const refsDenied = opts.refs ? await checkRefs(c, opts.refs(body)) : null
				if (refsDenied) {
					return refsDenied
				}
				if (opts.createTenant) {
					const derived = await opts.createTenant(body)
					return checkTenant(c, derived) ?? sendCreated(c, await opts.create(body))
				}
				const tenant = resolveCreateTenant(c, body.tenant_id)
				if (tenant instanceof Response) {
					return tenant
				}
				return sendCreated(c, await opts.create({ ...body, tenant_id: tenant }))
			},
		)
		.get('/:id', vValidator('param', opts.paramSchema, onValidationError), async (c) => {
			const { id } = c.req.valid('param') as { id: number }
			return sendTenantRow(c, await opts.get(id))
		})
		.patch(
			'/:id',
			requirePermissionMiddleware('edit'),
			vValidator('param', opts.paramSchema, onValidationError),
			vValidator('json', opts.updateSchema, onValidationError),
			async (c) => {
				const { id } = c.req.valid('param') as { id: number }
				const body = c.req.valid('json') as { tenant_id?: number | null }
				const current = await opts.get(id)
				if (Result.isError(current)) {
					return sendResult(c, current)
				}
				return (
					checkUpdateTenant(c, current.value.tenant_id, body.tenant_id) ??
					(opts.refs ? await checkRefs(c, opts.refs(body, current.value)) : null) ??
					sendResult(c, await opts.update(id, body))
				)
			},
		)
		.delete(
			'/:id',
			requirePermissionMiddleware('delete'),
			vValidator('param', opts.paramSchema, onValidationError),
			vValidator('query', DeleteQuerySchema, onValidationError),
			async (c) => {
				const { id } = c.req.valid('param') as { id: number }
				const current = await opts.get(id)
				if (Result.isError(current)) {
					return sendResult(c, current)
				}
				return (
					checkTenant(c, current.value.tenant_id) ??
					sendResult(c, await opts.remove(id, c.req.valid('query')))
				)
			},
		)
}

/** Five-route shared-catalog CRUD: readable by all, writable by global editors. */
// Return type intentionally inferred — naming it erases chained-route generics
export function makeCatalogApp(opts: CrudOptions<unknown>) {
	const writeGate = (c: Context, body: unknown): Response | null =>
		opts.writeGate ? opts.writeGate(c, body) : requireGlobalPermission(c, 'edit')
	return new Hono()
		.use(authMiddleware)
		.use(requirePermissionMiddleware('view'))
		.get('/', vValidator('query', opts.listQuerySchema, onValidationError), async (c) => {
			const query = c.req.valid('query') as ListQuery
			return c.json((await opts.list(listParams(opts, query))) as object)
		})
		.post('/', vValidator('json', opts.createSchema, onValidationError), async (c) => {
			const body = c.req.valid('json')
			const denied = writeGate(c, body)
			return denied ?? sendCreated(c, await opts.create(body))
		})
		.get('/:id', vValidator('param', opts.paramSchema, onValidationError), async (c) => {
			const { id } = c.req.valid('param') as { id: number }
			return sendResult(c, await opts.get(id))
		})
		.patch(
			'/:id',
			vValidator('param', opts.paramSchema, onValidationError),
			vValidator('json', opts.updateSchema, onValidationError),
			async (c) => {
				const { id } = c.req.valid('param') as { id: number }
				const body = c.req.valid('json')
				const denied = writeGate(c, body)
				return denied ?? sendResult(c, await opts.update(id, body))
			},
		)
		.delete(
			'/:id',
			requireGlobalPermissionMiddleware('delete'),
			vValidator('param', opts.paramSchema, onValidationError),
			async (c) => {
				const { id } = c.req.valid('param') as { id: number }
				return sendResult(c, await opts.remove(id, {}))
			},
		)
}
