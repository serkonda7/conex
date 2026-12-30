/**
 * Tenancy API wrappers: typed tenants/sites/locations/site-groups calls
 * over the hono RPC client. Errors surface as `Result.err` with the server's
 * `{ error }` message.
 */
import type { Result } from 'better-result'
import type {
	LocationListRow,
	LocationRow,
	SiteCounts,
	SiteGroupRow,
	SiteListItem,
	SiteRow,
	TenantCounts,
	TenantDetail,
	TenantGroupListItem,
	TenantGroupRow,
	TenantListItem,
	TenantPage,
	TenantRow,
} from 'server/src/db/tenancy'
import type {
	DeleteQuery,
	LocationCreate,
	LocationListQuery,
	LocationType,
	LocationUpdate,
	Page,
	SiteCreate,
	SiteGroupCreate,
	SiteGroupListQuery,
	SiteGroupUpdate,
	SiteListQuery,
	SiteUpdate,
	TenantContextJson,
	TenantCreate,
	TenantGroupCreate,
	TenantGroupListQuery,
	TenantGroupUpdate,
	TenantListQuery,
	TenantUpdate,
} from 'shared/src/types'
import { t } from '../i18n'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export type {
	LocationListRow,
	LocationRow,
	LocationType,
	SiteCounts,
	SiteGroupRow,
	SiteListItem,
	SiteRow,
	TenantCounts,
	TenantDetail,
	TenantGroupListItem,
	TenantGroupRow,
	TenantPage,
	TenantRow,
}

/** Tenant row for the list view, with NetBox-style related-object counts. */
export type TenantWithCounts = TenantListItem

// ---------------------------------------------------------------------------
// Tenant groups
// ---------------------------------------------------------------------------

export type TenantGroupSort = TenantGroupListQuery['sort']

export async function fetch_tenant_context(): Promise<Result<TenantContextJson, Error>> {
	return to_result<TenantContextJson>(
		await client.tenants.context.$get(),
		failed.list('noun.tenant'),
	)
}

export async function fetch_tenant_groups(
	filters?: Partial<TenantGroupListQuery>,
): Promise<Result<Page<TenantGroupListItem>, Error>> {
	return getPage<TenantGroupListItem>(
		filters,
		(paged) =>
			client['tenant-groups'].$get({
				query: to_query({
					...paged,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.tenantGroup'),
	)
}

export async function fetch_tenant_group(id: number): Promise<Result<TenantGroupRow, Error>> {
	const res = await client['tenant-groups'][':id'].$get(by_id(id))
	return to_result<TenantGroupRow>(res, failed.load('noun.tenantGroup'))
}

export async function create_tenant_group(
	input: TenantGroupCreate,
): Promise<Result<TenantGroupRow, Error>> {
	const res = await client['tenant-groups'].$post({ json: input })
	return to_result<TenantGroupRow>(res, failed.create('noun.tenantGroup'))
}

export async function update_tenant_group(
	id: number,
	patch: TenantGroupUpdate,
): Promise<Result<TenantGroupRow, Error>> {
	const res = await client['tenant-groups'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<TenantGroupRow>(res, failed.update('noun.tenantGroup'))
}

export async function delete_tenant_group(id: number): Promise<Result<unknown, Error>> {
	const res = await client['tenant-groups'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.tenantGroup'))
}

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------

export type TenantSort = TenantListQuery['sort']

export async function fetch_tenants(
	filters?: Partial<TenantListQuery>,
): Promise<Result<Page<TenantWithCounts>, Error>> {
	return getPage<TenantWithCounts>(
		filters,
		(paged) =>
			client.tenants.$get({
				query: to_query({
					...paged,
					group: filters?.group,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.tenant'),
	)
}

/** The tenant with the object counts of its detail page. */
export async function fetch_tenant(id: number): Promise<Result<TenantPage, Error>> {
	const res = await client.tenants[':id'].$get(by_id(id))
	return to_result<TenantPage>(res, failed.load('noun.tenant'))
}

export async function create_tenant(input: TenantCreate): Promise<Result<TenantDetail, Error>> {
	const res = await client.tenants.$post({ json: input })
	return to_result<TenantDetail>(res, failed.create('noun.tenant'))
}

export async function update_tenant(
	id: number,
	patch: TenantUpdate,
): Promise<Result<TenantDetail, Error>> {
	const res = await client.tenants[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<TenantDetail>(res, failed.update('noun.tenant'))
}

/** Uploads the customer logo, replacing the current one. */
export async function upload_tenant_logo(
	id: number,
	file: File,
): Promise<Result<TenantDetail, Error>> {
	const res = await client.tenants[':id'].logo.$put({ ...by_id(id), form: { file } })
	return to_result<TenantDetail>(res, t('logo.uploadFailed'))
}

export async function remove_tenant_logo(id: number): Promise<Result<TenantDetail, Error>> {
	const res = await client.tenants[':id'].logo.$delete(by_id(id))
	return to_result<TenantDetail>(res, t('logo.removeFailed'))
}

/** `opts.confirm` also deletes the tenant's sites and site groups (see `DeleteImpactError`). */
export async function delete_tenant(
	id: number,
	opts?: DeleteQuery,
): Promise<Result<unknown, Error>> {
	const res = await client.tenants[':id'].$delete({
		...by_id(id),
		query: to_query({ confirm: opts?.confirm }),
	})
	return to_result<unknown>(res, failed.delete('noun.tenant'))
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export type SiteSort = SiteListQuery['sort']

export async function fetch_sites(
	filters?: Partial<SiteListQuery>,
): Promise<Result<Page<SiteListItem>, Error>> {
	return getPage<SiteListItem>(
		filters,
		(paged) =>
			client.sites.$get({
				query: to_query({
					...paged,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					group: filters?.group,
					has_floorplan: filters?.has_floorplan,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.site'),
	)
}

export async function fetch_site(id: number): Promise<Result<SiteRow, Error>> {
	const res = await client.sites[':id'].$get(by_id(id))
	return to_result<SiteRow>(res, failed.load('noun.site'))
}

/** The site's object counts for the stat strip of its detail page. */
export async function fetch_site_counts(id: number): Promise<Result<SiteCounts, Error>> {
	const res = await client.sites[':id'].counts.$get(by_id(id))
	return to_result<SiteCounts>(res, failed.load('noun.site'))
}

export async function create_site(input: SiteCreate): Promise<Result<SiteRow, Error>> {
	const res = await client.sites.$post({ json: input })
	return to_result<SiteRow>(res, failed.create('noun.site'))
}

export async function update_site(id: number, patch: SiteUpdate): Promise<Result<SiteRow, Error>> {
	const res = await client.sites[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<SiteRow>(res, failed.update('noun.site'))
}

/** `opts.confirm` also deletes the site's locations and floor-plan data (see `DeleteImpactError`). */
export async function delete_site(id: number, opts?: DeleteQuery): Promise<Result<unknown, Error>> {
	const res = await client.sites[':id'].$delete({
		...by_id(id),
		query: to_query({ confirm: opts?.confirm }),
	})
	return to_result<unknown>(res, failed.delete('noun.site'))
}

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

export type LocationSort = LocationListQuery['sort']

/** `type` defaults to `other` and `level` to none server-side; the tenant is the site's. */
export type LocationCreateInput = Omit<LocationCreate, 'type' | 'level'> & {
	type?: LocationType
	level?: number | null
}

export async function fetch_locations(
	filters?: Partial<LocationListQuery>,
): Promise<Result<Page<LocationListRow>, Error>> {
	return getPage<LocationListRow>(
		filters,
		(paged) =>
			client.locations.$get({
				query: to_query({
					...paged,
					site: filters?.site,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					parent: filters?.parent,
					type: filters?.type,
					search_type: filters?.search_type,
					has_floorplan: filters?.has_floorplan,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.location'),
	)
}

export async function fetch_location(id: number): Promise<Result<LocationRow, Error>> {
	const res = await client.locations[':id'].$get(by_id(id))
	return to_result<LocationRow>(res, failed.load('noun.location'))
}

export async function create_location(
	input: LocationCreateInput,
): Promise<Result<LocationRow, Error>> {
	const res = await client.locations.$post({ json: input })
	return to_result<LocationRow>(res, failed.create('noun.location'))
}

export async function update_location(
	id: number,
	patch: LocationUpdate,
): Promise<Result<LocationRow, Error>> {
	const res = await client.locations[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<LocationRow>(res, failed.update('noun.location'))
}

/** Employees sitting at a desk (empty for other location types). */
export async function fetch_location_employees(
	id: number,
): Promise<Result<{ id: number; name: string }[], Error>> {
	const res = await client.locations[':id'].employees.$get(by_id(id))
	return to_result<{ id: number; name: string }[]>(res, failed.list('noun.employee'))
}

/** `opts.confirm` also deletes the location's floor-plan data (see `DeleteImpactError`). */
export async function delete_location(
	id: number,
	opts?: DeleteQuery,
): Promise<Result<unknown, Error>> {
	const res = await client.locations[':id'].$delete({
		...by_id(id),
		query: to_query({ confirm: opts?.confirm }),
	})
	return to_result<unknown>(res, failed.delete('noun.location'))
}

// ---------------------------------------------------------------------------
// Site groups
// ---------------------------------------------------------------------------

export type SiteGroupSort = SiteGroupListQuery['sort']

export async function fetch_site_groups(
	filters?: Partial<SiteGroupListQuery>,
): Promise<Result<Page<SiteGroupRow>, Error>> {
	return getPage<SiteGroupRow>(
		filters,
		(paged) =>
			client['site-groups'].$get({
				query: to_query({
					...paged,
					tenant: filters?.tenant,
					tenant_group: filters?.tenant_group,
					sort: filters?.sort ?? 'name',
					order: filters?.order ?? 'asc',
				}),
			}),
		failed.list('noun.siteGroup'),
	)
}

export async function fetch_site_group(id: number): Promise<Result<SiteGroupRow, Error>> {
	const res = await client['site-groups'][':id'].$get(by_id(id))
	return to_result<SiteGroupRow>(res, failed.load('noun.siteGroup'))
}

export async function create_site_group(
	input: SiteGroupCreate,
): Promise<Result<SiteGroupRow, Error>> {
	const res = await client['site-groups'].$post({ json: input })
	return to_result<SiteGroupRow>(res, failed.create('noun.siteGroup'))
}

export async function update_site_group(
	id: number,
	patch: SiteGroupUpdate,
): Promise<Result<SiteGroupRow, Error>> {
	const res = await client['site-groups'][':id'].$patch({ ...by_id(id), json: patch })
	return to_result<SiteGroupRow>(res, failed.update('noun.siteGroup'))
}

export async function delete_site_group(id: number): Promise<Result<unknown, Error>> {
	const res = await client['site-groups'][':id'].$delete({ ...by_id(id), query: {} })
	return to_result<unknown>(res, failed.delete('noun.siteGroup'))
}
