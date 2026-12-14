import { vValidator } from '@hono/valibot-validator'
import type { Context } from 'hono'
import {
	BundlePreviewSchema,
	EntityParamsSchema,
	type ManagedBundleCreate,
	ManagedBundleCreateSchema,
	ManagedBundleListQuerySchema,
	type ManagedBundleUpdate,
	ManagedBundleUpdateSchema,
	PriorityCreateSchema,
	PriorityListQuerySchema,
	PriorityUpdateSchema,
	ServiceLevelCreateSchema,
	ServiceLevelListQuerySchema,
	ServiceLevelUpdateSchema,
} from 'shared/src/schemas'
import { requestScope, requireGlobalPermission } from '../authz'
import { previewBundleRules } from '../db/bundle_rules'
import {
	createManagedBundle,
	createPriority,
	createServiceLevel,
	deleteManagedBundle,
	deletePriority,
	deleteServiceLevel,
	getManagedBundle,
	getPriority,
	getServiceLevel,
	listManagedBundles,
	listPriorities,
	listServiceLevels,
	updateManagedBundle,
	updatePriority,
	updateServiceLevel,
} from '../db/service_catalog'
import { onValidationError } from '../middleware/validation'
import { makeCatalogApp } from './crud'

/**
 * Service catalog (priorities, service levels, managed bundles) is shared
 * catalog data (no tenant column): readable by every authenticated user,
 * writable only by global editors/admins, so a tenant-scoped editor cannot
 * change the SLA terms other tenants are bound to.
 */
export const prioritiesApp = makeCatalogApp({
	listQuerySchema: PriorityListQuerySchema,
	createSchema: PriorityCreateSchema,
	updateSchema: PriorityUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listPriorities,
	create: createPriority,
	get: getPriority,
	update: updatePriority,
	remove: deletePriority,
})

export const serviceLevelsApp = makeCatalogApp({
	listQuerySchema: ServiceLevelListQuerySchema,
	createSchema: ServiceLevelCreateSchema,
	updateSchema: ServiceLevelUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listServiceLevels,
	create: createServiceLevel,
	get: getServiceLevel,
	update: updateServiceLevel,
	remove: deleteServiceLevel,
})

/**
 * Bundle writes: the rules (which objects a bundle bills) and the billing
 * metrics (base price) need global `billing.manage`, every other field global
 * `edit`; a body with only those needs no `edit`.
 */
function bundleWriteGate(
	c: Context,
	{ device_rules, billing_metrics, ...rest }: ManagedBundleCreate | ManagedBundleUpdate,
): Response | null {
	const set = (list: readonly unknown[] | undefined): boolean =>
		list !== undefined && (c.req.method === 'PATCH' || list.length > 0)
	const rules = set(device_rules) || set(billing_metrics)
	const other = c.req.method === 'POST' || Object.values(rest).some((v) => v !== undefined)
	return (
		(rules ? requireGlobalPermission(c, 'billing.manage') : null) ??
		(other ? requireGlobalPermission(c, 'edit') : null)
	)
}

export const managedBundlesApp = makeCatalogApp({
	writeGate: bundleWriteGate,
	listQuerySchema: ManagedBundleListQuerySchema,
	createSchema: ManagedBundleCreateSchema,
	updateSchema: ManagedBundleUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listManagedBundles,
	create: createManagedBundle,
	get: getManagedBundle,
	update: updateManagedBundle,
	remove: deleteManagedBundle,
})
	// Objects that (unsaved) rules match, limited to the requester's tenants.
	.post('/preview', vValidator('json', BundlePreviewSchema, onValidationError), async (c) =>
		c.json(await previewBundleRules(c.req.valid('json'), requestScope(c))),
	)
