import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import {
	type DeleteQuery,
	EntityParamsSchema,
	SiteCreateSchema,
	SiteListQuerySchema,
	SiteUpdateSchema,
} from 'shared/src/schemas'
import { changedRef, checkTenant } from '../authz'
import {
	createSite,
	deleteSite,
	getSite,
	getSiteCounts,
	listSites,
	updateSite,
} from '../db/tenancy'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { makeTenantApp } from './crud'

export const sitesApp = makeTenantApp({
	listQuerySchema: SiteListQuerySchema,
	createSchema: SiteCreateSchema,
	updateSchema: SiteUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listSites,
	create: createSite,
	get: getSite,
	update: updateSite,
	remove: (id: number, query: DeleteQuery) => deleteSite(id, query.confirm),
	refs: (
		body: { site_group_id?: number | null },
		current?: { site_group_id: number | null },
	) => ({
		site_group: changedRef(body.site_group_id, current?.site_group_id),
	}),
	filters: (q: { group?: number[]; has_floorplan?: boolean }) => ({
		group: q.group,
		has_floorplan: q.has_floorplan,
	}),
})
	// Object counts of the detail page's stat strip.
	.get('/:id/counts', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const id = c.req.valid('param').id
		const site = await getSite(id)
		if (Result.isError(site)) {
			return sendResult(c, site)
		}
		return checkTenant(c, site.value.tenant_id) ?? sendResult(c, await getSiteCounts(id))
	})
