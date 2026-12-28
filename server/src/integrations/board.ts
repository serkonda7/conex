/**
 * Link board: conex objects and external objects of one link level side by
 * side, with their link state and unambiguous match suggestions. Tenants, or
 * sites for providers with `link_level: 'site'`, are listed in full (global
 * users only; inactive and private customers only when linked); devices and
 * employees per conex tenant, against the ones of the external tenants linked
 * to it (devices of a site only against its console's). Inactive devices and external employees are ignored by default
 * (hidden unless toggled on, never suggested); linked ones stay visible as linked.
 */
import { eq, inArray, sql } from 'drizzle-orm'
import type {
	LinkBoard,
	LinkBoardExternal,
	LinkBoardLocal,
	IntegrationProvider as ProviderId,
} from 'shared/src/schemas'
import { primaryEmail, supportsVmMatching } from 'shared/src/schemas'
import { getDb } from '../db/connection'
import { memberOf } from '../db/employees'
import {
	clusters,
	devices,
	employees,
	sites,
	tenant_groups,
	tenants,
	virtual_machines,
	vm_interfaces,
} from '../schema'
import { deviceRoleScope, inDeviceScope } from './device_scope'
import { deviceTypeMatcher } from './import_device'
import { type ExternalLinkRow, listLinks, scopeLinks, tenantLevel } from './links'
import {
	group,
	type LocalDevice,
	type MatchResult,
	matchDevices,
	matchEmployees,
	normalizeName,
} from './match'
import { lastSyncedAt, linkedExternalTenants, localDevices, localEmployees } from './report'
import { readDevices, readDevicesByIds, readEmployees, readTenants } from './snapshot'
import type { ExternalDevice } from './types'

function joinDetail(...parts: (string | null)[]): string | null {
	const text = parts.filter((p) => p !== null && p !== '').join(' ')
	return text === '' ? null : text
}

function externalRow(
	base: Omit<LinkBoardExternal, 'link_id' | 'state' | 'entity_id' | 'entity_name'>,
	link: ExternalLinkRow | undefined,
	entityName: (id: number) => string | null,
): LinkBoardExternal {
	return {
		...base,
		link_id: link?.id ?? null,
		state: (link?.state as LinkBoardExternal['state']) ?? null,
		entity_id: link?.entity_id ?? null,
		entity_name:
			link?.entity_id !== null && link?.entity_id !== undefined
				? entityName(link.entity_id)
				: null,
	}
}

/** Suggests a name match when it is unique on both free sides. */
function uniqueNameMatches<L, E>(
	locals: L[],
	externals: E[],
	localName: (l: L) => string,
	externalName: (e: E) => string,
): Map<L, E> {
	const byLocal = group(locals, (l) => normalizeName(localName(l)))
	const byExternal = group(externals, (e) => normalizeName(externalName(e)))
	const out = new Map<L, E>()
	for (const [key, ls] of byLocal) {
		const es = byExternal.get(key)
		if (ls.length === 1 && es?.length === 1 && ls[0] !== undefined && es[0] !== undefined) {
			out.set(ls[0], es[0])
		}
	}
	return out
}

/** The links of one entity type, by external id and by linked / ignored conex id. */
function indexLinks(links: ExternalLinkRow[]): {
	byExternal: Map<string, ExternalLinkRow>
	linked: Map<number, ExternalLinkRow>
	ignored: Map<number, ExternalLinkRow>
} {
	const linked = new Map<number, ExternalLinkRow>()
	const ignored = new Map<number, ExternalLinkRow>()
	for (const link of links) {
		if (link.entity_id === null) {
			continue
		}
		if (link.state === 'linked') {
			linked.set(link.entity_id, link)
		} else if (link.state === 'ignored') {
			ignored.set(link.entity_id, link)
		}
	}
	return { byExternal: new Map(links.map((l) => [l.external_id, l])), linked, ignored }
}

/**
 * Adds to `localName` the names of conex objects linked to `externals` that
 * are not on this board (other tenant / company), looked up by `fetchNames`.
 */
async function addForeignNames(
	localName: Map<number, string>,
	externals: { external_id: string }[],
	linkByExternal: Map<string, ExternalLinkRow>,
	fetchNames: (ids: number[]) => Promise<{ id: number; name: string }[]>,
): Promise<void> {
	const foreignIds = externals
		.map((e) => linkByExternal.get(e.external_id)?.entity_id)
		.filter((id): id is number => id !== null && id !== undefined && !localName.has(id))
	if (foreignIds.length > 0) {
		for (const row of await fetchNames(foreignIds)) {
			localName.set(row.id, row.name)
		}
	}
}

/** Match candidates per conex id, for offering only unambiguous suggestions. */
function candidatesBy<P>(pairs: P[], idOf: (pair: P) => number): Map<number, P[]> {
	const candidates = new Map<number, P[]>()
	for (const pair of pairs) {
		candidates.set(idOf(pair), [...(candidates.get(idOf(pair)) ?? []), pair])
	}
	return candidates
}

/** Unlinked first, then linked, then ignored; by name within each. */
function compareLocal(a: LinkBoardLocal, b: LinkBoardLocal): number {
	const order = (l: LinkBoardLocal): number => (l.ignored ? 2 : l.external_id === null ? 0 : 1)
	return order(a) - order(b) || a.name.localeCompare(b.name)
}

/** Unlinked first, then linked, then ignored; by name within each. */
function compareExternal(a: LinkBoardExternal, b: LinkBoardExternal): number {
	const order = (e: LinkBoardExternal): number =>
		e.state === 'ignored' ? 2 : e.state === 'linked' ? 1 : 0
	return order(a) - order(b) || a.name.localeCompare(b.name)
}

/** Top-level board: tenants (detail: group), or sites (detail: tenant) for site links. */
export async function tenantBoard(provider: ProviderId): Promise<LinkBoard> {
	const level = tenantLevel(provider)
	const rows =
		level === 'site'
			? await getDb()
					.select({ id: sites.id, name: sites.name, group: tenants.name })
					.from(sites)
					.leftJoin(tenants, eq(sites.tenant_id, tenants.id))
					.orderBy(sites.name)
			: await getDb()
					.select({ id: tenants.id, name: tenants.name, group: tenant_groups.name })
					.from(tenants)
					.leftJoin(tenant_groups, eq(tenants.tenant_group_id, tenant_groups.id))
					.orderBy(tenants.name)
	const tenantName = new Map(rows.map((r) => [r.id, r.name]))
	const allExternal = [...(await readTenants(provider)).values()].sort((a, b) =>
		a.name.localeCompare(b.name),
	)
	const externalById = new Map(allExternal.map((e) => [e.external_id, e]))
	const {
		byExternal: linkByExternal,
		linked: linkByTenant,
		ignored: ignoredByTenant,
	} = indexLinks(await listLinks(provider, level))
	// Inactive and private customers are not offered for linking; ones
	// already linked stay listed so they can be unlinked.
	const externals = allExternal.filter(
		(e) =>
			(e.active && e.private !== true) ||
			linkByExternal.get(e.external_id)?.state === 'linked',
	)

	const suggestions = uniqueNameMatches(
		rows.filter((r) => !linkByTenant.has(r.id) && !ignoredByTenant.has(r.id)),
		externals.filter((e) => !linkByExternal.has(e.external_id)),
		(r) => r.name,
		(e) => e.name,
	)

	const local: LinkBoardLocal[] = rows
		.map((row): LinkBoardLocal => {
			const link = linkByTenant.get(row.id)
			const ignored = ignoredByTenant.get(row.id)
			const suggested = suggestions.get(row)
			return {
				id: row.id,
				name: row.name,
				detail: row.group,
				serial: null,
				active: true,
				link_id: link?.id ?? ignored?.id ?? null,
				external_id: link?.external_id ?? null,
				external_name: link ? (externalById.get(link.external_id)?.name ?? null) : null,
				ignored: ignored !== undefined && link === undefined,
				suggestion: suggested ? { external_id: suggested.external_id, via: 'name' } : null,
			}
		})
		.sort(compareLocal)
	const external = externals
		.map((e) =>
			externalRow(
				{
					external_id: e.external_id,
					name: e.name,
					detail: e.display_id,
					serial: null,
					active: e.active,
				},
				linkByExternal.get(e.external_id),
				(id) => tenantName.get(id) ?? null,
			),
		)
		.sort(compareExternal)
	return {
		provider,
		entity_type: level,
		synced_at: await lastSyncedAt(provider, 'any'),
		external_tenants: [],
		local,
		external,
	}
}

/**
 * Match candidates of a tenant's free devices: against all its external
 * tenants' devices, or per site against the site's console for site links.
 */
async function boardDeviceMatches(
	provider: ProviderId,
	tenantId: number,
	locals: (LocalDevice & { site_id: number | null })[],
	externals: ExternalDevice[],
): Promise<MatchResult> {
	if (tenantLevel(provider) === 'tenant') {
		return matchDevices(locals, externals)
	}
	const out: MatchResult = { auto: [], suggestions: [] }
	for (const scope of await scopeLinks(provider, [tenantId])) {
		const { auto, suggestions } = matchDevices(
			locals.filter((d) => d.site_id === scope.site_id),
			externals.filter((e) => e.external_tenant_id === scope.link.external_id),
		)
		out.auto.push(...auto)
		out.suggestions.push(...suggestions)
	}
	return out
}

async function localVms(
	tenantId: number,
): Promise<(LocalDevice & { site_id: null; status: string; host: string | null })[]> {
	const rows = await getDb()
		.select({
			id: virtual_machines.id,
			name: virtual_machines.name,
			status: virtual_machines.status,
			host: sql<string | null>`coalesce(${devices.name}, ${clusters.name})`,
		})
		.from(virtual_machines)
		.leftJoin(devices, eq(devices.id, virtual_machines.host_device_id))
		.leftJoin(clusters, eq(clusters.id, virtual_machines.cluster_id))
		.where(eq(virtual_machines.tenant_id, tenantId))
	const ports = await getDb()
		.select({ id: vm_interfaces.vm_id, mac: vm_interfaces.mac })
		.from(vm_interfaces)
		.where(
			inArray(
				vm_interfaces.vm_id,
				rows.map((r) => r.id),
			),
		)
	const byVm = group(ports, (p) => String(p.id))
	return rows.map((r) => ({
		...r,
		site_id: null,
		serial: null,
		device_id: null,
		macs: (byVm.get(String(r.id)) ?? []).flatMap((p) => (p.mac ? [p.mac] : [])),
	}))
}

export async function deviceBoard(provider: ProviderId, tenantId: number): Promise<LinkBoard> {
	const deviceLinks = indexLinks(await listLinks(provider, 'device'))
	const vmLinks = indexLinks(await listLinks(provider, 'virtual_machine'))
	const includeVms = supportsVmMatching(provider)
	const linkByExternal = new Map([...deviceLinks.byExternal, ...vmLinks.byExternal])
	const roleScope = await deviceRoleScope(provider)
	const physical = (await localDevices(eq(devices.tenant_id, tenantId))).filter(
		(d) => deviceLinks.linked.has(d.id) || inDeviceScope(roleScope, d.device_role_id),
	)
	const vms = includeVms ? await localVms(tenantId) : []
	// Matching needs unique numeric IDs across both tables. Keep the database ID for links.
	const locals = [...physical, ...vms].map((d, index) => {
		const vm = 'host' in d
		const links = vm ? vmLinks : deviceLinks
		return {
			...d,
			id: index,
			entityId: d.id,
			vm,
			detail: vm ? d.host : joinDetail(d.manufacturer, d.model),
			link: links.linked.get(d.id),
			ignored: links.ignored.get(d.id),
		}
	})
	const companies = await linkedExternalTenants(provider, tenantId)
	const externals = (
		await readDevices(
			provider,
			companies.map((c) => c.external_id),
		)
	)
		.filter((e) => includeVms || !vmLinks.byExternal.has(e.external_id))
		.sort((a, b) => a.name.localeCompare(b.name))
	const deviceNames = new Map(physical.map((d) => [d.id, d.name]))
	const vmNames = new Map(vms.map((d) => [d.id, d.name]))
	await addForeignNames(deviceNames, externals, deviceLinks.byExternal, (ids) =>
		getDb()
			.select({ id: devices.id, name: devices.name })
			.from(devices)
			.where(inArray(devices.id, ids)),
	)
	if (includeVms) {
		await addForeignNames(vmNames, externals, vmLinks.byExternal, (ids) =>
			getDb()
				.select({ id: virtual_machines.id, name: virtual_machines.name })
				.from(virtual_machines)
				.where(inArray(virtual_machines.id, ids)),
		)
	}
	const externalById = new Map(externals.map((e) => [e.external_id, e]))
	const foreignExternal = locals
		.map((d) => d.link?.external_id)
		.filter((id): id is string => id !== undefined && !externalById.has(id))
	for (const e of await readDevicesByIds(provider, foreignExternal)) {
		externalById.set(e.external_id, e)
	}

	// Inactive devices are ignored by default: never suggested or auto-linked.
	const { auto, suggestions } = await boardDeviceMatches(
		provider,
		tenantId,
		locals.filter((d) => d.status === 'active' && !d.link && !d.ignored),
		externals.filter((e) => e.active && !linkByExternal.has(e.external_id)),
	)
	// Only offer a suggestion when the device has exactly one candidate.
	const candidates = candidatesBy([...auto, ...suggestions], (pair) => pair.device_id)

	const local: LinkBoardLocal[] = locals
		.map((d): LinkBoardLocal => {
			const { link, ignored } = d
			// Inactive devices are ignored by default (no link row, so no
			// restore button); linking one still works via pick/drop.
			const defaultIgnored =
				d.status !== 'active' && link === undefined && ignored === undefined
			const pairs = candidates.get(d.id) ?? []
			const pair = pairs.length === 1 && !ignored && !defaultIgnored ? pairs[0] : undefined
			return {
				id: d.entityId,
				vm: d.vm,
				name: d.name,
				detail: d.detail,
				serial: d.serial,
				active: d.status === 'active',
				link_id: link?.id ?? ignored?.id ?? null,
				external_id: link?.external_id ?? null,
				external_name: link ? (externalById.get(link.external_id)?.name ?? null) : null,
				ignored: ignored !== undefined || defaultIgnored,
				suggestion: pair ? { external_id: pair.external_id, via: pair.via } : null,
			}
		})
		.sort(compareLocal)
	// Preselects the device type when the device is imported into conex.
	const typeOf = await deviceTypeMatcher()
	const external = externals
		.map((e) => {
			const link = linkByExternal.get(e.external_id)
			const vm = link?.entity_type === 'virtual_machine'
			const row = externalRow(
				{
					external_id: e.external_id,
					name: e.name,
					detail: joinDetail(e.manufacturer, e.model),
					serial: e.serial,
					active: e.active,
					device_type_id: typeOf(e),
					vm,
				},
				link,
				(id) => (vm ? vmNames : deviceNames).get(id) ?? null,
			)
			// Inactive devices are ignored by default (no link row, so no
			// restore button); linked ones stay visible as linked.
			return row.state === null && !e.active ? { ...row, state: 'ignored' as const } : row
		})
		.sort(compareExternal)
	return {
		provider,
		entity_type: 'device',
		synced_at: await lastSyncedAt(provider, tenantId),
		external_tenants: companies,
		local,
		external,
	}
}

/** Like {@link deviceBoard}: employees of one tenant against its external tenants'. */
export async function employeeBoard(provider: ProviderId, tenantId: number): Promise<LinkBoard> {
	const locals = (await localEmployees(memberOf(tenantId))).sort((a, b) =>
		a.name.localeCompare(b.name),
	)
	const companies = await linkedExternalTenants(provider, tenantId)
	const companyIds = new Set(companies.map((c) => c.external_id))
	const allExternal = await readEmployees(provider)
	const externals = allExternal
		.filter((e) => e.external_tenant_ids.some((c) => companyIds.has(c)))
		.sort((a, b) => a.name.localeCompare(b.name))
	const {
		byExternal: linkByExternal,
		linked: linkByEmployee,
		ignored: ignoredByEmployee,
	} = indexLinks(await listLinks(provider, 'employee'))

	const localName = new Map(locals.map((e) => [e.id, e.name]))
	await addForeignNames(localName, externals, linkByExternal, (ids) =>
		getDb()
			.select({ id: employees.id, name: employees.name })
			.from(employees)
			.where(inArray(employees.id, ids)),
	)
	const externalName = new Map(allExternal.map((e) => [e.external_id, e.name]))

	const { auto, suggestions } = matchEmployees(
		locals.filter((e) => !linkByEmployee.has(e.id) && !ignoredByEmployee.has(e.id)),
		externals.filter((e) => e.active && !linkByExternal.has(e.external_id)),
	)
	// Only offer a suggestion when the employee has exactly one candidate.
	const candidates = candidatesBy([...auto, ...suggestions], (pair) => pair.employee_id)

	const local: LinkBoardLocal[] = locals
		.map((e): LinkBoardLocal => {
			const link = linkByEmployee.get(e.id)
			const ignored = ignoredByEmployee.get(e.id)
			const pairs = candidates.get(e.id) ?? []
			const pair = pairs.length === 1 && !ignored ? pairs[0] : undefined
			return {
				id: e.id,
				name: e.name,
				detail: primaryEmail(e.emails),
				serial: null,
				active: e.active,
				link_id: link?.id ?? ignored?.id ?? null,
				external_id: link?.external_id ?? null,
				external_name: link ? (externalName.get(link.external_id) ?? null) : null,
				ignored: ignored !== undefined,
				suggestion: pair ? { external_id: pair.external_id, via: pair.via } : null,
			}
		})
		.sort(compareLocal)
	const external = externals
		.map((e) => {
			const row = externalRow(
				{
					external_id: e.external_id,
					name: e.name,
					detail: e.email || null,
					serial: null,
					active: e.active,
				},
				linkByExternal.get(e.external_id),
				(id) => localName.get(id) ?? null,
			)
			return row.state === null && !e.active ? { ...row, state: 'ignored' as const } : row
		})
		.sort(compareExternal)
	return {
		provider,
		entity_type: 'employee',
		synced_at: await lastSyncedAt(provider, 'any'),
		external_tenants: companies,
		local,
		external,
	}
}
