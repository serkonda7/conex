import {
	type DeleteQuery,
	EntityParamsSchema,
	SiteCreateSchema,
	SiteListQuerySchema,
	SiteUpdateSchema,
} from 'shared/src/schemas'
import { createSite, deleteSite, getSite, listSites, updateSite } from '../db/tenancy'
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
	filters: (q: { group?: number[]; has_floorplan?: boolean }) => ({
		group: q.group,
		has_floorplan: q.has_floorplan,
	}),
})
