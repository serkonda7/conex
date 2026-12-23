/**
 * Tickets in the external system. Creation: the tenant must be linked to an
 * external company; an optional device or employee must belong to that tenant,
 * be active and be linked too, else the ticket would silently lack it
 * (`listTicketTargets` lists the ones that qualify). An optional priority
 * is passed by its label (TANSS: the tag of the same name). Listing: the open
 * tickets of a linked tenant, cached per company for `TICKET_CACHE_SECONDS`.
 * Detail and file download: one ticket of the tenant's company, uncached; a
 * ticket of another company is reported as not found. Comments and files can
 * be added to such a ticket.
 */
import { Result } from 'better-result'
import { and, asc, type Column, eq, inArray, type SQL } from 'drizzle-orm'
import { priorityLabel } from 'shared/src/priority'
import type {
	ExternalTicketJson,
	OpenTicketJson,
	IntegrationProvider as ProviderId,
	TicketCommentCreate,
	TicketCommentCreated,
	TicketCreate,
	TicketCreated,
	TicketDetailJson,
	TicketFileJson,
	TicketFileKind,
	TicketListJson,
	TicketTargetsJson,
} from 'shared/src/schemas'
import { getDb } from '../db/connection'
import { NotFoundError, ValidationError } from '../db/errors'
import { findOne } from '../db/list'
import {
	device_types,
	devices,
	employee_tenants,
	employees,
	external_links,
	locations,
	priorities,
	tenants,
} from '../schema'
import { nowSeconds } from '../util/time'
import { linkOf } from './links'
import { normalizeName } from './match'
import {
	enabledProviderFor,
	enabledProviderMethod,
	externalTenantUrl,
	externalTicketUrl,
	getIntegrationRow,
	providerMethod,
	webBaseUrl,
} from './store'
import type {
	ExternalOpenTicket,
	ExternalTicket,
	ExternalTicketDetail,
	ExternalTicketRecord,
} from './types'

/** Ticket lists are fetched from the external system at most this often. */
const TICKET_CACHE_SECONDS = 30 * 60

/** `provider:externalCompanyId` → last fetched open tickets. */
const ticketCache = new Map<string, { fetched_at: number; tickets: ExternalOpenTicket[] }>()

function ticketCacheKey(provider: ProviderId, externalCompanyId: string): string {
	return `${provider}:${externalCompanyId}`
}

export async function createTicket(
	provider: ProviderId,
	input: TicketCreate,
): Promise<Result<TicketCreated, Error>> {
	const tenant = await findOne(tenants, eq(tenants.id, input.tenant_id))
	if (!tenant) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	let externalDeviceId: string | undefined
	if (input.device_id !== undefined) {
		const device = await findOne(devices, eq(devices.id, input.device_id))
		if (!device) {
			return Result.err(new NotFoundError('Device not found'))
		}
		if (device.tenant_id !== tenant.id) {
			return Result.err(new ValidationError('Device does not belong to the tenant'))
		}
		if (device.status !== 'active') {
			return Result.err(new ValidationError('Device is not active'))
		}
		const link = await linkOf(provider, 'device', device.id)
		if (!link) {
			return Result.err(new ValidationError('Device is not linked to the external system'))
		}
		externalDeviceId = link.external_id
	}
	let externalEmployeeId: string | undefined
	if (input.employee_id !== undefined) {
		const employee = await findOne(employees, eq(employees.id, input.employee_id))
		if (!employee) {
			return Result.err(new NotFoundError('Employee not found'))
		}
		const membership = await findOne(
			employee_tenants,
			and(
				eq(employee_tenants.employee_id, employee.id),
				eq(employee_tenants.tenant_id, tenant.id),
			),
		)
		if (!membership) {
			return Result.err(new ValidationError('Employee does not belong to the tenant'))
		}
		if (!employee.active) {
			return Result.err(new ValidationError('Employee is not active'))
		}
		const link = await linkOf(provider, 'employee', employee.id)
		if (!link) {
			return Result.err(new ValidationError('Employee is not linked to the external system'))
		}
		externalEmployeeId = link.external_id
	}
	let priority: string | undefined
	if (input.priority_id !== undefined) {
		const row = await findOne(priorities, eq(priorities.id, input.priority_id))
		if (!row) {
			return Result.err(new NotFoundError('Priority not found'))
		}
		priority = priorityLabel(row)
	}
	// Ticket providers link one company per tenant (`link_level: 'tenant'`).
	const company = await linkOf(provider, 'tenant', tenant.id)
	if (!company) {
		return Result.err(new ValidationError('Tenant is not linked to an external company'))
	}
	const createTicketMethod = await enabledProviderMethod(provider, 'createTicket', 'tickets')
	if (Result.isError(createTicketMethod)) {
		return createTicketMethod
	}
	const created = await createTicketMethod.value({
		externalTenantId: company.external_id,
		...(externalDeviceId !== undefined ? { externalDeviceId } : {}),
		...(externalEmployeeId !== undefined ? { externalEmployeeId } : {}),
		...(priority !== undefined ? { priority } : {}),
		title: input.title,
		content: input.content,
		...(input.files.length > 0 ? { files: input.files } : {}),
	})
	if (Result.isError(created)) {
		return created
	}
	// The new ticket must show in the tenant's open-tickets list right away.
	ticketCache.delete(ticketCacheKey(provider, company.external_id))
	return created
}

/** Active devices and employees of a tenant that are linked to the external system. */
export async function listTicketTargets(
	provider: ProviderId,
	tenantId: number,
): Promise<Result<TicketTargetsJson, Error>> {
	const tenant = await findOne(tenants, eq(tenants.id, tenantId))
	if (!tenant) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const db = getDb()
	const linkedAs = (entityType: 'device' | 'employee', id: Column): SQL | undefined =>
		and(
			eq(external_links.provider, provider),
			eq(external_links.entity_type, entityType),
			eq(external_links.entity_id, id),
			eq(external_links.state, 'linked'),
		)
	// A conex entity has at most one link per provider, so the joins add no duplicates.
	const deviceRows = await db
		.select({
			id: devices.id,
			name: devices.name,
			device_id: devices.device_id,
			type: device_types.model,
			location: locations.name,
		})
		.from(devices)
		.innerJoin(device_types, eq(device_types.id, devices.device_type_id))
		.leftJoin(locations, eq(locations.id, devices.location_id))
		.innerJoin(external_links, linkedAs('device', devices.id))
		.where(and(eq(devices.tenant_id, tenant.id), eq(devices.status, 'active')))
		.orderBy(asc(devices.name), asc(devices.id))
	const employeeRows = await db
		.select({ id: employees.id, name: employees.name, title: employees.title })
		.from(employees)
		.innerJoin(employee_tenants, eq(employee_tenants.employee_id, employees.id))
		.innerJoin(external_links, linkedAs('employee', employees.id))
		.where(and(eq(employee_tenants.tenant_id, tenant.id), eq(employees.active, true)))
		.orderBy(asc(employees.name), asc(employees.id))
	return Result.ok({ devices: deviceRows, employees: employeeRows })
}

/** Adds the local priority whose label matches a ticket tag (most urgent wins). */
async function withPriorities<T extends ExternalTicket>(
	tickets: T[],
): Promise<(T & Pick<ExternalTicketJson, 'priority'>)[]> {
	const rows = await getDb()
		.select({
			id: priorities.id,
			name: priorities.name,
			rank: priorities.rank,
			color: priorities.color,
		})
		.from(priorities)
		.orderBy(asc(priorities.rank), asc(priorities.name))
	const byLabel = new Map(rows.map((row) => [normalizeName(priorityLabel(row)), row]))
	return tickets.map((ticket) => ({
		...ticket,
		priority:
			ticket.tags
				.map((tag) => byLabel.get(normalizeName(tag)))
				.find((row) => row !== undefined) ?? null,
	}))
}

/** Conex ids of linked external devices or employees, by external id. */
async function linkedIds(
	provider: ProviderId,
	entityType: 'device' | 'employee',
	externalIds: (string | null)[],
): Promise<Map<string, number>> {
	const ids = [...new Set(externalIds.filter((id) => id !== null))]
	if (ids.length === 0) {
		return new Map()
	}
	const rows = await getDb()
		.select({ external_id: external_links.external_id, entity_id: external_links.entity_id })
		.from(external_links)
		.where(
			and(
				eq(external_links.provider, provider),
				eq(external_links.entity_type, entityType),
				eq(external_links.state, 'linked'),
				inArray(external_links.external_id, ids),
			),
		)
	return new Map(
		rows.flatMap((row) => (row.entity_id === null ? [] : [[row.external_id, row.entity_id]])),
	)
}

/** Resolves priority, device and employee; not cached, as links may change. */
async function openTickets(
	provider: ProviderId,
	tickets: ExternalOpenTicket[],
): Promise<OpenTicketJson[]> {
	const deviceIds = await linkedIds(
		provider,
		'device',
		tickets.map((ticket) => ticket.external_device_id),
	)
	const employeeIds = await linkedIds(
		provider,
		'employee',
		tickets.map((ticket) => ticket.external_employee_id),
	)
	return withPriorities(
		tickets.map(({ external_device_id, external_employee_id, ...ticket }) => ({
			...ticket,
			device_id: deviceIds.get(external_device_id ?? '') ?? null,
			employee_id: employeeIds.get(external_employee_id ?? '') ?? null,
		})),
	)
}

/** Open tickets of a tenant, newest change first. */
export async function listTickets(
	provider: ProviderId,
	tenantId: number,
): Promise<Result<TicketListJson, Error>> {
	const tenant = await findOne(tenants, eq(tenants.id, tenantId))
	if (!tenant) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const company = await linkOf(provider, 'tenant', tenant.id)
	if (!company) {
		return Result.ok({
			linked: false,
			base_url: null,
			company_url: null,
			fetched_at: null,
			tickets: [],
		})
	}
	const row = await getIntegrationRow(provider)
	if (Result.isError(row)) {
		return row
	}
	const base_url = webBaseUrl(row.value)
	const company_url = externalTenantUrl(provider, row.value, company.external_id)
	const key = ticketCacheKey(provider, company.external_id)
	const cached = ticketCache.get(key)
	if (cached && nowSeconds() - cached.fetched_at < TICKET_CACHE_SECONDS) {
		return Result.ok({
			linked: true,
			base_url,
			company_url,
			fetched_at: cached.fetched_at,
			tickets: await openTickets(provider, cached.tickets),
		})
	}
	const built = enabledProviderFor(row.value)
	if (Result.isError(built)) {
		return built
	}
	const listTicketsMethod = providerMethod(built.value, 'listTickets', 'tickets')
	if (Result.isError(listTicketsMethod)) {
		return listTicketsMethod
	}
	const listed = await listTicketsMethod.value(company.external_id)
	if (Result.isError(listed)) {
		return listed
	}
	const entry = {
		fetched_at: nowSeconds(),
		tickets: listed.value.toSorted(
			(a, b) => (b.modified_at ?? b.created_at ?? 0) - (a.modified_at ?? a.created_at ?? 0),
		),
	}
	ticketCache.set(key, entry)
	return Result.ok({
		linked: true,
		base_url,
		company_url,
		fetched_at: entry.fetched_at,
		tickets: await openTickets(provider, entry.tickets),
	})
}

/**
 * All tickets of a tenant, done ones included, uncached; `linked: false`
 * when the tenant has no external company.
 */
export async function listTicketHistory(
	provider: ProviderId,
	tenantId: number,
): Promise<
	Result<{ linked: boolean; tickets: (ExternalTicketRecord & ExternalTicketJson)[] }, Error>
> {
	const company = await linkOf(provider, 'tenant', tenantId)
	if (!company) {
		return Result.ok({ linked: false, tickets: [] })
	}
	const method = await enabledProviderMethod(provider, 'listTicketHistory', 'tickets')
	if (Result.isError(method)) {
		return method
	}
	const listed = await method.value(company.external_id)
	if (Result.isError(listed)) {
		return listed
	}
	return Result.ok({ linked: true, tickets: await withPriorities(listed.value) })
}

/** Ticket `ticketId` with its company checked against the tenant's link. */
async function tenantTicket(
	provider: ProviderId,
	tenantId: number,
	ticketId: number,
): Promise<Result<ExternalTicketDetail, Error>> {
	const tenant = await findOne(tenants, eq(tenants.id, tenantId))
	if (!tenant) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const company = await linkOf(provider, 'tenant', tenant.id)
	if (!company) {
		return Result.err(new ValidationError('Tenant is not linked to an external company'))
	}
	const getTicketMethod = await enabledProviderMethod(provider, 'getTicket', 'tickets')
	if (Result.isError(getTicketMethod)) {
		return getTicketMethod
	}
	const ticket = await getTicketMethod.value(ticketId)
	if (Result.isError(ticket)) {
		return ticket
	}
	if (ticket.value.external_tenant_id !== company.external_id) {
		return Result.err(new NotFoundError('Ticket not found'))
	}
	return ticket
}

/**
 * One ticket of a tenant, open or closed, with its customer-visible files and
 * its comments; internal ones only with `internalComments`.
 */
export async function getTicket(
	provider: ProviderId,
	tenantId: number,
	ticketId: number,
	internalComments: boolean,
): Promise<Result<TicketDetailJson, Error>> {
	const ticket = await tenantTicket(provider, tenantId, ticketId)
	if (Result.isError(ticket)) {
		return ticket
	}
	const row = await getIntegrationRow(provider)
	if (Result.isError(row)) {
		return row
	}
	const { external_tenant_id: _company, ...detail } = ticket.value
	const { content, remitter, assignment, files, comments, ...listed } = detail
	const [open] = await openTickets(provider, [listed])
	if (!open) {
		return Result.err(new NotFoundError('Ticket not found'))
	}
	return Result.ok({
		...open,
		url: externalTicketUrl(provider, row.value, ticketId),
		content,
		remitter,
		assignment,
		files,
		comments: internalComments ? comments : comments.filter((comment) => !comment.internal),
	})
}

/** Adds a comment, files or both to a tenant's ticket; `title` is the ticket's. */
export async function commentTicket(
	provider: ProviderId,
	tenantId: number,
	ticketId: number,
	author: string,
	input: TicketCommentCreate,
): Promise<Result<TicketCommentCreated & { title: string }, Error>> {
	const ticket = await tenantTicket(provider, tenantId, ticketId)
	if (Result.isError(ticket)) {
		return ticket
	}
	const method = await enabledProviderMethod(provider, 'commentTicket', 'tickets')
	if (Result.isError(method)) {
		return method
	}
	const res = await method.value(ticketId, { author, ...input })
	// The open-tickets list shows and sorts by the last change.
	ticketCache.delete(ticketCacheKey(provider, ticket.value.external_tenant_id))
	return res.map((created) => ({ ...created, title: ticket.value.title }))
}

/** File of a tenant's ticket; only files `getTicket` lists can be fetched. */
export async function downloadTicketFile(
	provider: ProviderId,
	tenantId: number,
	ticketId: number,
	kind: TicketFileKind,
	fileId: number,
): Promise<Result<{ file: TicketFileJson; content: Blob }, Error>> {
	const ticket = await tenantTicket(provider, tenantId, ticketId)
	if (Result.isError(ticket)) {
		return ticket
	}
	const file = ticket.value.files.find((row) => row.kind === kind && row.id === fileId)
	if (!file) {
		return Result.err(new NotFoundError('File not found'))
	}
	const downloadMethod = await enabledProviderMethod(provider, 'downloadTicketFile', 'tickets')
	if (Result.isError(downloadMethod)) {
		return downloadMethod
	}
	const content = await downloadMethod.value(ticketId, file)
	return content.map((blob) => ({ file, content: blob }))
}
