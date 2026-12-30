import { vValidator } from '@hono/valibot-validator'
import { type Context, Hono } from 'hono'
import {
	type CableCreate,
	CableCreateSchema,
	CableListQuerySchema,
	CablePathCreateSchema,
	CableUpdateSchema,
	CsvImportBodySchema,
	EntityParamsSchema,
	TraceQuerySchema,
} from 'shared/src/schemas'
import { checkCable, checkTenant, loadScoped, requestScope } from '../authz'
import {
	type CableRow,
	connectCable,
	connectCables,
	deleteCable,
	getCableWithTenants,
	listCables,
	updateCable,
} from '../db/cables'
import { exportCablesCsv, importCablesCsv } from '../db/csv_transfer'
import { deviceTenant, interfaceTenant } from '../db/owners'
import { getCableTrace } from '../db/trace'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCsv } from '../util/http'
import { sendCreated, sendResult } from '../util/result_response'

/** Loads a cable the requester may access: the row, or the 404/403 response. */
async function loadCable(c: Context, id: number): Promise<CableRow | Response> {
	const loaded = await loadScoped(c, await getCableWithTenants(id), (found) =>
		checkCable(c, found.tenants),
	)
	return loaded instanceof Response ? loaded : loaded.cable
}

/** 403 when an end of the new cable is outside the scope; missing ends fall through to the service 404. */
async function checkNewCable(c: Context, input: CableCreate): Promise<Response | null> {
	const tenantA = await interfaceTenant(input.a_interface_id)
	const tenantB = await interfaceTenant(input.b_interface_id)
	return tenantA !== undefined && tenantB !== undefined ? checkCable(c, [tenantA, tenantB]) : null
}

/**
 * Cables carry no tenant of their own: every gate follows both endpoint
 * devices (see `authz.ts` `canAccessCable`). Listing is scope-filtered in
 * SQL; single-object routes resolve the endpoints (`undefined` = gone, fall
 * through to the service 404).
 */
export const cablesApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get('/', vValidator('query', CableListQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		const denied =
			(query.device !== undefined
				? checkTenant(c, await deviceTenant(query.device))
				: null) ??
			(query.interface !== undefined
				? checkTenant(c, await interfaceTenant(query.interface))
				: null)
		if (denied) {
			return denied
		}
		return c.json(
			await listCables({
				search: query.search,
				page: query.page,
				limit: query.limit,
				status: query.status,
				interface: query.interface,
				device: query.device,
				scopeTenantIds: requestScope(c),
			}),
		)
	})
	.post(
		'/',
		requirePermissionMiddleware('edit'),
		vValidator('json', CableCreateSchema, onValidationError),
		async (c) => {
			const body = c.req.valid('json')
			return (await checkNewCable(c, body)) ?? sendCreated(c, await connectCable(body))
		},
	)
	.post(
		'/path',
		requirePermissionMiddleware('edit'),
		vValidator('json', CablePathCreateSchema, onValidationError),
		async (c) => {
			const { cables } = c.req.valid('json')
			for (const cable of cables) {
				const denied = await checkNewCable(c, cable)
				if (denied) {
					return denied
				}
			}
			return sendCreated(c, await connectCables(cables))
		},
	)
	// CSV transfer (registered before `/:id` so the literal paths win).
	.get('/export', async (c) => {
		return sendCsv(c, await exportCablesCsv(requestScope(c)), 'cables.csv')
	})
	.post(
		'/import',
		requirePermissionMiddleware('edit'),
		vValidator('json', CsvImportBodySchema, onValidationError),
		async (c) => {
			return sendCreated(c, await importCablesCsv(c.req.valid('json').csv, requestScope(c)))
		},
	)
	.get(
		'/:id/trace',
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', TraceQuerySchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const cable = await loadCable(c, id)
			if (cable instanceof Response) {
				return cable
			}
			return sendResult(
				c,
				await getCableTrace(id, c.req.valid('query').depth, requestScope(c)),
			)
		},
	)
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const cable = await loadCable(c, c.req.valid('param').id)
		if (cable instanceof Response) {
			return cable
		}
		return c.json(cable)
	})
	.patch(
		'/:id',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', CableUpdateSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const cable = await loadCable(c, id)
			if (cable instanceof Response) {
				return cable
			}
			return sendResult(c, await updateCable(id, c.req.valid('json')))
		},
	)
	.delete(
		'/:id',
		requirePermissionMiddleware('delete'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const cable = await loadCable(c, id)
			if (cable instanceof Response) {
				return cable
			}
			return sendResult(c, await deleteCable(id))
		},
	)
