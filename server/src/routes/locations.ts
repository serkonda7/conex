import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import {
	type DeleteQuery,
	EntityParamsSchema,
	type LocationCreate,
	LocationCreateSchema,
	type LocationListQuery,
	LocationListQuerySchema,
	LocationUpdateSchema,
} from 'shared/src/schemas'
import { checkTenant } from '../authz'
import { listDeskEmployees } from '../db/desks'
import { siteTenant } from '../db/owners'
import {
	createLocation,
	deleteLocation,
	getLocation,
	listLocations,
	updateLocation,
} from '../db/tenancy'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { makeTenantApp } from './crud'

const baseLocationsApp = makeTenantApp({
	listQuerySchema: LocationListQuerySchema,
	createSchema: LocationCreateSchema,
	updateSchema: LocationUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listLocations,
	create: createLocation,
	get: getLocation,
	update: updateLocation,
	// A location belongs to the tenant of its site.
	createTenant: (body: LocationCreate) => siteTenant(body.site_id),
	remove: (id: number, query: DeleteQuery) => deleteLocation(id, query.confirm === 'floorplan'),
	filters: (q: LocationListQuery) => ({
		site: q.site,
		parent: q.parent,
		type: q.type,
		search_type: q.search_type,
		has_floorplan: q.has_floorplan,
	}),
})

export const locationsApp = baseLocationsApp
	// The employees at a desk (empty for other location types).
	.get(
		'/:id/employees',
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const location = await getLocation(id)
			if (Result.isError(location)) {
				return sendResult(c, location)
			}
			return checkTenant(c, location.value.tenant_id) ?? c.json(await listDeskEmployees(id))
		},
	)
