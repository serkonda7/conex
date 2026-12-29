import { vValidator } from '@hono/valibot-validator'
import { type Context, Hono } from 'hono'
import {
	EntityParamsSchema,
	FloorplanDrawingCreateSchema,
	FloorplanDrawingListQuerySchema,
	FloorplanDrawingMoveSchema,
	FloorplanDrawingOwnerQuerySchema,
	FloorplanDrawingPutSchema,
	FloorplanLinksQuerySchema,
	FloorplanOutletsQuerySchema,
} from 'shared/src/schemas'
import { checkTenant, listTenantScope, loadScoped, requestScope } from '../authz'
import {
	createDrawing,
	deleteDrawing,
	getDrawing,
	getDrawingRef,
	getDrawingWithTenant,
	listDrawingCandidates,
	listDrawingLocations,
	listDrawingStack,
	listDrawings,
	moveDrawing,
	putDrawing,
} from '../db/floorplan_drawings'
import { listFloorplanLinks, listOutlets } from '../db/floorplan_markers'
import { listDrawingOccupants } from '../db/floorplan_occupants'
import { deviceTenant, interfaceTenant, ownerTenant, rackTenant } from '../db/owners'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCreated, sendResult } from '../util/result_response'
import { listQueryParams } from './crud'

/** Gates a drawn plan by its owner's tenant: `null` when the requester may access it. */
async function gateDrawing(c: Context, id: number): Promise<Response | null> {
	const loaded = await loadScoped(c, await getDrawingWithTenant(id), (found) =>
		checkTenant(c, found.tenant),
	)
	return loaded instanceof Response ? loaded : null
}

/**
 * Floor plans of sites and locations. Tenant scope comes from the owning
 * site or location; markers are further filtered to the requester's scope
 * by the service.
 */
export const floorplanDrawingsApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get(
		'/',
		vValidator('query', FloorplanDrawingListQuerySchema, onValidationError),
		async (c) => {
			const query = c.req.valid('query')
			const scope = await listTenantScope(c, query.tenant, query.tenant_group)
			if (scope instanceof Response) {
				return scope
			}
			return c.json(
				await listDrawings({ ...listQueryParams(query), site: query.site, ...scope }),
			)
		},
	)
	.get(
		'/owner',
		vValidator('query', FloorplanDrawingOwnerQuerySchema, onValidationError),
		async (c) => {
			const query = c.req.valid('query')
			const owner =
				query.site !== undefined ? { site_id: query.site } : { location_id: query.location }
			return (
				checkTenant(c, await ownerTenant(owner)) ??
				sendResult(c, await getDrawingRef(owner))
			)
		},
	)
	.get(
		'/outlets',
		vValidator('query', FloorplanOutletsQuerySchema, onValidationError),
		async (c) => {
			const { device } = c.req.valid('query')
			return (
				checkTenant(c, await deviceTenant(device)) ??
				c.json(await listOutlets(device, requestScope(c)))
			)
		},
	)
	.get('/links', vValidator('query', FloorplanLinksQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		const tenant =
			query.location !== undefined
				? await ownerTenant({ location_id: query.location })
				: query.rack !== undefined
					? await rackTenant(query.rack)
					: query.interface !== undefined
						? await interfaceTenant(query.interface)
						: await deviceTenant(query.device ?? 0)
		return checkTenant(c, tenant) ?? c.json(await listFloorplanLinks(query, requestScope(c)))
	})
	.post(
		'/',
		requirePermissionMiddleware('edit'),
		vValidator('json', FloorplanDrawingCreateSchema, onValidationError),
		async (c) => {
			const body = c.req.valid('json')
			return (
				checkTenant(
					c,
					await ownerTenant({ site_id: body.site_id, location_id: body.location_id }),
				) ?? sendCreated(c, await createDrawing(body))
			)
		},
	)
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const id = c.req.valid('param').id
		return (await gateDrawing(c, id)) ?? sendResult(c, await getDrawing(id, requestScope(c)))
	})
	.put(
		'/:id',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', FloorplanDrawingPutSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				(await gateDrawing(c, id)) ??
				sendResult(c, await putDrawing(id, c.req.valid('json'), requestScope(c)))
			)
		},
	)
	.post(
		'/:id/move',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', FloorplanDrawingMoveSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const target = c.req.valid('json')
			const owner =
				target.site_id !== undefined
					? { site_id: target.site_id }
					: { location_id: target.location_id }
			return (
				(await gateDrawing(c, id)) ??
				checkTenant(c, await ownerTenant(owner)) ??
				sendResult(c, await moveDrawing(id, owner, requestScope(c)))
			)
		},
	)
	.get(
		'/:id/candidates',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				(await gateDrawing(c, id)) ??
				sendResult(c, await listDrawingCandidates(id, requestScope(c)))
			)
		},
	)
	.get(
		'/:id/locations',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				(await gateDrawing(c, id)) ??
				sendResult(c, await listDrawingLocations(id, requestScope(c)))
			)
		},
	)
	.get('/:id/stack', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const id = c.req.valid('param').id
		return (
			(await gateDrawing(c, id)) ?? sendResult(c, await listDrawingStack(id, requestScope(c)))
		)
	})
	// Employees at desks, like `/locations/:id/employees`: `view`, desks in scope.
	.get(
		'/:id/occupants',
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				(await gateDrawing(c, id)) ??
				sendResult(c, await listDrawingOccupants(id, requestScope(c)))
			)
		},
	)
	.delete(
		'/:id',
		requirePermissionMiddleware('delete'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (await gateDrawing(c, id)) ?? sendResult(c, await deleteDrawing(id))
		},
	)
