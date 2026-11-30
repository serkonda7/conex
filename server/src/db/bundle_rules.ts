/**
 * Managed-bundle rules against the inventory: which devices, VMs and
 * employees fall under which bundle (billing, the rule preview, a device's
 * service) and the delete guards of the catalog rows the rules reference.
 */
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm'
import { type BundleRuleSubject, matchesBundleRules } from 'shared/src/bundle_rules'
import type {
	BundleMatchJson,
	BundlePreview,
	BundleRuleIdField,
	BundleRules,
	DeviceServiceJson,
} from 'shared/src/schemas'
import {
	device_roles,
	device_types,
	devices,
	employee_tenants,
	employees,
	external_links,
	managed_bundles,
	manufacturers,
	service_levels,
	sites,
	tenant_bundles,
	tenants,
	virtual_machines,
} from '../schema'
import { getDb } from './connection'
import type { Page } from './list'
import { pageOf } from './list'

/** A device, VM or employee with what rules test and what the preview shows. */
export interface RuleObject extends BundleRuleSubject {
	id: number
	name: string
	/** Devices only. */
	device_type_id: number | null
	/** Of the device, or of the host device of a VM; null for employees. */
	site_id: number | null
	/** Devices and VMs: their status; employees: `active` / `inactive`. */
	status: string
	/** Employees: their primary tenant. */
	tenant_id: number | null
	/** Null for employees. */
	device_role_id: number | null
	/** VMs only: null = hostless. */
	host_device_id: number | null
}

/**
 * Which objects to load: a status filter (employees: `active` /
 * `inactive`) and/or one device, VM or employee.
 */
interface ObjectFilter {
	statuses?: readonly string[]
	device?: number
	vm?: number
	employee?: number
}

/** Each role's id followed by its ancestors' (cycle-safe). */
async function roleLineages(): Promise<Map<number, number[]>> {
	const rows = await getDb()
		.select({ id: device_roles.id, parent_id: device_roles.parent_id })
		.from(device_roles)
	const parent = new Map(rows.map((r) => [r.id, r.parent_id]))
	const out = new Map<number, number[]>()
	for (const { id } of rows) {
		const line: number[] = []
		let at: number | null | undefined = id
		while (at != null && !line.includes(at)) {
			line.push(at)
			at = parent.get(at)
		}
		out.set(id, line)
	}
	return out
}

/**
 * Devices, VMs and employees as rule subjects; VMs take the site of their
 * host, employees the tenant of their primary membership.
 */
export async function loadRuleObjects(filter: ObjectFilter = {}): Promise<RuleObject[]> {
	const db = getDb()
	const lineages = await roleLineages()
	const single =
		filter.device !== undefined || filter.vm !== undefined || filter.employee !== undefined
	const load = (kind: 'device' | 'vm' | 'employee'): boolean =>
		!single || filter[kind] !== undefined
	const deviceRows = !load('device')
		? []
		: await db
				.select({
					id: devices.id,
					name: devices.name,
					status: devices.status,
					tenant_id: devices.tenant_id,
					device_role_id: devices.device_role_id,
					device_type_id: devices.device_type_id,
					manufacturer_id: device_types.manufacturer_id,
					site_id: devices.site_id,
					backed_up: devices.backed_up,
				})
				.from(devices)
				.innerJoin(device_types, eq(device_types.id, devices.device_type_id))
				.where(
					and(
						filter.statuses ? inArray(devices.status, [...filter.statuses]) : undefined,
						filter.device === undefined ? undefined : eq(devices.id, filter.device),
					),
				)
	const vmRows = !load('vm')
		? []
		: await db
				.select({
					id: virtual_machines.id,
					name: virtual_machines.name,
					status: virtual_machines.status,
					tenant_id: virtual_machines.tenant_id,
					device_role_id: virtual_machines.device_role_id,
					host_device_id: virtual_machines.host_device_id,
					site_id: devices.site_id,
					backed_up: virtual_machines.backed_up,
				})
				.from(virtual_machines)
				.leftJoin(devices, eq(devices.id, virtual_machines.host_device_id))
				.where(
					and(
						filter.statuses
							? inArray(virtual_machines.status, [...filter.statuses])
							: undefined,
						filter.vm === undefined ? undefined : eq(virtual_machines.id, filter.vm),
					),
				)
	const roleIds = (roleId: number): number[] => lineages.get(roleId) ?? [roleId]
	return [
		...deviceRows.map(
			(d): RuleObject => ({
				...d,
				kind: 'device',
				role_ids: roleIds(d.device_role_id),
				backed_up: d.backed_up === 1,
				m365_linked: null,
				host_device_id: null,
			}),
		),
		...vmRows.map(
			(v): RuleObject => ({
				...v,
				kind: 'vm',
				role_ids: roleIds(v.device_role_id),
				device_type_id: null,
				manufacturer_id: null,
				backed_up: v.backed_up === 1,
				m365_linked: null,
			}),
		),
		...(load('employee') ? await loadEmployeeObjects(filter) : []),
	]
}

/**
 * Employees as rule subjects: every one, or the one with id
 * `filter.employee`; with `filter.statuses`, only those in `active` /
 * `inactive` (so billing and the preview skip inactive employees).
 */
async function loadEmployeeObjects(filter: ObjectFilter): Promise<RuleObject[]> {
	const db = getDb()
	const only = filter.employee
	const actives = filter.statuses
		? (['active', 'inactive'] as const)
				.filter((s) => filter.statuses?.includes(s))
				.map((s) => (s === 'active' ? 1 : 0))
		: undefined
	const [rows, memberships, links] = await Promise.all([
		db
			.select({ id: employees.id, name: employees.name, active: employees.active })
			.from(employees)
			.where(
				and(
					only === undefined ? undefined : eq(employees.id, only),
					actives === undefined ? undefined : inArray(employees.active, actives),
				),
			),
		db
			.select({
				employee_id: employee_tenants.employee_id,
				tenant_id: employee_tenants.tenant_id,
			})
			.from(employee_tenants)
			.where(only === undefined ? undefined : eq(employee_tenants.employee_id, only))
			// Descending, so the primary (lowest position) membership is set last.
			.orderBy(desc(employee_tenants.position), desc(employee_tenants.tenant_id)),
		db
			.select({ employee_id: external_links.entity_id })
			.from(external_links)
			.where(
				and(
					eq(external_links.provider, 'm365'),
					eq(external_links.entity_type, 'employee'),
					eq(external_links.state, 'linked'),
					only === undefined ? undefined : eq(external_links.entity_id, only),
				),
			),
	])
	const primaryTenant = new Map(memberships.map((m) => [m.employee_id, m.tenant_id]))
	const linked = new Set(links.map((l) => l.employee_id))
	return rows.map(
		(e): RuleObject => ({
			kind: 'employee',
			id: e.id,
			name: e.name,
			status: e.active === 1 ? 'active' : 'inactive',
			tenant_id: primaryTenant.get(e.id) ?? null,
			device_role_id: null,
			role_ids: [],
			device_type_id: null,
			manufacturer_id: null,
			site_id: null,
			host_device_id: null,
			backed_up: null,
			m365_linked: linked.has(e.id),
		}),
	)
}

/** Every bundle with its rules, by name. */
export function loadBundleRules(): Promise<
	{ id: number; name: string; device_rules: BundleRules }[]
> {
	return getDb()
		.select({
			id: managed_bundles.id,
			name: managed_bundles.name,
			device_rules: managed_bundles.device_rules,
		})
		.from(managed_bundles)
		.orderBy(asc(managed_bundles.name), asc(managed_bundles.id))
}

/** Device and VM statuses the preview lists: the billed ones (`BILLABLE_STATUSES`). */
const PREVIEW_STATUSES = ['active', 'staged']

/**
 * The billable objects `input.device_rules` match, sorted by name.
 * `scopeTenantIds` (tenant-scoped users; undefined when global) hides
 * objects of other tenants and those without tenant.
 */
export async function previewBundleRules(
	input: BundlePreview,
	scopeTenantIds: readonly number[] | undefined,
): Promise<Page<BundleMatchJson>> {
	const params = { search: input.search, page: input.page, limit: input.limit }
	if (input.device_rules.length === 0) {
		return pageOf([], 0, params)
	}
	const search = input.search.toLocaleLowerCase()
	const scope = scopeTenantIds === undefined ? null : new Set(scopeTenantIds)
	const matching = (await loadRuleObjects({ statuses: PREVIEW_STATUSES }))
		.filter(
			(o) =>
				(scope === null || (o.tenant_id !== null && scope.has(o.tenant_id))) &&
				(search === '' || o.name.toLocaleLowerCase().includes(search)) &&
				matchesBundleRules(input.device_rules, o),
		)
		.sort(
			(a, b) =>
				a.name.localeCompare(b.name, undefined, { numeric: true }) ||
				a.kind.localeCompare(b.kind) ||
				a.id - b.id,
		)
	const offset = (input.page - 1) * input.limit
	const slice = matching.slice(offset, offset + input.limit)
	return pageOf(await describe(slice), matching.length, params)
}

/** Names of the roles, types, sites and tenants of `objects`, for the preview rows. */
async function describe(objects: RuleObject[]): Promise<BundleMatchJson[]> {
	if (objects.length === 0) {
		return []
	}
	const db = getDb()
	const ids = (pick: (o: RuleObject) => number | null): number[] => [
		...new Set(objects.map(pick).filter((id): id is number => id !== null)),
	]
	const named = async (
		rows: Promise<{ id: number; name: string }[]>,
	): Promise<Map<number, string>> => new Map((await rows).map((r) => [r.id, r.name]))
	const roleIds = ids((o) => o.device_role_id)
	const typeIds = ids((o) => o.device_type_id)
	const siteIds = ids((o) => o.site_id)
	const tenantIds = ids((o) => o.tenant_id)
	const [roles, types, siteNames, tenantNames] = await Promise.all([
		roleIds.length === 0
			? new Map<number, string>()
			: named(
					db
						.select({ id: device_roles.id, name: device_roles.name })
						.from(device_roles)
						.where(inArray(device_roles.id, roleIds)),
				),
		typeIds.length === 0
			? new Map<number, string>()
			: named(
					db
						.select({
							id: device_types.id,
							name: sql<string>`${manufacturers.name} || ' ' || ${device_types.model}`,
						})
						.from(device_types)
						.innerJoin(
							manufacturers,
							eq(manufacturers.id, device_types.manufacturer_id),
						)
						.where(inArray(device_types.id, typeIds)),
				),
		siteIds.length === 0
			? new Map<number, string>()
			: named(
					db
						.select({ id: sites.id, name: sites.name })
						.from(sites)
						.where(inArray(sites.id, siteIds)),
				),
		tenantIds.length === 0
			? new Map<number, string>()
			: named(
					db
						.select({ id: tenants.id, name: tenants.name })
						.from(tenants)
						.where(inArray(tenants.id, tenantIds)),
				),
	])
	return objects.map((o) => ({
		kind: o.kind,
		id: o.id,
		name: o.name,
		status: o.status,
		device_role_id: o.device_role_id,
		device_role_name: o.device_role_id === null ? null : (roles.get(o.device_role_id) ?? ''),
		device_type: o.device_type_id === null ? null : (types.get(o.device_type_id) ?? null),
		site_name: o.site_id === null ? null : (siteNames.get(o.site_id) ?? null),
		tenant_id: o.tenant_id,
		tenant_name: o.tenant_id === null ? null : (tenantNames.get(o.tenant_id) ?? null),
	}))
}

/**
 * Managed service of a device, VM or employee: every bundle whose rules
 * match it, with the SLA its tenant (an employee's primary one) contracted
 * for that bundle (null without tenant or contract). Empty when the object
 * does not exist.
 */
export async function serviceOf(
	target: { device: number } | { vm: number } | { employee: number },
): Promise<DeviceServiceJson> {
	const [object] = await loadRuleObjects(target)
	if (!object) {
		return { bundles: [] }
	}
	const bundles = (await loadBundleRules()).filter((b) =>
		matchesBundleRules(b.device_rules, object),
	)
	const contracts =
		object.tenant_id === null || bundles.length === 0
			? []
			: await getDb()
					.select({
						bundle_id: tenant_bundles.managed_bundle_id,
						id: service_levels.id,
						name: service_levels.name,
					})
					.from(tenant_bundles)
					.innerJoin(
						service_levels,
						eq(service_levels.id, tenant_bundles.service_level_id),
					)
					.where(eq(tenant_bundles.tenant_id, object.tenant_id))
	const levelOf = new Map(contracts.map((c) => [c.bundle_id, { id: c.id, name: c.name }]))
	return {
		bundles: bundles.map((b) => ({
			id: b.id,
			name: b.name,
			service_level: levelOf.get(b.id) ?? null,
		})),
	}
}

/** A bundle whose rules reference `id` in `field` (for `checkNoDependents`). */
export function ruleReferences(field: BundleRuleIdField, id: number): SQL {
	return sql`jsonb_path_exists(${managed_bundles.device_rules}, '$[*].conditions[*] ? (@.field == $f && @.ids[*] == $id)', jsonb_build_object('f', ${field}::text, 'id', ${id}::integer))`
}

/** Delete guard entry: blocked while a bundle rule references the row. */
export function ruleDependent(
	field: BundleRuleIdField,
	id: number,
	message: string,
): [typeof managed_bundles, SQL, string] {
	return [managed_bundles, ruleReferences(field, id), message]
}

/** Every id the rules reference must exist, per field. */
export async function checkRuleIds(rules: BundleRules): Promise<string | null> {
	const db = getDb()
	const wanted = new Map<BundleRuleIdField, Set<number>>()
	for (const c of rules.flatMap((group) => group.conditions)) {
		if ('ids' in c) {
			const set = wanted.get(c.field) ?? new Set<number>()
			for (const id of c.ids) {
				set.add(id)
			}
			wanted.set(c.field, set)
		}
	}
	const tables = {
		device_role: [device_roles, 'Device role not found'],
		manufacturer: [manufacturers, 'Manufacturer not found'],
	} as const
	for (const [field, set] of wanted) {
		const [table, message] = tables[field]
		const ids = [...set]
		const found = await db.select({ id: table.id }).from(table).where(inArray(table.id, ids))
		if (found.length !== ids.length) {
			return message
		}
	}
	return null
}
