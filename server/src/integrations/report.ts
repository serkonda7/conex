/**
 * Consistency report: compares conex tenants/devices/employees with the
 * stored snapshot through the link table. Computed on request (no findings
 * table).
 *
 * Only `active` conex devices/employees are reported as missing externally,
 * and only active external ones as missing in conex; linked ones in any
 * state are still compared.
 *
 * External tenants link to conex tenants, or to sites for providers with
 * `link_level: 'site'` (UniFi consoles): then every site is reported as
 * linked or not, a tenant has one external tenant per linked site, and
 * devices are matched per site against its console instead of per tenant.
 * Levels the provider does not support (employees, customer numbers,
 * priority tags) produce no findings.
 *
 * An external employee that is inactive while the linked conex employee is
 * still active is its own finding (`employee_inactive_in_external`): the
 * offboarding signal, resolved by deactivating the employee in conex.
 */
import { Result } from 'better-result'
import { and, asc, desc, eq, inArray, isNull, or, type SQL } from 'drizzle-orm'
import { normalizePhone } from 'shared/src/phone'
import { priorityLabel } from 'shared/src/priority'
import type {
	AcceptableMismatchField,
	DeviceCompareField,
	DeviceIntegrationStatus,
	EmployeeCompareField,
	EmployeeEmail,
	EmployeeIntegrationStatus,
	EmployeePhone,
	ExternalDeviceJson,
	ExternalEmployeeJson,
	ExternalTenantJson,
	FieldComparison,
	FindingKind,
	IntegrationCapabilities,
	IntegrationFinding,
	IntegrationReport,
	IntegrationProvider as ProviderId,
	TenantEmail,
	TenantIntegrationStatus,
	VmIntegrationStatus,
} from 'shared/src/schemas'
import {
	DEVICE_COMPARE_FIELDS,
	EMPLOYEE_COMPARE_FIELDS,
	emailDomain,
	ipHost,
	normalizeIpAddress,
	OTHER_PORT_KINDS,
} from 'shared/src/schemas'
import { getDb } from '../db/connection'
import { employeeTenantIds, memberCondition } from '../db/employees'
import { type TenantFilterParams, tenantConditions } from '../db/list'
import {
	device_types,
	devices,
	employee_tenants,
	employees,
	interfaces,
	manufacturers,
	priorities,
	sites,
	sync_runs,
	tenants,
} from '../schema'
import { loadDeviceAddresses } from './device_addresses'
import { deviceRoleScope, inDeviceScope } from './device_scope'
import {
	deviceScopeLinks,
	type ExternalLinkRow,
	linkJson,
	linkOf,
	listLinks,
	scopeLinks,
	tenantLinks,
} from './links'
import {
	matchDevices,
	matchEmployees,
	normalizeEmail,
	normalizeMacs,
	normalizeName,
	normalizeSerial,
} from './match'
import { comparePortPeers } from './port_peers'
import { providerDefinition } from './registry'
import {
	hasEmployees,
	readDevice,
	readDevices,
	readDevicesFor,
	readEmployee,
	readEmployees,
	readEmployeesFor,
	readTags,
	readTenant,
	readTenants,
} from './snapshot'
import { externalRecordUrl, externalRemoteUrl, externalTenantUrl, getIntegrationRow } from './store'
import type { ExternalDevice, ExternalEmployee } from './types'

export interface LocalDeviceRow {
	id: number
	name: string
	serial: string | null
	device_id: string | null
	status: string
	tenant_id: number | null
	site_id: number | null
	device_role_id: number
	manufacturer: string
	model: string
	part_number: string | null
	/** Normalized MACs of the device's ports. */
	macs: string[]
	/** Host parts of the static IP addresses on the device's ports. */
	ips: string[]
}

export async function localDevices(where: SQL | undefined): Promise<LocalDeviceRow[]> {
	const query = getDb()
		.select({
			id: devices.id,
			name: devices.name,
			serial: devices.serial,
			device_id: devices.device_id,
			status: devices.status,
			tenant_id: devices.tenant_id,
			site_id: devices.site_id,
			device_role_id: devices.device_role_id,
			manufacturer: manufacturers.name,
			model: device_types.model,
			part_number: device_types.part_number,
		})
		.from(devices)
		.innerJoin(device_types, eq(devices.device_type_id, device_types.id))
		.innerJoin(manufacturers, eq(device_types.manufacturer_id, manufacturers.id))
		.where(where)
	const [addresses, rows] = await Promise.all([loadDeviceAddresses(where), query])
	return rows.map((row) => ({
		...row,
		macs: addresses.get(row.id)?.macs ?? [],
		ips: addresses.get(row.id)?.ips ?? [],
	}))
}

const NORMALIZERS: Record<DeviceCompareField, (raw: string | null) => string | null> = {
	name: normalizeName,
	serial: normalizeSerial,
	manufacturer: normalizeName,
	model: normalizeName,
}

function localValue(device: LocalDeviceRow, field: DeviceCompareField): string | null {
	return device[field]
}

function remoteValue(device: ExternalDevice, field: DeviceCompareField): string | null {
	return device[field]
}

/** Device type fields; TANSS and octoja name manufacturers and models too freely to compare. */
const TYPE_FIELDS: ReadonlySet<DeviceCompareField> = new Set(['manufacturer', 'model'])
const TYPE_UNCOMPARED_PROVIDERS: ReadonlySet<ProviderId> = new Set(['tanss', 'octoja'])

/** UniFi model names may use spaces where the article number uses hyphens. */
function normalizeUnifiModel(raw: string | null): string | null {
	const key = (normalizeName(raw) ?? '').replace(/[\s-]/g, '')
	return key === '' ? null : key
}

/** A conex network port as compared to a UniFi switch port. */
export interface LocalPortState {
	id: number
	name: string
	enabled: boolean
	/** Cabled in conex. */
	connected: boolean
}

/** Same one-based numbering as DevicePortTable, independent of custom port names. */
export async function localPortStates(deviceIds: number[]): Promise<Map<number, LocalPortState[]>> {
	const states = new Map<number, LocalPortState[]>()
	if (deviceIds.length === 0) {
		return states
	}
	const rows = await getDb()
		.select({
			id: interfaces.id,
			name: interfaces.name,
			device_id: interfaces.device_id,
			kind: interfaces.kind,
			side: interfaces.side,
			enabled: interfaces.enabled,
			connected: interfaces.connected,
		})
		.from(interfaces)
		.where(inArray(interfaces.device_id, deviceIds))
		.orderBy(asc(interfaces.id))
	for (const row of rows) {
		if (row.side !== null || OTHER_PORT_KINDS.has(row.kind)) {
			continue
		}
		const ports = states.get(row.device_id) ?? []
		ports.push({ id: row.id, name: row.name, enabled: row.enabled, connected: row.connected })
		states.set(row.device_id, ports)
	}
	return states
}

/**
 * Field-by-field comparison. A value missing on either side is shown but not
 * counted as a mismatch (`equal: true`), except a value missing in conex for a
 * field in `pull` or for the part number compared to UniFi's model (which
 * also matches the device type's model name).
 */
function compareFields(
	provider: ProviderId,
	local: LocalDeviceRow,
	remote: ExternalDevice,
	pull: readonly DeviceCompareField[],
	ports: LocalPortState[] = [],
): FieldComparison[] {
	return [
		...compareScalarFields(provider, local, remote, pull, ports),
		...compareAddresses(local, remote),
	]
}

/**
 * Display-only MAC and IP comparison. Providers often report one address of
 * a multi-port device, so the remote set only has to be a subset of the local
 * one; an empty side is not a mismatch.
 */
function compareAddresses(local: LocalDeviceRow, remote: ExternalDevice): FieldComparison[] {
	const remoteMacs = normalizeMacs(remote.macs)
	const remoteIps = [
		...new Set(
			remote.ips.flatMap((raw) => {
				const ip = normalizeIpAddress(raw)
				return ip === null ? [] : [ipHost(ip)]
			}),
		),
	]
	const compare = (field: 'macs' | 'ips', l: string[], r: string[]): FieldComparison => ({
		field,
		local: l.length > 0 ? l.join(', ') : null,
		remote: r.length > 0 ? r.join(', ') : null,
		equal: l.length === 0 || r.every((x) => l.includes(x)),
	})
	return [compare('macs', local.macs, remoteMacs), compare('ips', local.ips, remoteIps)]
}

function compareScalarFields(
	provider: ProviderId,
	local: LocalDeviceRow,
	remote: ExternalDevice,
	pull: readonly DeviceCompareField[],
	ports: LocalPortState[],
): FieldComparison[] {
	const fields: FieldComparison[] = DEVICE_COMPARE_FIELDS.filter(
		(field) => !(TYPE_FIELDS.has(field) && TYPE_UNCOMPARED_PROVIDERS.has(provider)),
	).map((field) => {
		const unifiModel = provider === 'unifi' && field === 'model'
		const r = remoteValue(remote, field)
		const normalize = unifiModel ? normalizeUnifiModel : NORMALIZERS[field]
		const nr = normalize(r)
		let l = unifiModel ? local.part_number : localValue(local, field)
		// UniFi Site Manager is inconsistent: its model field holds the article
		// number for some devices and the model name for others, so fall back to
		// the device type's model name when the article number doesn't match.
		if (unifiModel && nr !== null && normalize(l) !== nr && normalize(local.model) === nr) {
			l = local.model
		}
		const nl = normalize(l)
		const missing = nr === null || (nl === null && !unifiModel && !pull.includes(field))
		return {
			field: unifiModel ? 'part_number' : field,
			local: l,
			remote: r,
			equal: missing || nl === nr,
		}
	})
	if (provider === 'unifi' && remote.port_enabled) {
		for (const [index, port] of ports.entries()) {
			const reported = remote.port_enabled[index + 1]
			if (reported !== undefined) {
				fields.push({
					field: 'port_enabled',
					port_number: index + 1,
					port: {
						interface_id: port.id,
						cabled: port.connected,
						last_seen: remote.port_last_seen?.[index + 1] ?? null,
						up: remote.ports_up?.includes(index + 1) ?? false,
						uplink: remote.uplink_ports?.includes(index + 1) ?? false,
					},
					local: port.enabled ? 'enabled' : 'disabled',
					remote: reported ? 'enabled' : 'disabled',
					equal: port.enabled === reported,
				})
			}
		}
	}
	return fields
}

export interface LocalEmployeeRow {
	id: number
	name: string
	first_name: string | null
	last_name: string
	salutation: string | null
	title: string | null
	emails: EmployeeEmail[]
	phones: EmployeePhone[]
	active: boolean
	/** Membership order: first = primary tenant. */
	tenant_ids: number[]
}

export async function localEmployees(where: SQL | undefined): Promise<LocalEmployeeRow[]> {
	return getDb()
		.select({
			id: employees.id,
			name: employees.name,
			first_name: employees.first_name,
			last_name: employees.last_name,
			salutation: employees.salutation,
			title: employees.title,
			emails: employees.emails,
			phones: employees.phones,
			active: employees.active,
			tenant_ids: employeeTenantIds,
		})
		.from(employees)
		.where(where)
}

/** Phone numbers in international format (see `normalizePhone`); null when empty. */
function phoneKey(raw: string | null): string | null {
	const key = normalizePhone(raw ?? '')
	return key === '' || key === '+' ? null : key
}

const EMPLOYEE_NORMALIZERS: Record<EmployeeCompareField, (raw: string | null) => string | null> = {
	first_name: normalizeName,
	last_name: normalizeName,
	salutation: normalizeName,
	title: normalizeName,
	email: normalizeEmail,
	phone: phoneKey,
	mobile: phoneKey,
}

/** conex values of `field`: every address / number of that kind, single fields as one entry. */
function localEmployeeValues(local: LocalEmployeeRow, field: EmployeeCompareField): string[] {
	switch (field) {
		case 'email':
			return local.emails.map((e) => e.address)
		case 'phone':
		case 'mobile':
			return local.phones.filter((p) => p.type === field).map((p) => p.number)
		default: {
			const value = local[field]
			return value === null ? [] : [value]
		}
	}
}

/**
 * Like {@link compareFields}, for employees. Mail addresses and phone numbers
 * are equal when any conex entry of that kind matches the external value
 * (aliases, private numbers); otherwise the primary entry is shown.
 */
export function compareEmployeeFields(
	local: LocalEmployeeRow,
	remote: ExternalEmployee,
): FieldComparison[] {
	return EMPLOYEE_COMPARE_FIELDS.map((field) => {
		const r = remote[field]
		const normalize = EMPLOYEE_NORMALIZERS[field]
		const nr = normalize(r)
		const values = localEmployeeValues(local, field)
		const matched = values.find((value) => nr !== null && normalize(value) === nr)
		const l = matched ?? values[0] ?? null
		const nl = normalize(l)
		return { field, local: l, remote: r, equal: nl === null || nr === null || nl === nr }
	})
}

function finding(kind: FindingKind, values: Partial<IntegrationFinding>): IntegrationFinding {
	return {
		kind,
		tenant_id: null,
		tenant_name: null,
		site_id: null,
		site_name: null,
		device_id: null,
		device_name: null,
		employee_id: null,
		employee_name: null,
		link_id: null,
		external_id: null,
		external_name: null,
		external_tenant_id: null,
		field: null,
		local: null,
		remote: null,
		...values,
	}
}

/**
 * When the last successful sync covering the devices of `tenantId` (null: of
 * every tenant) finished: a run of another tenant does not make them fresh.
 * `any` counts every run, for data each run fetches in full (tenants, employees).
 */
export async function lastSyncedAt(
	provider: ProviderId,
	tenantId: number | null | 'any',
): Promise<number | null> {
	const covers =
		tenantId === 'any'
			? undefined
			: tenantId === null
				? isNull(sync_runs.tenant_id)
				: or(isNull(sync_runs.tenant_id), eq(sync_runs.tenant_id, tenantId))
	const row = (
		await getDb()
			.select({ finished_at: sync_runs.finished_at })
			.from(sync_runs)
			.where(and(eq(sync_runs.provider, provider), eq(sync_runs.state, 'ok'), covers))
			.orderBy(desc(sync_runs.finished_at))
			.limit(1)
	)[0]
	return row?.finished_at ?? null
}

/** Finding kind of a differing compared device field. */
function deviceMismatchKind(field: FieldComparison['field']): FindingKind {
	switch (field) {
		case 'port_enabled':
			return 'device_port_mismatch'
		case 'port_peer':
			return 'device_connection_mismatch'
		default:
			return 'device_mismatch'
	}
}

/** Site of a site-level report. */
interface ReportSite {
	id: number
	name: string
	tenant_id: number | null
}

/**
 * Sites of the reported tenants; the global view (`includeUnmapped`) also
 * gets tenant-less sites.
 */
async function reportedSites(tenantIds: number[], includeUnmapped: boolean): Promise<ReportSite[]> {
	if (!includeUnmapped && tenantIds.length === 0) {
		return []
	}
	return getDb()
		.select({ id: sites.id, name: sites.name, tenant_id: sites.tenant_id })
		.from(sites)
		.where(includeUnmapped ? undefined : inArray(sites.tenant_id, tenantIds))
		.orderBy(sites.name)
}

/** Linked and ignored conex ids of the external-tenant links. */
function indexTopLinks(links: ExternalLinkRow[]): {
	linked: Map<number, ExternalLinkRow[]>
	ignored: Set<number>
} {
	const linked = new Map<number, ExternalLinkRow[]>()
	const ignored = new Set<number>()
	for (const link of links.toSorted((a, b) => a.id - b.id)) {
		if (link.state === 'linked' && link.entity_id !== null) {
			linked.set(link.entity_id, [...(linked.get(link.entity_id) ?? []), link])
		} else if (link.state === 'ignored' && link.entity_id !== null) {
			ignored.add(link.entity_id)
		}
	}
	return { linked, ignored }
}

/**
 * Tenant level: unlinked tenants and their linked external tenants' state;
 * fills `liveCompanies` with the live ones.
 */
function tenantFindings(
	tenantRows: {
		id: number
		name: string
		customer_number: string | null
		emails: TenantEmail[]
	}[],
	links: ExternalLinkRow[],
	externalTenants: Map<string, ExternalTenantJson>,
	capabilities: IntegrationCapabilities,
	liveCompanies: Map<number, string[]>,
): IntegrationFinding[] {
	const findings: IntegrationFinding[] = []
	const { linked: linksByTenant, ignored: ignoredTenants } = indexTopLinks(links)
	for (const tenant of tenantRows) {
		const linked = linksByTenant.get(tenant.id) ?? []
		const base = { tenant_id: tenant.id, tenant_name: tenant.name }
		if (linked.length === 0) {
			if (!ignoredTenants.has(tenant.id)) {
				findings.push(finding('tenant_unlinked', base))
			}
			continue
		}
		for (const link of linked) {
			const external = externalTenants.get(link.external_id)
			const withLink = { ...base, link_id: link.id, external_id: link.external_id }
			if (!external) {
				findings.push(finding('tenant_stale', withLink))
				continue
			}
			liveCompanies.set(tenant.id, [
				...(liveCompanies.get(tenant.id) ?? []),
				external.external_id,
			])
			const withName = { ...withLink, external_name: external.name }
			if (!external.active) {
				findings.push(finding('tenant_inactive', withName))
			}
			// Mail domain of the tenant's primary address among the verified ones (M365).
			const domain = emailDomain(tenant.emails)?.toLowerCase() ?? null
			if (
				external.domains !== undefined &&
				external.domains.length > 0 &&
				domain !== null &&
				!external.domains.includes(domain)
			) {
				findings.push(
					finding('tenant_domain_unverified', {
						...withName,
						field: 'domain',
						local: domain,
						remote: external.domains.join(', '),
					}),
				)
			}
			if (!capabilities.customer_numbers) {
				continue
			}
			const localNumber = tenant.customer_number?.trim() || null
			const remoteNumber = external.display_id?.trim() || null
			// Customer numbers identify the company: a missing number on either
			// side counts as a difference (only both-empty is equal). Compared
			// case-insensitively, like device IDs.
			if ((localNumber?.toUpperCase() ?? null) !== (remoteNumber?.toUpperCase() ?? null)) {
				findings.push(
					finding('tenant_customer_number_mismatch', {
						...withName,
						field: 'customer_number',
						local: tenant.customer_number,
						remote: external.display_id,
					}),
				)
			}
		}
	}
	return findings
}

/**
 * Site level (`link_level: 'site'`): unlinked sites and their linked external
 * tenants' state; fills `liveBySite` and, per site tenant, `liveCompanies`.
 */
function siteFindings(
	siteRows: ReportSite[],
	links: ExternalLinkRow[],
	externalTenants: Map<string, ExternalTenantJson>,
	siteBase: (site: ReportSite) => Partial<IntegrationFinding>,
	liveCompanies: Map<number, string[]>,
	liveBySite: Map<number, string[]>,
): IntegrationFinding[] {
	const findings: IntegrationFinding[] = []
	const { linked: linksBySite, ignored: ignoredSites } = indexTopLinks(links)
	for (const site of siteRows) {
		const link = linksBySite.get(site.id)?.[0]
		const base = siteBase(site)
		if (!link) {
			if (!ignoredSites.has(site.id)) {
				findings.push(finding('site_unlinked', base))
			}
			continue
		}
		const external = externalTenants.get(link.external_id)
		const linked = { ...base, link_id: link.id, external_id: link.external_id }
		if (!external) {
			findings.push(finding('tenant_stale', linked))
			continue
		}
		liveBySite.set(site.id, [external.external_id])
		if (site.tenant_id !== null) {
			liveCompanies.set(site.tenant_id, [
				...(liveCompanies.get(site.tenant_id) ?? []),
				external.external_id,
			])
		}
		if (!external.active) {
			findings.push(finding('tenant_inactive', { ...linked, external_name: external.name }))
		}
	}
	return findings
}

/**
 * Builds the report for the tenants selected by `filter`. `includeUnmapped`
 * adds external tenants that no conex tenant links to (global view only:
 * scoped users must not see other customers) and priorities without a
 * ticket tag of the same name (shared catalog data, so not per tenant).
 */
export async function buildReport(
	provider: ProviderId,
	filter: TenantFilterParams,
	includeUnmapped: boolean,
): Promise<IntegrationReport> {
	const findings: IntegrationFinding[] = []
	const { capabilities, coversDevice } = providerDefinition(provider)
	const level = capabilities.link_level
	const tenantQuery = getDb()
		.select({
			id: tenants.id,
			name: tenants.name,
			customer_number: tenants.customer_number,
			emails: tenants.emails,
		})
		.from(tenants)
		.where(and(...tenantConditions(tenants.id, filter)))
		.orderBy(tenants.name)
	const [tenantRows, externalTenants, topLinks, deviceLinks, vmLinks, roleScope, syncedAt] =
		await Promise.all([
			tenantQuery,
			readTenants(provider),
			listLinks(provider, level),
			listLinks(provider, 'device'),
			listLinks(provider, 'virtual_machine'),
			// Unlinked devices outside the integration's role scope are not expected there.
			deviceRoleScope(provider),
			lastSyncedAt(provider, filter.tenant ?? null),
		])
	const tenantName = new Map(tenantRows.map((t) => [t.id, t.name]))

	// Tenant / site level ---------------------------------------------------
	const tenantIds = tenantRows.map((t) => t.id)
	const tenantRowByExternal = new Map(topLinks.map((link) => [link.external_id, link]))
	// conex tenant → linked external tenant ids that still exist.
	const liveCompanies = new Map<number, string[]>()
	// Device groups (tenants, or sites for site links) → their live external tenant ids.
	let liveGroups = liveCompanies
	const siteRows = level === 'site' ? await reportedSites(tenantIds, includeUnmapped) : []
	const siteById = new Map(siteRows.map((site) => [site.id, site]))
	const siteBase = (site: ReportSite | undefined): Partial<IntegrationFinding> => ({
		tenant_id: site?.tenant_id ?? null,
		tenant_name:
			site?.tenant_id !== null && site?.tenant_id !== undefined
				? (tenantName.get(site.tenant_id) ?? null)
				: null,
		site_id: site?.id ?? null,
		site_name: site?.name ?? null,
	})
	if (level === 'site') {
		liveGroups = new Map()
		findings.push(
			...siteFindings(
				siteRows,
				topLinks,
				externalTenants,
				siteBase,
				liveCompanies,
				liveGroups,
			),
		)
	} else {
		findings.push(
			...tenantFindings(tenantRows, topLinks, externalTenants, capabilities, liveCompanies),
		)
	}
	if (includeUnmapped) {
		for (const external of externalTenants.values()) {
			if (
				external.active &&
				external.private !== true &&
				!tenantRowByExternal.has(external.external_id)
			) {
				findings.push(
					finding('tenant_missing_in_conex', {
						external_id: external.external_id,
						external_name: external.name,
						external_tenant_id: external.external_id,
					}),
				)
			}
		}
	}

	// Device level ----------------------------------------------------------
	const bySite = level === 'site'
	const siteIds = siteRows.map((site) => site.id)
	const groupIds = bySite ? siteIds : tenantIds
	const reportedDevices = inArray(bySite ? devices.site_id : devices.tenant_id, groupIds)
	const [locals, externalDevices, employeeLevel] = await Promise.all([
		groupIds.length > 0 ? localDevices(reportedDevices) : [],
		// UniFi names port neighbors from all its devices (`comparePortPeers`).
		includeUnmapped || provider === 'unifi'
			? readDevices(provider)
			: readDevicesFor(
					provider,
					[...liveGroups.values()].flat(),
					getDb().select({ id: devices.id }).from(devices).where(reportedDevices),
				),
		capabilities.employees
			? employeeFindings(provider, tenantIds, tenantName, liveCompanies, includeUnmapped)
			: [],
	])
	// The tenant or site whose external tenants a device is matched against.
	const groupOf = (device: LocalDeviceRow): number | null =>
		bySite ? device.site_id : device.tenant_id
	const groupBase = (key: number): Partial<IntegrationFinding> =>
		bySite
			? siteBase(siteById.get(key))
			: { tenant_id: key, tenant_name: tenantName.get(key) ?? null }
	const linkByDevice = new Map<number, ExternalLinkRow>()
	const ignoredLocalDevices = new Set<number>()
	const takenExternal = new Set<string>()
	for (const link of deviceLinks) {
		takenExternal.add(link.external_id)
		if (link.state === 'linked' && link.entity_id !== null) {
			linkByDevice.set(link.entity_id, link)
		} else if (link.state === 'ignored' && link.entity_id !== null) {
			ignoredLocalDevices.add(link.entity_id)
		}
	}
	// External devices linked to virtual machines are not missing either.
	for (const link of vmLinks) {
		takenExternal.add(link.external_id)
	}
	const externalById = new Map(externalDevices.map((d) => [d.external_id, d]))

	const ports = await localPortStates(
		provider === 'unifi'
			? locals.flatMap(({ id }) => {
					const link = linkByDevice.get(id)
					return link && externalById.get(link.external_id)?.port_enabled ? [id] : []
				})
			: [],
	)
	const peers =
		provider === 'unifi'
			? await comparePortPeers(
					locals.flatMap((device) => {
						const link = linkByDevice.get(device.id)
						const external = link && externalById.get(link.external_id)
						return external ? [{ device, external }] : []
					}),
					externalDevices,
					new Map(
						[...linkByDevice].map(([deviceId, link]) => [link.external_id, deviceId]),
					),
					// Devices of the tenants without or on another site are known too.
					[
						...[
							...(await loadDeviceAddresses(inArray(devices.tenant_id, tenantIds))),
						].map(([id, { macs }]) => ({ id, macs })),
						...locals,
					],
				)
			: new Map<number, FieldComparison[]>()
	const unlinkedByGroup = new Map<number, LocalDeviceRow[]>()
	for (const device of locals) {
		const tenantId = device.tenant_id
		const key = groupOf(device)
		const site = bySite && device.site_id !== null ? siteById.get(device.site_id) : undefined
		const base = {
			tenant_id: tenantId,
			tenant_name: tenantId !== null ? (tenantName.get(tenantId) ?? null) : null,
			site_id: site?.id ?? null,
			site_name: site?.name ?? null,
			device_id: device.id,
			device_name: device.name,
		}
		const link = linkByDevice.get(device.id)
		if (!link) {
			if (
				key !== null &&
				liveGroups.has(key) &&
				!ignoredLocalDevices.has(device.id) &&
				inDeviceScope(roleScope, device.device_role_id)
			) {
				const list = unlinkedByGroup.get(key) ?? []
				list.push(device)
				unlinkedByGroup.set(key, list)
			}
			continue
		}
		const external = externalById.get(link.external_id)
		const linked = { ...base, link_id: link.id, external_id: link.external_id }
		if (!external) {
			// Only stale when the device's company was fetched; otherwise the
			// snapshot simply does not cover it (tenant/site unlinked or stale).
			if (key !== null && liveGroups.has(key)) {
				findings.push(finding('device_stale', linked))
			}
			continue
		}
		const withExternal = {
			...linked,
			external_name: external.name,
			external_tenant_id: external.external_tenant_id,
		}
		const companies = key !== null ? (liveGroups.get(key) ?? []) : []
		if (!companies.includes(external.external_tenant_id)) {
			findings.push(
				finding('device_assignment_mismatch', {
					...withExternal,
					field: bySite ? 'site' : 'tenant',
					local: companies.length > 0 ? companies.join(', ') : null,
					remote: external.external_tenant_id,
				}),
			)
		}
		if ((device.status === 'active') !== external.active) {
			findings.push(
				finding('device_status_mismatch', {
					...withExternal,
					field: 'status',
					local: device.status,
					remote: external.active ? 'active' : 'inactive',
				}),
			)
		}
		for (const cmp of [
			...compareFields(
				provider,
				device,
				external,
				capabilities.device_pull,
				ports.get(device.id),
			),
			...(peers.get(device.id) ?? []),
		]) {
			const accepted = link.accepted[cmp.field as AcceptableMismatchField]
			const isAccepted =
				accepted !== undefined &&
				accepted.local === cmp.local &&
				accepted.remote === cmp.remote
			if (!cmp.equal && !isAccepted) {
				findings.push(
					finding(deviceMismatchKind(cmp.field), {
						...withExternal,
						field: cmp.field,
						port_number: cmp.port_number,
						port: cmp.port,
						peer: cmp.peer,
						local: cmp.local,
						remote: cmp.remote,
					}),
				)
			}
		}
	}

	for (const [key, companies] of liveGroups) {
		const tenantLocals = unlinkedByGroup.get(key) ?? []
		const candidates = externalDevices.filter(
			(d) => companies.includes(d.external_tenant_id) && !takenExternal.has(d.external_id),
		)
		// Filed under the only linked external tenant; ambiguous with several.
		const company = companies.length === 1 ? (companies[0] ?? null) : null
		const { auto, suggestions } = matchDevices(tenantLocals, candidates)
		const pairs = [...auto, ...suggestions]
		const suggestedLocal = new Set(pairs.map((p) => p.device_id))
		const suggestedExternal = new Set(pairs.map((p) => p.external_id))
		const base = groupBase(key)
		const localById = new Map(tenantLocals.map((d) => [d.id, d]))
		for (const pair of pairs) {
			const device = localById.get(pair.device_id)
			const external = externalById.get(pair.external_id)
			findings.push(
				finding('device_suggestion', {
					...base,
					device_id: pair.device_id,
					device_name: device?.name ?? null,
					external_id: pair.external_id,
					external_name: external?.name ?? null,
					external_tenant_id: external?.external_tenant_id ?? company,
					field: pair.via === 'name' ? 'name' : pair.via,
				}),
			)
		}
		for (const device of tenantLocals) {
			if (
				device.status === 'active' &&
				!suggestedLocal.has(device.id) &&
				(coversDevice?.(device) ?? true)
			) {
				findings.push(
					finding('device_missing_in_external', {
						...base,
						device_id: device.id,
						device_name: device.name,
						external_tenant_id: company,
					}),
				)
			}
		}
		for (const external of candidates) {
			if (external.active && !suggestedExternal.has(external.external_id)) {
				findings.push(
					finding('device_missing_in_conex', {
						...base,
						external_id: external.external_id,
						external_name: external.name,
						external_tenant_id: external.external_tenant_id,
					}),
				)
			}
		}
	}

	findings.push(...employeeLevel)

	if (includeUnmapped && syncedAt !== null && capabilities.tickets) {
		findings.push(...(await priorityFindings(provider)))
	}

	return { provider, synced_at: syncedAt, findings }
}

/** Priorities whose label matches no external ticket tag (ignoring case). */
async function priorityFindings(provider: ProviderId): Promise<IntegrationFinding[]> {
	const tags = new Set((await readTags(provider)).map((tag) => normalizeName(tag.name)))
	const rows = await getDb()
		.select({ name: priorities.name, rank: priorities.rank })
		.from(priorities)
		.orderBy(asc(priorities.rank), asc(priorities.name))
	return rows
		.filter((row) => !tags.has(normalizeName(priorityLabel(row))))
		.map((row) =>
			finding('priority_tag_missing', { field: 'priority', local: priorityLabel(row) }),
		)
}

/**
 * Employee level of the report, for the tenants in `tenantIds`. `readAll`
 * reads the whole snapshot at once instead of only what these tenants need.
 */
async function employeeFindings(
	provider: ProviderId,
	tenantIds: number[],
	tenantName: Map<number, string>,
	liveCompanies: Map<number, string[]>,
	readAll: boolean,
): Promise<IntegrationFinding[]> {
	const findings: IntegrationFinding[] = []
	const isMember = inArray(employee_tenants.tenant_id, tenantIds)
	const [locals, links, externals, hasSnapshot] = await Promise.all([
		tenantIds.length > 0 ? localEmployees(memberCondition([isMember])) : [],
		listLinks(provider, 'employee'),
		readAll
			? readEmployees(provider)
			: readEmployeesFor(
					provider,
					[...liveCompanies.values()].flat(),
					getDb()
						.select({ id: employee_tenants.employee_id })
						.from(employee_tenants)
						.where(isMember),
				),
		hasEmployees(provider),
	])
	// No snapshot yet (never synced, or dropped by a migration): every
	// linked employee would look stale until the next sync.
	if (!hasSnapshot) {
		return findings
	}
	const reported = new Set(tenantIds)
	const linkByEmployee = new Map<number, ExternalLinkRow>()
	const ignoredLocal = new Set<number>()
	const takenExternal = new Set<string>()
	for (const link of links) {
		takenExternal.add(link.external_id)
		if (link.state === 'linked' && link.entity_id !== null) {
			linkByEmployee.set(link.entity_id, link)
		} else if (link.state === 'ignored' && link.entity_id !== null) {
			ignoredLocal.add(link.entity_id)
		}
	}
	const externalById = new Map(externals.map((e) => [e.external_id, e]))

	const unlinkedByTenant = new Map<number, LocalEmployeeRow[]>()
	for (const employee of locals) {
		const memberships = employee.tenant_ids.filter((t) => reported.has(t))
		const link = linkByEmployee.get(employee.id)
		if (!link) {
			// Matched against the company of every reported tenant it belongs to.
			if (!ignoredLocal.has(employee.id)) {
				for (const tenantId of memberships) {
					if (liveCompanies.has(tenantId)) {
						const list = unlinkedByTenant.get(tenantId) ?? []
						list.push(employee)
						unlinkedByTenant.set(tenantId, list)
					}
				}
			}
			continue
		}
		// Linked: reported once, under the first reported tenant whose company
		// the external employee belongs to (else the first reported tenant).
		const externalCompanies = externalById.get(link.external_id)?.external_tenant_ids ?? []
		const tenantId =
			memberships.find((t) =>
				(liveCompanies.get(t) ?? []).some((c) => externalCompanies.includes(c)),
			) ?? memberships[0]
		if (tenantId === undefined) {
			continue
		}
		const companies = liveCompanies.get(tenantId) ?? []
		const base = {
			tenant_id: tenantId,
			tenant_name: tenantName.get(tenantId) ?? null,
			employee_id: employee.id,
			employee_name: employee.name,
		}
		const linked = { ...base, link_id: link.id, external_id: link.external_id }
		const external = externalById.get(link.external_id)
		if (!external) {
			// Employees are fetched in full, so a missing one is gone.
			findings.push(finding('employee_stale', linked))
			continue
		}
		const withExternal = {
			...linked,
			external_name: external.name,
			external_tenant_id: external.external_tenant_id,
		}
		if (!companies.some((c) => external.external_tenant_ids.includes(c))) {
			findings.push(
				finding('employee_assignment_mismatch', {
					...withExternal,
					field: 'tenant',
					local: companies.length > 0 ? companies.join(', ') : null,
					remote: external.external_tenant_id,
				}),
			)
		}
		if (employee.active && !external.active) {
			findings.push(
				finding('employee_inactive_in_external', {
					...withExternal,
					field: 'status',
					local: 'active',
					remote: 'inactive',
				}),
			)
		} else if (employee.active !== external.active) {
			findings.push(
				finding('employee_status_mismatch', {
					...withExternal,
					field: 'status',
					local: employee.active ? 'active' : 'inactive',
					remote: external.active ? 'active' : 'inactive',
				}),
			)
		}
		for (const cmp of compareEmployeeFields(employee, external)) {
			if (!cmp.equal) {
				findings.push(
					finding('employee_mismatch', {
						...withExternal,
						field: cmp.field,
						local: cmp.local,
						remote: cmp.remote,
					}),
				)
			}
		}
	}

	// An employee of several tenants is matched in each; it is missing only
	// when no tenant found a match, and then reported once.
	const suggestedPairs = new Set<string>()
	const suggestedEmployees = new Set<number>()
	const unmatched = new Map<number, { tenantId: number; company: string | null }>()
	for (const [tenantId, companies] of liveCompanies) {
		const tenantLocals = unlinkedByTenant.get(tenantId) ?? []
		const candidates = externals.filter(
			(e) =>
				e.external_tenant_ids.some((c) => companies.includes(c)) &&
				!takenExternal.has(e.external_id),
		)
		// Filed under the only linked external tenant; ambiguous with several.
		const company = companies.length === 1 ? (companies[0] ?? null) : null
		// The linked external tenant an external employee belongs to.
		const companyOf = (e: ExternalEmployee | undefined): string | null =>
			e?.external_tenant_ids.find((c) => companies.includes(c)) ?? company
		const { auto, suggestions } = matchEmployees(tenantLocals, candidates)
		const pairs = [...auto, ...suggestions]
		const suggestedExternal = new Set(pairs.map((p) => p.external_id))
		const base = { tenant_id: tenantId, tenant_name: tenantName.get(tenantId) ?? null }
		const localById = new Map(tenantLocals.map((e) => [e.id, e]))
		for (const pair of pairs) {
			suggestedEmployees.add(pair.employee_id)
			const key = `${pair.employee_id}:${pair.external_id}`
			if (suggestedPairs.has(key)) {
				continue
			}
			suggestedPairs.add(key)
			const external = externalById.get(pair.external_id)
			findings.push(
				finding('employee_suggestion', {
					...base,
					employee_id: pair.employee_id,
					employee_name: localById.get(pair.employee_id)?.name ?? null,
					external_id: pair.external_id,
					external_name: external?.name ?? null,
					external_tenant_id: companyOf(external),
					field: pair.via,
					remote: external ? (external.active ? 'active' : 'inactive') : null,
				}),
			)
		}
		for (const employee of tenantLocals) {
			if (employee.active && !unmatched.has(employee.id)) {
				unmatched.set(employee.id, { tenantId, company })
			}
		}
		for (const external of candidates) {
			if (external.active && !suggestedExternal.has(external.external_id)) {
				findings.push(
					finding('employee_missing_in_conex', {
						...base,
						external_id: external.external_id,
						external_name: external.name,
						external_tenant_id: companyOf(external),
					}),
				)
			}
		}
	}
	const employeeById = new Map(locals.map((e) => [e.id, e]))
	for (const [employeeId, { tenantId, company }] of unmatched) {
		if (!suggestedEmployees.has(employeeId)) {
			findings.push(
				finding('employee_missing_in_external', {
					tenant_id: tenantId,
					tenant_name: tenantName.get(tenantId) ?? null,
					employee_id: employeeId,
					employee_name: employeeById.get(employeeId)?.name ?? null,
					external_tenant_id: company,
				}),
			)
		}
	}
	return findings
}

/** Tenant detail card: links (one per site for site links), linked external tenants and finding counts. */
export async function tenantStatus(
	provider: ProviderId,
	tenantId: number,
): Promise<TenantIntegrationStatus> {
	const [scopes, integration, report] = await Promise.all([
		scopeLinks(provider, [tenantId]),
		getIntegrationRow(provider),
		buildReport(provider, { tenant: tenantId }, false),
	])
	const siteIds = scopes.map((s) => s.site_id).filter((id): id is number => id !== null)
	const siteName = new Map(
		siteIds.length > 0
			? (
					await getDb()
						.select({ id: sites.id, name: sites.name })
						.from(sites)
						.where(inArray(sites.id, siteIds))
				).map((row) => [row.id, row.name])
			: [],
	)
	const links = await Promise.all(
		scopes.map(async (scope) => {
			const external = await readTenant(provider, scope.link.external_id)
			return {
				link: linkJson(scope.link),
				external,
				url: Result.isOk(integration)
					? externalTenantUrl(
							provider,
							integration.value,
							scope.link.external_id,
							external,
						)
					: null,
				site:
					scope.site_id !== null
						? { id: scope.site_id, name: siteName.get(scope.site_id) ?? '' }
						: null,
			}
		}),
	)
	const finding_counts: Partial<Record<FindingKind, number>> = {}
	for (const f of report.findings) {
		finding_counts[f.kind] = (finding_counts[f.kind] ?? 0) + 1
	}
	return { links, finding_counts }
}

/** External tenants of `links` that still exist in the snapshot. */
async function liveExternalTenants(
	provider: ProviderId,
	links: ExternalLinkRow[],
): Promise<ExternalTenantJson[]> {
	const found = await Promise.all(links.map((link) => readTenant(provider, link.external_id)))
	return found.filter((external) => external !== null)
}

/**
 * Linked external tenants of a conex tenant (of its sites for site links)
 * that still exist in the snapshot.
 */
export async function linkedExternalTenants(
	provider: ProviderId,
	tenantId: number | null,
): Promise<ExternalTenantJson[]> {
	return tenantId === null
		? []
		: liveExternalTenants(provider, await tenantLinks(provider, tenantId))
}

/** Device detail card: link, field comparison and link candidates. */
export async function deviceStatus(
	provider: ProviderId,
	deviceId: number,
): Promise<DeviceIntegrationStatus> {
	const [[local], link, external_tenants, integration] = await Promise.all([
		localDevices(eq(devices.id, deviceId)),
		linkOf(provider, 'device', deviceId),
		deviceScopeLinks(provider, deviceId).then((links) => liveExternalTenants(provider, links)),
		getIntegrationRow(provider),
	])
	const external = link ? await readDevice(provider, link.external_id) : null
	let candidates: ExternalDeviceJson[] = []
	if (external_tenants.length > 0) {
		const [deviceLinks, vmLinks, found] = await Promise.all([
			listLinks(provider, 'device'),
			listLinks(provider, 'virtual_machine'),
			readDevices(
				provider,
				external_tenants.map((t) => t.external_id),
			),
		])
		const taken = new Set([...deviceLinks, ...vmLinks].map((l) => l.external_id))
		candidates = found
			.filter((d) => !taken.has(d.external_id))
			.sort((a, b) => a.name.localeCompare(b.name))
	}
	return {
		link: link ? linkJson(link) : null,
		external,
		url:
			link && Result.isOk(integration)
				? externalRecordUrl(provider, integration.value, 'device', link.external_id)
				: null,
		remote_url:
			link && Result.isOk(integration)
				? externalRemoteUrl(provider, integration.value, link.external_id)
				: null,
		fields:
			local && external
				? compareFields(
						provider,
						local,
						external,
						providerDefinition(provider).capabilities.device_pull,
						provider === 'unifi' && external.port_enabled
							? (await localPortStates([deviceId])).get(deviceId)
							: undefined,
					)
				: [],
		external_tenants,
		candidates,
	}
}

/** Link of a virtual machine and its pages in the provider's web UI. */
export async function vmStatus(provider: ProviderId, vmId: number): Promise<VmIntegrationStatus> {
	const link = await linkOf(provider, 'virtual_machine', vmId)
	return {
		link: link ? linkJson(link) : null,
		url: link ? await recordUrl(provider, 'device', link.external_id) : null,
		remote_url: link ? await remoteUrl(provider, link.external_id) : null,
	}
}

/** Web UI page of a linked device or employee; null without a configured base URL. */
async function recordUrl(
	provider: ProviderId,
	entity: 'device' | 'employee',
	externalId: string,
): Promise<string | null> {
	const row = await getIntegrationRow(provider)
	return Result.isOk(row) ? externalRecordUrl(provider, row.value, entity, externalId) : null
}

/** Remote desktop page of a linked device; null without base URL or support. */
async function remoteUrl(provider: ProviderId, externalId: string): Promise<string | null> {
	const row = await getIntegrationRow(provider)
	return Result.isOk(row) ? externalRemoteUrl(provider, row.value, externalId) : null
}

/** Employee detail card: link, field comparison and link candidates. */
export async function employeeStatus(
	provider: ProviderId,
	employeeId: number,
	tenantId: number,
): Promise<EmployeeIntegrationStatus> {
	const [[local], link, external_tenants] = await Promise.all([
		localEmployees(eq(employees.id, employeeId)),
		linkOf(provider, 'employee', employeeId),
		linkedExternalTenants(provider, tenantId),
	])
	const external = link ? await readEmployee(provider, link.external_id) : null
	let candidates: ExternalEmployeeJson[] = []
	if (external_tenants.length > 0) {
		const [links, found] = await Promise.all([
			listLinks(provider, 'employee'),
			readEmployees(provider),
		])
		const taken = new Set(links.map((l) => l.external_id))
		const companies = new Set(external_tenants.map((t) => t.external_id))
		candidates = found
			.filter(
				(e) =>
					e.external_tenant_ids.some((c) => companies.has(c)) &&
					!taken.has(e.external_id),
			)
			.sort((a, b) => a.name.localeCompare(b.name))
	}
	return {
		link: link ? linkJson(link) : null,
		external,
		url: link ? await recordUrl(provider, 'employee', link.external_id) : null,
		fields: local && external ? compareEmployeeFields(local, external) : [],
		external_tenants,
		candidates,
	}
}
