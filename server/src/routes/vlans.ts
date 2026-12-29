import {
	EntityParamsSchema,
	VlanCreateSchema,
	VlanListQuerySchema,
	VlanUpdateSchema,
} from 'shared/src/schemas'
import { changedRef } from '../authz'
import { createVlan, deleteVlan, getVlan, listVlans, updateVlan } from '../db/vlans'
import { makeTenantApp } from './crud'

export const vlansApp = makeTenantApp({
	listQuerySchema: VlanListQuerySchema,
	createSchema: VlanCreateSchema,
	updateSchema: VlanUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listVlans,
	create: createVlan,
	get: getVlan,
	update: updateVlan,
	remove: deleteVlan,
	refs: (body: { site_id?: number | null }, current?: { site_id: number | null }) => ({
		site: changedRef(body.site_id, current?.site_id),
	}),
	filters: (q: { site?: number[] }) => ({ site: q.site }),
})
