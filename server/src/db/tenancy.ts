import { Result } from 'better-result'
import {
	and,
	asc,
	count,
	eq,
	getTableColumns,
	inArray,
	isNotNull,
	isNull,
	ne,
	notExists,
	notInArray,
	or,
	type SQL,
	sql,
} from 'drizzle-orm'
import {
	type DeleteQuery,
	LOCATION_TYPES,
	type LocationCreate,
	type LocationType,
	type LocationUpdate,
	MAX_LOCATION_DEPTH,
	MAX_PAGE_SIZE,
	type SiteCreate,
	type SiteGroupCreate,
	type SiteGroupUpdate,
	type SiteUpdate,
	type TenantBundle,
	type TenantBundleJson,
	type TenantContextJson,
	type TenantCreate,
	type TenantGroupCreate,
	type TenantGroupUpdate,
	type TenantUpdate,
} from 'shared/src/schemas'
import {
	api_tokens,
	clusters,
	device_roles,
	devices,
	employee_tenants,
	employees,
	floorplan_drawing_placements,
	floorplan_drawings,
	interfaces,
	locations,
	managed_bundles,
	racks,
	service_levels,
	site_groups,
	sites,
	subnets,
	tenant_bundles,
	tenant_contacts,
	tenant_groups,
	tenants,
	user_tenants,
	virtual_machines,
	vlans,
	wireless_networks,
} from '../schema'
import {
	buildChildrenMap,
	buildParentMap,
	createsCycle,
	depthOf,
	maxDescendantOffset,
	sortHierarchically,
	subtreeIds,
	withTreeLinks,
} from '../services/hierarchy'
import { removeAttachmentFiles } from '../storage'
import {
	type AttachmentRow,
	type AttachmentUpload,
	deleteOwnerAttachments,
	setLogo,
} from './attachments'
import { logCreate, logDelete, logDeletes, logUpdate, logUpdates } from './changelog'
import { getDb, withTransaction } from './connection'
import { type TenantContactPersonJson, tenantContactPersonsOf } from './contacts'
import {
	checkDeskEmployees,
	hasDeskEmployees,
	listDeskEmployees,
	writeDeskEmployees,
} from './desks'
import { listEmployeesByIds, syncGroupMemberships } from './employees'
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from './errors'
import { deleteExternalLinks } from './external_links'
import {
	checkContentsDelete,
	checkFloorplanDelete,
	inferOutletLocations,
	linkingPlans,
	outletPlacedSql,
	plansLinking,
	prunePlacements,
} from './floorplan_markers'
import {
	allIdsExist,
	checkExists,
	checkNoDependents,
	checkTenantExists,
	countWhere,
	errOf,
	exists,
	findById,
	inScope,
	insertedId,
	inTenants,
	isPatchEmpty,
	isTaken,
	type ListParams,
	offsetOf,
	orderOf,
	type Page,
	pageOf,
	pageRows,
	pickDefined,
	relatedValue,
	scopeCondition,
	searchCondition,
	subquery,
	type TenantFilterParams,
	tenantConditions,
	tryWrite,
} from './list'
import { siteTenant } from './owners'

export type TenantGroupRow = typeof tenant_groups.$inferSelect
export type TenantRow = typeof tenants.$inferSelect
/** A tenant with its contracted bundles, sorted by bundle name. */
export type TenantDetail = TenantRow & {
	bundles: TenantBundleJson[]
}

/**
 * Objects of a tenant, counted for the stat strip of its detail page. The
 * device counts include the role's virtual machines, like the device list
 * filtered by role alone; devices, VMs and employees count only active ones.
 */
export interface TenantCounts {
	/** Devices of the built-in `pc` role and its child roles. */
	pcs: number
	/** Devices of the built-in `server` role and its child roles. */
	servers: number
	/** Devices of the built-in `switch`, `ap`, `firewall` and `modem` roles and their child roles. */
	network_devices: number
	/** Devices of every other role. */
	other_devices: number
	/** Role filters of the device list matching each device count. */
	device_roles: { pc: number[]; server: number[]; network: number[]; other: number[] }
	racks: number
	employees: number
	site_groups: number
}

/** Tenant detail page: the tenant, its object counts and its contact persons' details. */
export type TenantPage = TenantDetail & {
	contacts: TenantContactPersonJson[]
	counts: TenantCounts
}
export type SiteRow = typeof sites.$inferSelect

/** Objects of a site, counted for the stat strip of its detail page. */
export type SiteCounts = Pick<
	TenantCounts,
	'pcs' | 'servers' | 'network_devices' | 'other_devices' | 'device_roles' | 'racks'
> & { locations: number }
export type SiteGroupRow = typeof site_groups.$inferSelect
export type LocationRow = typeof locations.$inferSelect

/**
 * List row: `child_count` and `ancestor_ids` (root first) refer to the
 * filtered tree, so the client can collapse rows across pages. `path` is
 * different: the names of all ancestors in the site (root first), filtered
 * or not, leaving out those outside the requester's tenant scope.
 */
export type LocationListRow = LocationRow & {
	site_name: string
	tenant_name: string
	/** The location's own floor plan. */
	floorplan_id: number | null
	/** Without its own: a plan whose room, desk or desk group links to it. */
	linked_floorplan: { id: number; owner_name: string } | null
	depth: number
	child_count: number
	ancestor_ids: number[]
	path: string[]
}

export interface TenantListParams extends ListParams {
	/** Only tenants of these tenant groups. */
	group?: number[]
	sort: 'name' | 'customer_number' | 'group' | 'sites' | 'racks' | 'devices'
	order: 'asc' | 'desc'
	/**
	 * Tenant scope for scoped editors/viewers: restricts the list to these
	 * tenants only (tenants have no shared `NULL` row).
	 * `undefined` means unconstrained (admin or global user).
	 */
	scopeTenantIds?: readonly number[]
}

/** One tenant row for the list view, with NetBox-style related-object counts. */
export interface TenantListItem extends TenantRow {
	site_count: number
	rack_count: number
	device_count: number
}

// ---------------------------------------------------------------------------
// Tenant groups (flat, no nesting; they bundle tenants but own no inventory)
// ---------------------------------------------------------------------------

export interface TenantGroupListParams extends ListParams {
	sort: 'name' | 'description' | 'tenants'
	order: 'asc' | 'desc'
	/**
	 * Tenant scope for scoped editors/viewers: restricts the list to the
	 * groups containing one of these tenants. `undefined` means unconstrained.
	 */
	scopeTenantIds?: readonly number[]
}

/** One tenant group row for the list view, with its member count. */
export interface TenantGroupListItem extends TenantGroupRow {
	tenant_count: number
}

function groupScope(scope?: readonly number[]): SQL | undefined {
	return scope !== undefined
		? sql`${tenant_groups.id} IN (SELECT ${tenants.tenant_group_id} FROM ${tenants} WHERE ${inTenants(tenants.id, scope)})`
		: undefined
}

/** Same ordering, scope and 200-row picker limit as the list endpoints. */
export function getTenantContext(
	scope?: readonly number[],
): Promise<Result<TenantContextJson, Error>> {
	return Result.tryPromise({
		try: async () => {
			const db = getDb()
			const [rows, groups] = await Promise.all([
				db
					.select({
						id: tenants.id,
						name: tenants.name,
						tenant_group_id: tenants.tenant_group_id,
					})
					.from(tenants)
					.where(scopeCondition(tenants.id, scope))
					.orderBy(tenants.name, tenants.id)
					.limit(MAX_PAGE_SIZE),
				db
					.select({ id: tenant_groups.id, name: tenant_groups.name })
					.from(tenant_groups)
					.where(groupScope(scope))
					.orderBy(tenant_groups.name, tenant_groups.id)
					.limit(MAX_PAGE_SIZE),
			])
			return { tenants: rows, groups }
		},
		catch: errOf,
	})
}

export async function listTenantGroups(
	params: TenantGroupListParams,
): Promise<Page<TenantGroupListItem>> {
	const where = and(
		searchCondition(params.search, [tenant_groups.name, tenant_groups.description]),
		groupScope(params.scopeTenantIds),
	)
	const tenantCount = countWhere(tenants.tenant_group_id, tenant_groups.id)
	const orderColumn = {
		name: tenant_groups.name,
		description: tenant_groups.description,
		tenants: tenantCount,
	}[params.sort]
	return await pageRows(
		tenant_groups,
		where,
		[orderOf(orderColumn, params.order), asc(tenant_groups.name), asc(tenant_groups.id)],
		params,
		{ tenant_count: tenantCount },
	)
}

export function getTenantGroup(id: number): Promise<Result<TenantGroupRow, Error>> {
	return findById(tenant_groups, id, 'Tenant group not found')
}

/** Ids of the tenants in a group; 404 when the group does not exist. */
export async function resolveTenantGroupIds(groupId: number): Promise<Result<number[], Error>> {
	// One row per member, or a single null-tenant row for an empty group.
	const rows = await getDb()
		.select({ id: tenants.id })
		.from(tenant_groups)
		.leftJoin(tenants, eq(tenants.tenant_group_id, tenant_groups.id))
		.where(eq(tenant_groups.id, groupId))
	if (rows.length === 0) {
		return Result.err(new NotFoundError('Tenant group not found'))
	}
	return Result.ok(rows.flatMap((r) => r.id ?? []))
}

/** True when one of `tenantIds` belongs to the tenant group. */
export function tenantGroupHasAny(groupId: number, tenantIds: readonly number[]): Promise<boolean> {
	return exists(
		tenants,
		and(eq(tenants.tenant_group_id, groupId), inTenants(tenants.id, tenantIds)),
	)
}

export async function createTenantGroup(
	input: TenantGroupCreate,
): Promise<Result<TenantGroupRow, Error>> {
	const row: Omit<TenantGroupRow, 'id'> = {
		name: input.name,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	const tenantIds = input.tenant_ids ?? []
	const exist = await allIdsExist(tenants, tenants.id, tenantIds, 'Tenant not found')
	if (Result.isError(exist)) {
		return exist
	}
	const changes = await groupTenantChanges(null, tenantIds)
	const id = await tryWrite(() =>
		withTransaction(async () => {
			const created = insertedId(
				await getDb().insert(tenant_groups).values(row).returning({ id: tenant_groups.id }),
			)
			await writeGroupTenants(created, tenantIds)
			await syncGroupMemberships()
			return created
		}),
	)
	if (Result.isError(id)) {
		return id
	}
	const result = await logCreate('tenant_group', await getTenantGroup(id.value))
	await changes.log()
	return result
}

/** Ids of the tenants in group `groupId`. */
async function groupTenantIds(groupId: number): Promise<number[]> {
	const rows = await getDb()
		.select({ id: tenants.id })
		.from(tenants)
		.where(eq(tenants.tenant_group_id, groupId))
	return rows.map((r) => r.id)
}

/** Makes `tenantIds` the tenants of group `groupId`; the others leave it. */
async function writeGroupTenants(groupId: number, tenantIds: readonly number[]): Promise<void> {
	await getDb()
		.update(tenants)
		.set({ tenant_group_id: null })
		.where(
			and(
				eq(tenants.tenant_group_id, groupId),
				tenantIds.length > 0 ? notInArray(tenants.id, [...tenantIds]) : undefined,
			),
		)
	if (tenantIds.length > 0) {
		await getDb()
			.update(tenants)
			.set({ tenant_group_id: groupId })
			.where(inArray(tenants.id, [...tenantIds]))
	}
}

/**
 * Change-log recorder for the tenants whose group changes when group
 * `groupId` (null for a new one) gets the tenants `tenantIds`: takes their
 * snapshots now; `log` records their updates after the write.
 */
async function groupTenantChanges(
	groupId: number | null,
	tenantIds: readonly number[] | undefined,
): Promise<{ log: () => Promise<void> }> {
	if (tenantIds === undefined) {
		return { log: async () => {} }
	}
	const current = groupId === null ? [] : await groupTenantIds(groupId)
	const next = new Set(tenantIds)
	const affected = [
		...current.filter((id) => !next.has(id)),
		...tenantIds.filter((id) => !current.includes(id)),
	]
	const snapshots = async (): Promise<TenantDetail[]> =>
		(await Promise.all(affected.map(getTenant))).flatMap((r) =>
			Result.isOk(r) ? [r.value] : [],
		)
	const before = await snapshots()
	return {
		log: async () => {
			const after = new Map((await snapshots()).map((row) => [row.id, row]))
			await logUpdates(
				'tenant',
				before.flatMap((row) => {
					const updated = after.get(row.id)
					return updated ? [[row, updated] as [TenantDetail, TenantDetail]] : []
				}),
			)
		},
	}
}

export async function updateTenantGroup(
	id: number,
	input: TenantGroupUpdate,
): Promise<Result<TenantGroupRow, Error>> {
	const current = await getTenantGroup(id)
	if (Result.isError(current)) {
		return current
	}
	const tenantIds = input.tenant_ids
	if (tenantIds !== undefined) {
		const exist = await allIdsExist(tenants, tenants.id, tenantIds, 'Tenant not found')
		if (Result.isError(exist)) {
			return exist
		}
	}
	const changes = await groupTenantChanges(id, tenantIds)
	const patch = pickDefined(input, ['name', 'description', 'comments'])
	if (!isPatchEmpty(patch) || tenantIds !== undefined) {
		const written = await tryWrite(() =>
			withTransaction(async () => {
				if (!isPatchEmpty(patch)) {
					await getDb().update(tenant_groups).set(patch).where(eq(tenant_groups.id, id))
				}
				if (tenantIds !== undefined) {
					await writeGroupTenants(id, tenantIds)
					await syncGroupMemberships()
				}
			}),
		)
		if (Result.isError(written)) {
			return written
		}
	}
	const result = await logUpdate('tenant_group', current.value, await getTenantGroup(id))
	await changes.log()
	return result
}

export async function deleteTenantGroup(id: number): Promise<Result<TenantGroupRow, Error>> {
	const current = await getTenantGroup(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			tenants,
			eq(tenants.tenant_group_id, id),
			'Tenant group still has tenants; move or delete them first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() =>
		getDb().delete(tenant_groups).where(eq(tenant_groups.id, id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('tenant_group', current.value)
}

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------

const CUSTOMER_NUMBER_IN_USE = 'Customer number is already in use'

export async function listTenants(params: TenantListParams): Promise<Page<TenantListItem>> {
	const where = and(
		searchCondition(params.search, [
			tenants.name,
			tenants.customer_number,
			tenants.website,
			sql`jsonb_path_query_array(${tenants.emails}, '$[*].address')::text`,
			sql`jsonb_path_query_array(${tenants.phones}, '$[*].number')::text`,
		]),
		params.group ? inArray(tenants.tenant_group_id, params.group) : undefined,
		scopeCondition(tenants.id, params.scopeTenantIds),
	)
	// NetBox-style related-object counts for the list view, selected with
	// the page so this stays one statement instead of O(page size).
	const counts = {
		site_count: countWhere(sites.tenant_id, tenants.id),
		rack_count: countWhere(racks.tenant_id, tenants.id),
		device_count: countWhere(devices.tenant_id, tenants.id),
	}
	const orderColumn = {
		name: tenants.name,
		customer_number: tenants.customer_number,
		group: tenant_groups.name,
		sites: counts.site_count,
		racks: counts.rack_count,
		devices: counts.device_count,
	}[params.sort]
	return await pageRows(
		tenants,
		where,
		[orderOf(orderColumn, params.order), asc(tenants.name), asc(tenants.id)],
		params,
		counts,
		[[tenant_groups, eq(tenant_groups.id, tenants.tenant_group_id)]],
	)
}

async function bundlesOf(tenantId: number): Promise<TenantBundleJson[]> {
	return await getDb()
		.select({
			managed_bundle_id: tenant_bundles.managed_bundle_id,
			managed_bundle_name: managed_bundles.name,
			service_level_id: tenant_bundles.service_level_id,
			service_level_name: service_levels.name,
		})
		.from(tenant_bundles)
		.innerJoin(managed_bundles, eq(managed_bundles.id, tenant_bundles.managed_bundle_id))
		.innerJoin(service_levels, eq(service_levels.id, tenant_bundles.service_level_id))
		.where(eq(tenant_bundles.tenant_id, tenantId))
		.orderBy(asc(managed_bundles.name))
}

/** Role filters of the device count tiles: pc, server, network (switch, ap), other. */
type DeviceRoleGroups = TenantCounts['device_roles']

/** The built-in roles' subtrees and every other role, split like the count tiles. */
async function deviceRoleGroups(): Promise<DeviceRoleGroups> {
	const roles = await getDb()
		.select({ id: device_roles.id, key: device_roles.key, parent_id: device_roles.parent_id })
		.from(device_roles)
	const children = buildChildrenMap(roles)
	const subtree = (key: string): number[] => {
		const role = roles.find((r) => r.key === key)
		return role ? subtreeIds(role.id, children) : []
	}
	const pc = subtree('pc')
	const server = subtree('server')
	const network = [...new Set(['switch', 'ap', 'firewall', 'modem'].flatMap(subtree))]
	const split = new Set([...pc, ...server, ...network])
	const other = roles.map((r) => r.id).filter((roleId) => !split.has(roleId))
	return { pc, server, network, other }
}

/** Active rows of `table` matching `where`, counted per device role in one scan. */
function activeByRole(
	table: typeof devices | typeof virtual_machines,
	where: SQL,
): Promise<{ role: number | null; n: number }[]> {
	return getDb()
		.select({ role: table.device_role_id, n: count() })
		.from(table)
		.where(and(where, eq(table.status, 'active')))
		.groupBy(table.device_role_id)
}

/** The device count tiles: `rows` of {@link activeByRole} summed per role group. */
function deviceCounts(
	groups: DeviceRoleGroups,
	rows: { role: number | null; n: number }[],
): Pick<TenantCounts, 'pcs' | 'servers' | 'network_devices' | 'other_devices' | 'device_roles'> {
	const total = (roleIds: number[]): number =>
		rows.reduce(
			(sum, row) => (row.role !== null && roleIds.includes(row.role) ? sum + row.n : sum),
			0,
		)
	return {
		pcs: total(groups.pc),
		servers: total(groups.server),
		network_devices: total(groups.network),
		other_devices: total(groups.other),
		device_roles: groups,
	}
}

/** {@link getTenant} plus its {@link TenantCounts}. */
export async function getTenantPage(id: number): Promise<Result<TenantPage, Error>> {
	const [roleGroups, physical, virtual, [row], contacts, bundles] = await Promise.all([
		deviceRoleGroups(),
		// Devices and VMs: the device list without a kind filter shows both.
		activeByRole(devices, eq(devices.tenant_id, id)),
		activeByRole(virtual_machines, eq(virtual_machines.tenant_id, id)),
		getDb()
			.select({
				tenant: getTableColumns(tenants),
				racks: countWhere(racks.tenant_id, tenants.id),
				employees: countWhere(
					employee_tenants.tenant_id,
					tenants.id,
					inArray(
						employee_tenants.employee_id,
						getDb()
							.select({ id: employees.id })
							.from(employees)
							.where(eq(employees.active, true)),
					),
				),
				site_groups: countWhere(site_groups.tenant_id, tenants.id),
			})
			.from(tenants)
			.where(eq(tenants.id, id)),
		tenantContactPersonsOf(id),
		bundlesOf(id),
	])
	if (row === undefined) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const { tenant, ...counts } = row
	return Result.ok({
		...tenant,
		bundles,
		contacts,
		counts: { ...counts, ...deviceCounts(roleGroups, [...physical, ...virtual]) },
	})
}

export async function getTenant(id: number): Promise<Result<TenantDetail, Error>> {
	const row = await findById(tenants, id, 'Tenant not found')
	if (Result.isError(row)) {
		return row
	}
	return Result.ok({ ...row.value, bundles: await bundlesOf(id) })
}

/** Every contract must point at an existing bundle and service level. */
async function checkBundles(
	bundles: TenantBundle[] | undefined,
): Promise<Result<undefined, Error>> {
	for (const bundle of bundles ?? []) {
		for (const guard of [
			await checkExists(
				managed_bundles,
				bundle.managed_bundle_id,
				'Managed bundle not found',
			),
			await checkExists(service_levels, bundle.service_level_id, 'Service level not found'),
		]) {
			if (Result.isError(guard)) {
				return guard
			}
		}
	}
	return Result.ok(undefined)
}

/** Replaces the bundle contracts of a tenant (caller runs it in a transaction). */
async function writeBundles(tenantId: number, bundles: TenantBundle[]): Promise<void> {
	await getDb().delete(tenant_bundles).where(eq(tenant_bundles.tenant_id, tenantId))
	if (bundles.length > 0) {
		await getDb()
			.insert(tenant_bundles)
			.values(bundles.map((b) => ({ tenant_id: tenantId, ...b })))
	}
}

/** FK and customer-number guards shared by tenant create/update. */
async function checkTenantInput(
	input: {
		tenant_group_id?: number | null
		customer_number?: string | null
		bundles?: TenantBundle[]
	},
	excludeTenantId?: number,
): Promise<Result<undefined, Error>> {
	const group = await checkExists(tenant_groups, input.tenant_group_id, 'Tenant group not found')
	if (Result.isError(group)) {
		return group
	}
	const bundles = await checkBundles(input.bundles)
	if (Result.isError(bundles)) {
		return bundles
	}
	if (
		typeof input.customer_number === 'string' &&
		(await isTaken(
			tenants,
			eq(tenants.customer_number, input.customer_number),
			excludeTenantId,
		))
	) {
		return Result.err(new DuplicateError(CUSTOMER_NUMBER_IN_USE))
	}
	return Result.ok(undefined)
}

/** Maps a tenant unique violation to the colliding field (customer number). */
function duplicateTenantError(err: unknown): Error {
	if (errOf(err).message.includes('customer_number')) {
		return new DuplicateError(CUSTOMER_NUMBER_IN_USE)
	}
	return errOf(err)
}

export async function createTenant(input: TenantCreate): Promise<Result<TenantDetail, Error>> {
	const valid = await checkTenantInput(input)
	if (Result.isError(valid)) {
		return valid
	}
	const row: Omit<TenantRow, 'id'> = {
		tenant_group_id: input.tenant_group_id ?? null,
		name: input.name,
		customer_number: input.customer_number ?? null,
		website: input.website ?? null,
		emails: input.emails,
		phones: input.phones,
		comments: input.comments ?? null,
		billing_ignored: input.billing_ignored,
		logo_attachment_id: null,
	}
	const id = await tryWrite(
		() =>
			withTransaction(async () => {
				const newId = insertedId(
					await getDb().insert(tenants).values(row).returning({ id: tenants.id }),
				)
				await writeBundles(newId, input.bundles)
				if (row.tenant_group_id !== null) {
					await syncGroupMemberships()
				}
				return newId
			}),
		duplicateTenantError,
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('tenant', await getTenant(id.value))
}

export async function updateTenant(
	id: number,
	input: TenantUpdate,
): Promise<Result<TenantDetail, Error>> {
	const current = await getTenant(id)
	if (Result.isError(current)) {
		return current
	}
	const valid = await checkTenantInput(input, id)
	if (Result.isError(valid)) {
		return valid
	}
	const patch = pickDefined(input, [
		'tenant_group_id',
		'name',
		'customer_number',
		'website',
		'emails',
		'phones',
		'comments',
		'billing_ignored',
	])
	const bundles = input.bundles
	if (!isPatchEmpty(patch) || bundles !== undefined) {
		const written = await tryWrite(
			() =>
				withTransaction(async () => {
					if (!isPatchEmpty(patch)) {
						await getDb().update(tenants).set(patch).where(eq(tenants.id, id))
					}
					if (
						patch.tenant_group_id !== undefined &&
						patch.tenant_group_id !== current.value.tenant_group_id
					) {
						await syncGroupMemberships()
					}
					if (bundles !== undefined) {
						await writeBundles(id, bundles)
					}
				}),
			duplicateTenantError,
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('tenant', current.value, await getTenant(id))
}

/**
 * Sets (`upload`) or removes (`null`) the customer logo of a tenant; the
 * previous logo image is deleted with it.
 */
export async function setTenantLogo(
	id: number,
	upload: AttachmentUpload | null,
	createdBy: number | null,
): Promise<Result<TenantDetail, Error>> {
	const current = await getTenant(id)
	if (Result.isError(current)) {
		return current
	}
	const set = await setLogo({
		tenant_id: id,
		current: async () => {
			const [row] = await getDb()
				.select({ logo: tenants.logo_attachment_id })
				.from(tenants)
				.where(eq(tenants.id, id))
				.for('update')
			return row?.logo ?? null
		},
		upload,
		created_by: createdBy,
		link: async (logo: number | null) => {
			await getDb()
				.update(tenants)
				.set({ logo_attachment_id: logo })
				.where(eq(tenants.id, id))
		},
	})
	return Result.isError(set) ? set : await getTenant(id)
}

/**
 * Deletes a tenant together with its sites (their locations included) and
 * site groups; those, and their floor-plan data, need `confirm: 'contents'`.
 * Inventory (racks, devices, VMs), employees and users still block.
 */
export async function deleteTenant(
	id: number,
	confirm?: DeleteQuery['confirm'],
): Promise<Result<TenantDetail, Error>> {
	const current = await getTenant(id)
	if (Result.isError(current)) {
		return current
	}
	const ownSites = await getDb().select().from(sites).where(eq(sites.tenant_id, id))
	const siteIds = ownSites.map((site) => site.id)
	const ownGroups = await getDb().select().from(site_groups).where(eq(site_groups.tenant_id, id))
	const siteLocations = await getDb()
		.select()
		.from(locations)
		.where(inArray(locations.site_id, siteIds))
	const blocked = await checkNoDependents([
		[
			racks,
			or(eq(racks.tenant_id, id), inArray(racks.site_id, siteIds)) as SQL,
			'Tenant or its sites still have racks; move or delete them first',
		],
		[
			devices,
			or(eq(devices.tenant_id, id), inArray(devices.site_id, siteIds)) as SQL,
			'Tenant or its sites still have devices; move or delete them first',
		],
		[
			virtual_machines,
			eq(virtual_machines.tenant_id, id),
			'Tenant still has virtual machines; move or delete them first',
		],
		[
			wireless_networks,
			eq(wireless_networks.tenant_id, id),
			'Tenant still has wireless networks; delete them first',
		],
		[subnets, eq(subnets.tenant_id, id), 'Tenant still has subnets; delete them first'],
		[vlans, eq(vlans.tenant_id, id), 'Tenant still has VLANs; delete them first'],
		[clusters, eq(clusters.tenant_id, id), 'Tenant still has clusters; delete them first'],
		[
			employees,
			eq(employees.tenant_id, id),
			'Tenant still has employees; move them to another tenant or delete them first',
		],
		[
			user_tenants,
			eq(user_tenants.tenant_id, id),
			'Tenant still has users; reassign them before deleting',
		],
		[
			api_tokens,
			eq(api_tokens.tenant_id, id),
			'Tenant still has API tokens; delete them first',
		],
		[
			sites,
			and(inArray(sites.site_group_id, ids(ownGroups)), notInArray(sites.id, siteIds)) as SQL,
			"Tenant's site groups still contain other tenants' sites; move them first",
		],
		[
			interfaces,
			unplacedOutletsAt(inArray(interfaces.location_id, ids(siteLocations))),
			"Tenant's sites still have outlets; move them to another location first",
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const impact = await checkContentsDelete(
		[
			...siteIds.map((site_id) => ({ site_id })),
			...siteLocations.map((location) => ({ location_id: location.id })),
		],
		{ sites: ownSites.length, site_groups: ownGroups.length, locations: siteLocations.length },
		confirm,
	)
	if (Result.isError(impact)) {
		return impact
	}
	const deleted = await tryWrite(() =>
		withTransaction(async (): Promise<AttachmentRow[]> => {
			const removed = await removeSites(ownSites, siteLocations)
			// The customer logo (tenant-owned attachment) goes before the tenant row.
			removed.push(...(await deleteOwnerAttachments({ tenant_id: id })))
			await getDb()
				.delete(site_groups)
				.where(inArray(site_groups.id, ids(ownGroups)))
			await logDeletes('site_group', ownGroups)
			await deleteExternalLinks('tenant', id)
			// Contact persons reference the memberships, which go next.
			await getDb().delete(tenant_contacts).where(eq(tenant_contacts.tenant_id, id))
			// Memberships of employees covering the tenant's group.
			await getDb().delete(employee_tenants).where(eq(employee_tenants.tenant_id, id))
			await getDb().delete(tenants).where(eq(tenants.id, id))
			return removed
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	await removeAttachmentFiles(deleted.value)
	return await logDelete('tenant', current.value)
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export interface SiteListParams extends ListParams, TenantFilterParams {
	group?: number[]
	/** Only sites with (`true`) or without (`false`) their own floor plan. */
	has_floorplan?: boolean
	sort: 'name' | 'description' | 'tenant' | 'group'
	order: 'asc' | 'desc'
}

/**
 * One site row for the list view, with the counts of the site's racks and
 * devices that belong to the site's tenant (so a scoped requester never
 * counts rows of other tenants).
 */
export interface SiteListItem extends SiteRow {
	rack_count: number
	device_count: number
	/** The site's own floor plan. */
	floorplan_id: number | null
}

export function listSites(params: SiteListParams): Promise<Page<SiteListItem>> {
	const floorplanId = sql<number | null>`(${subquery
		.select({ id: floorplan_drawings.id })
		.from(floorplan_drawings)
		.where(eq(floorplan_drawings.site_id, sites.id))})`
	const where = and(
		searchCondition(params.search, [sites.name, sites.description]),
		params.group ? inArray(sites.site_group_id, params.group) : undefined,
		params.has_floorplan === undefined
			? undefined
			: params.has_floorplan
				? isNotNull(floorplanId)
				: isNull(floorplanId),
		...tenantConditions(sites.tenant_id, params),
	)
	const orderColumn = {
		name: sites.name,
		description: sites.description,
		tenant: tenants.name,
		group: site_groups.name,
	}[params.sort]
	const counts = {
		rack_count: countWhere(racks.site_id, sites.id, eq(racks.tenant_id, sites.tenant_id)),
		device_count: countWhere(devices.site_id, sites.id, eq(devices.tenant_id, sites.tenant_id)),
		floorplan_id: floorplanId,
	}
	return pageRows(
		sites,
		where,
		[orderOf(orderColumn, params.order), asc(sites.name), asc(sites.id)],
		params,
		counts,
		[
			[tenants, eq(tenants.id, sites.tenant_id)],
			[site_groups, eq(site_groups.id, sites.site_group_id)],
		],
	)
}

export function getSite(id: number): Promise<Result<SiteRow, Error>> {
	return findById(sites, id, 'Site not found')
}

/**
 * Active devices (no VMs: the device list's site filter hides them) by role
 * group, racks and locations of a site, for the stat strip of its detail page.
 */
export async function getSiteCounts(id: number): Promise<Result<SiteCounts, Error>> {
	const [roleGroups, active, [counts]] = await Promise.all([
		deviceRoleGroups(),
		activeByRole(devices, eq(devices.site_id, id)),
		getDb()
			.select({
				racks: countWhere(racks.site_id, sites.id),
				locations: countWhere(locations.site_id, sites.id),
			})
			.from(sites)
			.where(eq(sites.id, id)),
	])
	if (counts === undefined) {
		return Result.err(new NotFoundError('Site not found'))
	}
	return Result.ok({ ...counts, ...deviceCounts(roleGroups, active) })
}

/**
 * FK guards shared by site create/update (`current`: the site before the
 * update). The site group must belong to the site's tenant; the pair is
 * only checked when the input changes one of them.
 */
async function checkSiteInput(
	input: { tenant_id?: number | null; site_group_id?: number | null },
	current?: SiteRow,
): Promise<Result<undefined, Error>> {
	const tenant = await checkTenantExists(input.tenant_id)
	if (Result.isError(tenant)) {
		return tenant
	}
	const groupId =
		input.site_group_id !== undefined ? input.site_group_id : (current?.site_group_id ?? null)
	if (groupId === null || (input.site_group_id === undefined && input.tenant_id === undefined)) {
		return Result.ok(undefined)
	}
	const [group] = await getDb()
		.select({ tenant_id: site_groups.tenant_id })
		.from(site_groups)
		.where(eq(site_groups.id, groupId))
	if (!group) {
		return Result.err(new NotFoundError('Site group not found'))
	}
	const tenantId = input.tenant_id ?? current?.tenant_id ?? null
	if (group.tenant_id !== null && group.tenant_id !== tenantId) {
		return Result.err(new ConflictError('Site group belongs to another tenant than the site'))
	}
	return Result.ok(undefined)
}

/** `tenant_id` is resolved by the route; `null` means none was given. */
export async function createSite(
	input: Omit<SiteCreate, 'tenant_id'> & { tenant_id?: number | null },
): Promise<Result<SiteRow, Error>> {
	const tenantId = input.tenant_id
	if (tenantId === undefined || tenantId === null) {
		return Result.err(new ValidationError('A site needs a tenant'))
	}
	const valid = await checkSiteInput(input)
	if (Result.isError(valid)) {
		return valid
	}
	const row: Omit<SiteRow, 'id'> = {
		tenant_id: tenantId,
		site_group_id: input.site_group_id ?? null,
		name: input.name,
		description: input.description ?? null,
		comments: input.comments ?? null,
		physical_street: input.physical_street ?? null,
		physical_postcode: input.physical_postcode ?? null,
		physical_city: input.physical_city ?? null,
		shipping_street: input.shipping_street ?? null,
		shipping_postcode: input.shipping_postcode ?? null,
		shipping_city: input.shipping_city ?? null,
	}
	const id = await tryWrite(async () =>
		insertedId(await getDb().insert(sites).values(row).returning({ id: sites.id })),
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('site', await getSite(id.value))
}

export async function updateSite(id: number, input: SiteUpdate): Promise<Result<SiteRow, Error>> {
	const current = await getSite(id)
	if (Result.isError(current)) {
		return current
	}
	const valid = await checkSiteInput(input, current.value)
	if (Result.isError(valid)) {
		return valid
	}
	if (
		input.tenant_id !== undefined &&
		input.tenant_id !== current.value.tenant_id &&
		(await siteHasDeskEmployees(id))
	) {
		return Result.err(
			new ConflictError('Site still has desks with employees; unassign them first'),
		)
	}
	if (
		input.tenant_id !== undefined &&
		input.tenant_id !== current.value.tenant_id &&
		(await exists(wireless_networks, eq(wireless_networks.site_id, id)))
	) {
		return Result.err(
			new ConflictError('Site still has wireless networks; move or delete them first'),
		)
	}
	if (
		input.tenant_id !== undefined &&
		input.tenant_id !== current.value.tenant_id &&
		((await exists(subnets, eq(subnets.site_id, id))) ||
			(await exists(vlans, eq(vlans.site_id, id))))
	) {
		return Result.err(
			new ConflictError('Site still has subnets or VLANs; move or delete them first'),
		)
	}
	const patch = pickDefined(input, [
		'name',
		'tenant_id',
		'site_group_id',
		'description',
		'comments',
		'physical_street',
		'physical_postcode',
		'physical_city',
		'shipping_street',
		'shipping_postcode',
		'shipping_city',
	])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(() =>
			withTransaction(async () => {
				await getDb().update(sites).set(patch).where(eq(sites.id, id))
				// Locations belong to the tenant of their site.
				if (patch.tenant_id !== undefined && patch.tenant_id !== current.value.tenant_id) {
					await getDb()
						.update(locations)
						.set({ tenant_id: patch.tenant_id })
						.where(eq(locations.site_id, id))
				}
			}),
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('site', current.value, await getSite(id))
}

/** Whether any employee sits at a desk of the site. */
async function siteHasDeskEmployees(siteId: number): Promise<boolean> {
	const rows = await getDb()
		.select({ id: locations.id })
		.from(locations)
		.where(eq(locations.site_id, siteId))
	return rows.length > 0 && (await hasDeskEmployees(rows.map((row) => row.id)))
}

function ids(rows: readonly { id: number }[]): number[] {
	return rows.map((row) => row.id)
}

/**
 * Outlets matching `where` that no floor plan places; placed ones take their
 * location from their plan, which follows a deleted location.
 */
function unplacedOutletsAt(where: SQL): SQL {
	return and(
		where,
		notExists(
			getDb()
				.select({ id: floorplan_drawing_placements.id })
				.from(floorplan_drawing_placements)
				.where(outletPlacedSql),
		),
	) as SQL
}

/**
 * Removes `rows` (child locations among them or already gone) with their
 * attachments on the caller's transaction; returns the removed attachments
 * for `removeAttachmentFiles` after the commit.
 */
async function removeLocations(rows: LocationRow[]): Promise<AttachmentRow[]> {
	if (rows.length === 0) {
		return []
	}
	const removed: AttachmentRow[] = []
	for (const row of rows) {
		removed.push(...(await deleteOwnerAttachments({ location_id: row.id })))
	}
	// Plans with a room of a location: their outlets there move on.
	const linked = await plansLinking(ids(rows))
	// One statement, so parent links among the rows don't block each other.
	await getDb()
		.delete(locations)
		.where(inArray(locations.id, ids(rows)))
	await inferOutletLocations(linked)
	await logDeletes('location', rows)
	return removed
}

/**
 * Removes `rows` with `siteLocations` (all locations of those sites) and
 * their attachments on the caller's transaction; see `removeLocations`.
 */
async function removeSites(
	rows: SiteRow[],
	siteLocations: LocationRow[],
): Promise<AttachmentRow[]> {
	if (rows.length === 0) {
		return []
	}
	const removed = await removeLocations(siteLocations)
	for (const row of rows) {
		removed.push(...(await deleteOwnerAttachments({ site_id: row.id })))
		await deleteExternalLinks('site', row.id)
	}
	await getDb()
		.delete(sites)
		.where(inArray(sites.id, ids(rows)))
	await logDeletes('site', rows)
	return removed
}

/**
 * Deletes a site together with its locations and the attachments of both.
 * Locations need `confirm: 'contents'`, which also covers the floor-plan
 * data; without locations, floor-plan data needs `confirm: 'floorplan'`.
 */
export async function deleteSite(
	id: number,
	confirm?: DeleteQuery['confirm'],
): Promise<Result<SiteRow, Error>> {
	const current = await getSite(id)
	if (Result.isError(current)) {
		return current
	}
	const siteLocations = await getDb().select().from(locations).where(eq(locations.site_id, id))
	const blocked = await checkNoDependents([
		[racks, eq(racks.site_id, id), 'Site still has racks; move or delete them first'],
		[
			devices,
			or(eq(devices.site_id, id), inArray(devices.location_id, ids(siteLocations))) as SQL,
			'Site still has devices; move or delete them first',
		],
		[
			interfaces,
			unplacedOutletsAt(inArray(interfaces.location_id, ids(siteLocations))),
			'Site still has outlets in its locations; move them to another location first',
		],
		[
			wireless_networks,
			eq(wireless_networks.site_id, id),
			'Site still has wireless networks; move or delete them first',
		],
		[subnets, eq(subnets.site_id, id), 'Site still has subnets; move or delete them first'],
		[vlans, eq(vlans.site_id, id), 'Site still has VLANs; move or delete them first'],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const impact = await checkContentsDelete(
		[{ site_id: id }, ...siteLocations.map((location) => ({ location_id: location.id }))],
		{ sites: 0, site_groups: 0, locations: siteLocations.length },
		confirm,
	)
	if (Result.isError(impact)) {
		return impact
	}
	// Attachments go with their owner; their files only after the commit.
	const deleted = await tryWrite(() =>
		withTransaction(() => removeSites([current.value], siteLocations)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	await removeAttachmentFiles(deleted.value)
	return Result.ok(current.value)
}

// ---------------------------------------------------------------------------
// Site groups (flat, no nesting; they bundle sites but own no inventory)
// ---------------------------------------------------------------------------

export interface SiteGroupListParams extends ListParams, TenantFilterParams {
	sort: 'name' | 'description' | 'tenant'
	order: 'asc' | 'desc'
}

export function listSiteGroups(params: SiteGroupListParams): Promise<Page<SiteGroupRow>> {
	const where = and(
		searchCondition(params.search, [site_groups.name, site_groups.description]),
		...tenantConditions(site_groups.tenant_id, params),
	)
	const orderColumn = {
		name: site_groups.name,
		description: site_groups.description,
		tenant: relatedValue(tenants.name, tenants.id, site_groups.tenant_id),
	}[params.sort]
	return pageRows(
		site_groups,
		where,
		[orderOf(orderColumn, params.order), asc(site_groups.name), asc(site_groups.id)],
		params,
	)
}

export function getSiteGroup(id: number): Promise<Result<SiteGroupRow, Error>> {
	return findById(site_groups, id, 'Site group not found')
}

export async function createSiteGroup(
	input: SiteGroupCreate,
): Promise<Result<SiteGroupRow, Error>> {
	const tenantCheck = await checkTenantExists(input.tenant_id)
	if (Result.isError(tenantCheck)) {
		return tenantCheck
	}
	const row: Omit<SiteGroupRow, 'id'> = {
		tenant_id: input.tenant_id ?? null,
		name: input.name,
		description: input.description ?? null,
		comments: input.comments ?? null,
	}
	const id = await tryWrite(async () =>
		insertedId(await getDb().insert(site_groups).values(row).returning({ id: site_groups.id })),
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('site_group', await getSiteGroup(id.value))
}

export async function updateSiteGroup(
	id: number,
	input: SiteGroupUpdate,
): Promise<Result<SiteGroupRow, Error>> {
	const current = await getSiteGroup(id)
	if (Result.isError(current)) {
		return current
	}
	const tenantCheck = await checkTenantExists(input.tenant_id)
	if (Result.isError(tenantCheck)) {
		return tenantCheck
	}
	// Sites only join groups of their own tenant.
	if (
		input.tenant_id !== undefined &&
		input.tenant_id !== null &&
		input.tenant_id !== current.value.tenant_id &&
		(await exists(
			sites,
			and(eq(sites.site_group_id, id), ne(sites.tenant_id, input.tenant_id)),
		))
	) {
		return Result.err(
			new ConflictError('Site group still has sites of another tenant; remove them first'),
		)
	}
	const patch = pickDefined(input, ['name', 'tenant_id', 'description', 'comments'])
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(() =>
			getDb().update(site_groups).set(patch).where(eq(site_groups.id, id)),
		)
		if (Result.isError(written)) {
			return written
		}
	}
	return await logUpdate('site_group', current.value, await getSiteGroup(id))
}

export async function deleteSiteGroup(id: number): Promise<Result<SiteGroupRow, Error>> {
	const current = await getSiteGroup(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			sites,
			eq(sites.site_group_id, id),
			'Site group still has sites; move or delete them first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const deleted = await tryWrite(() => getDb().delete(site_groups).where(eq(site_groups.id, id)))
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('site_group', current.value)
}

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

const LOCATION_DEPTH_EXCEEDED = `Location hierarchy is limited to ${MAX_LOCATION_DEPTH} levels`

export interface LocationListParams extends ListParams, TenantFilterParams {
	site?: number[]
	parent?: number
	type?: LocationType[]
	/** Locations of these types match `search` as well. */
	search_type?: LocationType[]
	/** Only locations with (`true`) or without (`false`) their own floor plan. */
	has_floorplan?: boolean
	sort: 'name' | 'description' | 'type' | 'site' | 'tenant'
	order: 'asc' | 'desc'
}

export async function listLocations(params: LocationListParams): Promise<Page<LocationListRow>> {
	const where = and(
		params.search
			? or(
					searchCondition(params.search, [locations.name, locations.description]),
					params.search_type ? inArray(locations.type, params.search_type) : undefined,
				)
			: undefined,
		params.site ? inArray(locations.site_id, params.site) : undefined,
		params.parent ? eq(locations.parent_id, params.parent) : undefined,
		params.type ? inArray(locations.type, params.type) : undefined,
		params.has_floorplan === undefined
			? undefined
			: params.has_floorplan
				? isNotNull(floorplan_drawings.id)
				: isNull(floorplan_drawings.id),
		...tenantConditions(locations.tenant_id, params),
	)
	const matching = await getDb()
		.select({
			...getTableColumns(locations),
			site_name: sites.name,
			tenant_name: tenants.name,
			floorplan_id: floorplan_drawings.id,
		})
		.from(locations)
		.innerJoin(sites, eq(sites.id, locations.site_id))
		.innerJoin(tenants, eq(tenants.id, locations.tenant_id))
		.leftJoin(floorplan_drawings, eq(floorplan_drawings.location_id, locations.id))
		.where(where)
	const ordered = sortHierarchically(
		matching,
		// Types sort in their natural order (building before floor before room).
		params.sort === 'type'
			? (l: (typeof matching)[number]): number => LOCATION_TYPES.indexOf(l.type)
			: params.sort === 'site'
				? 'site_name'
				: params.sort === 'tenant'
					? 'tenant_name'
					: params.sort,
		params.order,
	)
	const linked = withTreeLinks(ordered)
	const offset = offsetOf(params)
	const items = linked.slice(offset, offset + params.limit)
	const [paths, linking] = await Promise.all([
		ancestorPaths(items, matching, params.scopeTenantIds),
		linkingPlans(
			items.filter((row) => row.floorplan_id === null).map((row) => row.id),
			params.scopeTenantIds,
		),
	])
	const linkedPlan = (id: number): LocationListRow['linked_floorplan'] => {
		const plan = linking.get(id)
		return plan ? { id: plan.drawing_id, owner_name: plan.owner_name } : null
	}
	return pageOf(
		items.map((row) => ({
			...row,
			linked_floorplan: linkedPlan(row.id),
			path: paths.get(row.id) ?? [],
		})),
		matching.length,
		params,
	)
}

interface PathNode {
	id: number
	parent_id: number | null
	name: string
	tenant_id: number | null
}

/**
 * Ancestor names (root first) of each of `rows`. Ancestors among `known`
 * (the filtered list, already in scope) cost nothing; the rest are loaded
 * with one recursive query starting at the first missing link of each chain,
 * so an unfiltered list needs no extra query. Ancestors outside `scope` are
 * left out of the path.
 */
async function ancestorPaths(
	rows: readonly PathNode[],
	known: readonly PathNode[],
	scope: readonly number[] | undefined,
): Promise<Map<number, string[]>> {
	const nodes = new Map<number, PathNode>(known.map((node) => [node.id, node]))
	const missing = new Set<number>()
	for (const row of rows) {
		let parent = row.parent_id
		// The bound keeps corrupt (cyclic) data from looping forever.
		for (let depth = 0; parent !== null && depth < MAX_LOCATION_DEPTH; depth++) {
			const node = nodes.get(parent)
			if (!node) {
				missing.add(parent)
				break
			}
			parent = node.parent_id
		}
	}
	if (missing.size > 0) {
		const chain = sql`(
			with recursive chain(id) as (
				select l.id from ${locations} l where ${inArray(sql`l.id`, [...missing])}
				union
				select l.parent_id from ${locations} l
				join chain on l.id = chain.id
				where l.parent_id is not null
			)
			select id from chain
		)`
		const loaded = await getDb()
			.select({
				id: locations.id,
				parent_id: locations.parent_id,
				name: locations.name,
				tenant_id: locations.tenant_id,
			})
			.from(locations)
			.where(inArray(locations.id, chain))
		for (const node of loaded) {
			nodes.set(node.id, node)
		}
	}
	const paths = new Map<number, string[]>()
	for (const row of rows) {
		const path: string[] = []
		let parent = row.parent_id
		for (let depth = 0; parent !== null && depth < MAX_LOCATION_DEPTH; depth++) {
			const node = nodes.get(parent)
			if (!node) {
				break
			}
			if (inScope(node.tenant_id, scope)) {
				path.unshift(node.name)
			}
			parent = node.parent_id
		}
		paths.set(row.id, path)
	}
	return paths
}

export function getLocation(id: number): Promise<Result<LocationRow, Error>> {
	return findById(locations, id, 'Location not found')
}

/** Parent links of every location in a site, for depth/cycle checks. */
function siteLocationTree(siteId: number): Promise<{ id: number; parent_id: number | null }[]> {
	return getDb()
		.select({ id: locations.id, parent_id: locations.parent_id })
		.from(locations)
		.where(eq(locations.site_id, siteId))
}

/**
 * Validates placing a location under `parentId` in a site: the parent must
 * exist in the site, and the result must respect the depth cap. When moving
 * an existing node (`nodeId`), the parent must not be the node or one of its
 * descendants, and the node's subtree counts toward the depth.
 */
async function checkLocationParent(
	siteId: number,
	parentId: number,
	nodeId?: number,
): Promise<Result<undefined, Error>> {
	const tree = await siteLocationTree(siteId)
	const parents = buildParentMap(tree)
	if (!parents.has(parentId)) {
		return Result.err(new NotFoundError('Parent location not found in this site'))
	}
	if (nodeId !== undefined && (parentId === nodeId || createsCycle(nodeId, parentId, parents))) {
		return Result.err(
			new ConflictError('Cannot set a location as its own parent or descendant'),
		)
	}
	const parentDepth = depthOf(parentId, parents)
	if (Result.isError(parentDepth)) {
		return Result.err(new ConflictError(parentDepth.error.message))
	}
	const subtreeDepth =
		nodeId === undefined ? 0 : maxDescendantOffset(nodeId, buildChildrenMap(tree))
	if (parentDepth.value + 1 + subtreeDepth > MAX_LOCATION_DEPTH) {
		return Result.err(new ConflictError(LOCATION_DEPTH_EXCEEDED))
	}
	return Result.ok(undefined)
}

/**
 * Only floors have a storey, and no other floor of their building (the
 * parent location, or the site for a top-level floor) may have it. `id` is the
 * location itself when it already exists.
 */
async function checkStorey(
	location: Pick<LocationRow, 'site_id' | 'parent_id' | 'type' | 'level'>,
	id?: number,
): Promise<Result<undefined, Error>> {
	const { level } = location
	if (level === null) {
		return Result.ok(undefined)
	}
	if (location.type !== 'floor') {
		return Result.err(new ValidationError('Only a floor can have a storey'))
	}
	const [taken] = await getDb()
		.select({ name: locations.name })
		.from(locations)
		.where(
			and(
				location.parent_id !== null
					? eq(locations.parent_id, location.parent_id)
					: and(
							eq(locations.site_id, location.site_id),
							isNull(locations.parent_id),
							eq(locations.type, 'floor'),
						),
				eq(locations.level, level),
				id === undefined ? undefined : ne(locations.id, id),
			),
		)
		.limit(1)
	return taken
		? Result.err(new ValidationError(`Storey ${level} is already taken by "${taken.name}"`))
		: Result.ok(undefined)
}

/** A location belongs to the tenant of its site. */
export async function createLocation(input: LocationCreate): Promise<Result<LocationRow, Error>> {
	const tenantId = await siteTenant(input.site_id)
	if (tenantId === undefined) {
		return Result.err(new NotFoundError('Site not found'))
	}
	const parentId = input.parent_id ?? null
	if (parentId !== null) {
		const parent = await checkLocationParent(input.site_id, parentId)
		if (Result.isError(parent)) {
			return parent
		}
	}
	const row: Omit<LocationRow, 'id'> = {
		site_id: input.site_id,
		parent_id: parentId,
		tenant_id: tenantId,
		name: input.name,
		type: input.type,
		level: input.level,
		description: input.description ?? null,
	}
	const storey = await checkStorey(row)
	if (Result.isError(storey)) {
		return storey
	}
	const employeeIds = input.employee_ids ?? []
	const staff = await checkDeskEmployees(employeeIds, row.type, tenantId)
	if (Result.isError(staff)) {
		return staff
	}
	const changes = await deskEmployeeChanges(null, employeeIds)
	const id = await tryWrite(() =>
		withTransaction(async () => {
			const created = insertedId(
				await getDb().insert(locations).values(row).returning({ id: locations.id }),
			)
			await writeDeskEmployees(getDb(), created, tenantId, employeeIds)
			return created
		}),
	)
	if (Result.isError(id)) {
		return id
	}
	const result = await logCreate('location', await getLocation(id.value))
	await changes.log()
	return result
}

/**
 * Change-log recorder for the employees whose desks change when desk
 * `locationId` (null for a new one) gets the employees `employeeIds`: takes
 * their snapshots now; `log` records their updates after the write.
 */
async function deskEmployeeChanges(
	locationId: number | null,
	employeeIds: readonly number[] | undefined,
): Promise<{ log: () => Promise<void> }> {
	if (employeeIds === undefined) {
		return { log: async () => {} }
	}
	const current =
		locationId === null ? [] : (await listDeskEmployees(locationId)).map((e) => e.id)
	const next = new Set(employeeIds)
	const affected = [
		...current.filter((id) => !next.has(id)),
		...employeeIds.filter((id) => !current.includes(id)),
	]
	const before = await listEmployeesByIds(affected)
	return {
		log: async () => {
			const after = new Map((await listEmployeesByIds(affected)).map((row) => [row.id, row]))
			await logUpdates(
				'employee',
				before.flatMap((row) => {
					const updated = after.get(row.id)
					return updated ? [[row, updated] as [typeof row, typeof row]] : []
				}),
			)
		},
	}
}

export async function updateLocation(
	id: number,
	input: LocationUpdate,
): Promise<Result<LocationRow, Error>> {
	const current = await getLocation(id)
	if (Result.isError(current)) {
		return current
	}
	const node = current.value
	const effectiveParent = input.parent_id !== undefined ? input.parent_id : node.parent_id
	if (effectiveParent !== null) {
		const parent = await checkLocationParent(node.site_id, effectiveParent, id)
		if (Result.isError(parent)) {
			return parent
		}
	}
	// A new parent or type can leave the storey without a building or taken.
	const storey = await checkStorey(
		{
			site_id: node.site_id,
			parent_id: effectiveParent,
			type: input.type ?? node.type,
			level: input.level !== undefined ? input.level : node.level,
		},
		id,
	)
	if (Result.isError(storey)) {
		return storey
	}
	const type = input.type ?? node.type
	const employeeIds = input.employee_ids
	if (
		employeeIds === undefined &&
		type !== 'desk' &&
		node.type === 'desk' &&
		(await hasDeskEmployees([id]))
	) {
		return Result.err(
			new ConflictError('Location still has employees assigned; unassign them first'),
		)
	}
	if (employeeIds !== undefined) {
		const staff = await checkDeskEmployees(employeeIds, type, node.tenant_id)
		if (Result.isError(staff)) {
			return staff
		}
	}
	const changes = await deskEmployeeChanges(id, employeeIds)
	const patch = pickDefined(input, ['name', 'type', 'parent_id', 'level', 'description'])
	if (!isPatchEmpty(patch) || employeeIds !== undefined) {
		// A new parent can take placed racks and devices out of a plan's scope.
		const written = await tryWrite(() =>
			withTransaction(async () => {
				if (!isPatchEmpty(patch)) {
					await getDb().update(locations).set(patch).where(eq(locations.id, id))
				}
				if (patch.parent_id !== undefined && patch.parent_id !== node.parent_id) {
					await prunePlacements()
				}
				if (employeeIds !== undefined) {
					await writeDeskEmployees(getDb(), id, node.tenant_id, employeeIds)
				}
			}),
		)
		if (Result.isError(written)) {
			return written
		}
	}
	const result = await logUpdate('location', node, await getLocation(id))
	await changes.log()
	return result
}

/**
 * Deletes a location with its attachments and floor plan. A floor plan with
 * content needs `confirmFloorplan`.
 */
export async function deleteLocation(
	id: number,
	confirmFloorplan = false,
): Promise<Result<LocationRow, Error>> {
	const current = await getLocation(id)
	if (Result.isError(current)) {
		return current
	}
	const blocked = await checkNoDependents([
		[
			locations,
			eq(locations.parent_id, id),
			'Location still has child locations; move or delete them first',
		],
		[racks, eq(racks.location_id, id), 'Location still has racks; move or delete them first'],
		[
			interfaces,
			unplacedOutletsAt(eq(interfaces.location_id, id)),
			'Location still has outlets; move them to another location first',
		],
	])
	if (Result.isError(blocked)) {
		return blocked
	}
	const floorplan = await checkFloorplanDelete({ location_id: id }, confirmFloorplan)
	if (Result.isError(floorplan)) {
		return floorplan
	}
	// Attachments go with their location; their files only after the commit.
	const deleted = await tryWrite(() => withTransaction(() => removeLocations([current.value])))
	if (Result.isError(deleted)) {
		return deleted
	}
	await removeAttachmentFiles(deleted.value)
	return Result.ok(current.value)
}
