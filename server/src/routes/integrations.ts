import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import {
	type AuditDeviceDetail,
	type AuditTicketDetail,
	ExternalAcceptMismatchSchema,
	ExternalDeviceCreateSchema,
	ExternalDeviceDeactivateSchema,
	ExternalDeviceImportSchema,
	ExternalDeviceUpdateSchema,
	ExternalEmployeeAssignSchema,
	ExternalEmployeeCreateSchema,
	ExternalEmployeeDeactivateSchema,
	ExternalEmployeeImportSchema,
	ExternalEmployeeUpdateSchema,
	ExternalIgnoreLocalSchema,
	ExternalIgnoreSchema,
	ExternalLinkCreateSchema,
	ExternalPortUpdateSchema,
	type ExternalTenantListItem,
	ExternalTenantQuerySchema,
	IntegrationCreateSchema,
	IntegrationDeviceRolesSchema,
	IntegrationEntityParamsSchema,
	type IntegrationModeJson,
	IntegrationParamsSchema,
	IntegrationReportQuerySchema,
	IntegrationSyncQuerySchema,
	IntegrationTestSchema,
	IntegrationUpdateSchema,
	LinkBoardQuerySchema,
	type LinkEntityType,
	M365ConnectSchema,
	M365ConsentLinkQuerySchema,
	M365TenantParamsSchema,
	NeighborImportSchema,
	type IntegrationProvider as ProviderId,
	supportsVmMatching,
	TerraUploadSchema,
	TICKET_FILE_MAX_BYTES,
	TICKET_FILES_MAX,
	type TicketCommentCreated,
	TicketCommentCreateSchema,
	TicketCreateSchema,
	TicketFileParamsSchema,
	TicketListQuerySchema,
	TicketParamsSchema,
} from 'shared/src/schemas'
import {
	can,
	checkListTenantParam,
	checkTenant,
	checkTenants,
	defaultTenant,
	forbidden,
	isScoped,
	listTenantScope,
	requestScope,
	requestUser,
	requireGlobalPermission,
	requireGlobalScope,
	requirePermission,
} from '../authz'
import { getConfig } from '../config'
import { getDb } from '../db/connection'
import { exists } from '../db/list'
import { deviceTenant, employeeTenants, vmTenant } from '../db/owners'
import { deviceBoard, employeeBoard, tenantBoard } from '../integrations/board'
import { createExternalDevice } from '../integrations/create_device'
import { createExternalEmployee } from '../integrations/create_employee'
import { setDeviceRoleIds } from '../integrations/device_scope'
import { importExternalDevice } from '../integrations/import_device'
import { importExternalEmployees } from '../integrations/import_employees'
import { importNeighbor } from '../integrations/import_neighbor'
import {
	acceptMismatch,
	deleteLink,
	deviceScopeLinks,
	getLink,
	ignoreExternal,
	ignoreLocal,
	linkJson,
	linkOf,
	listLinks,
	setLink,
	tenantLevel,
	tenantLinks,
} from '../integrations/links'
import { connectTenant, consentLink } from '../integrations/m365/consent'
import { deleteM365Tenant, listM365Tenants } from '../integrations/m365/tenants'
import {
	buildReport,
	deviceStatus,
	employeeStatus,
	tenantStatus,
	vmStatus,
} from '../integrations/report'
import { readDevice, readEmployee, readTenant, readTenants } from '../integrations/snapshot'
import {
	createIntegration,
	deleteIntegration,
	getIntegration,
	getIntegrationRow,
	listIntegrations,
	testIntegration,
	updateIntegration,
} from '../integrations/store'
import { getSyncRun, startSync } from '../integrations/sync'
import { lastTerraImport, previewTerra } from '../integrations/terra'
import {
	commentTicket,
	createTicket,
	downloadTicketFile,
	getTicket,
	listTickets,
	listTicketTargets,
} from '../integrations/tickets'
import type { ExternalDevice, ExternalEmployee } from '../integrations/types'
import {
	deactivateExternalDevice,
	updateExternalDevice,
	updateExternalPort,
} from '../integrations/update_device'
import {
	assignExternalEmployee,
	deactivateExternalEmployee,
	updateExternalEmployee,
} from '../integrations/update_employee'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { devices, employees, sites, tenants } from '../schema'
import { auditRequest } from '../util/audit'
import { peer_ip } from '../util/client_ip'
import { contentDisposition, jsonError } from '../util/http'
import { sendCreated, sendResult } from '../util/result_response'

/**
 * Tenant a ticket read acts on (`?tenant=`, else the scoped requester's only
 * one): 403 outside the scope, 400 when none can be chosen.
 */
function ticketTenant(c: Context, param: number | undefined): number | Response {
	const denied = checkListTenantParam(c, param)
	if (denied) {
		return denied
	}
	return defaultTenant(c, param) ?? jsonError(c, 'tenant is required', 400)
}

/** Rejects oversized ticket uploads while reading; per-file limits are checked by the schema. */
const ticketUploadLimit = bodyLimit({
	maxSize: TICKET_FILES_MAX * TICKET_FILE_MAX_BYTES + 64 * 1024,
	onError: (c: Context): Response => jsonError(c, 'Files are too large', 413),
})

/** 404 response when the provider has no integration row, else null. */
async function requireConfigured(c: Context, provider: ProviderId): Promise<Response | null> {
	const row = await getIntegrationRow(provider)
	return Result.isError(row) ? sendResult(c, row) : null
}

/**
 * Route gate for `requireConfigured`: registered after the validators, so a
 * 400 for a bad param or query still wins over the 404.
 */
const requireConfiguredMiddleware: MiddlewareHandler = createMiddleware(async (c, next) => {
	const missing = await requireConfigured(c, c.req.param('provider') as ProviderId)
	if (missing) {
		return missing
	}
	await next()
})

const EXTERNAL_TENANTS_GLOBAL = 'Forbidden: tenant-scoped users cannot list external tenants'

/** Read gate for a tenant by id: 404 when missing, 403 when out of scope, else null. */
async function checkTenantRow(c: Context, tenantId: number): Promise<Response | null> {
	if (!(await exists(tenants, eq(tenants.id, tenantId)))) {
		return jsonError(c, 'Tenant not found', 404)
	}
	return checkTenant(c, tenantId)
}

/**
 * Audit log entry for a device written to an external system, named as in
 * conex or, without a conex counterpart, by `external_name`. `ip` is
 * read before the provider call, since Bun forgets the peer of a client that
 * disconnected while waiting.
 */
async function auditDeviceWrite(
	c: Context,
	ip: string,
	event: 'integration.device_create' | 'integration.device_update',
	detail: Omit<AuditDeviceDetail, 'device_name'>,
	external_name = '',
): Promise<void> {
	const [device] =
		detail.device_id === null
			? []
			: await getDb()
					.select({ name: devices.name })
					.from(devices)
					.where(eq(devices.id, detail.device_id))
	const actor = requestUser(c)
	await auditRequest(
		c,
		{
			event,
			username: actor.username,
			user_id: actor.id,
			detail: { ...detail, device_name: device?.name ?? external_name },
		},
		ip,
	)
}

/**
 * Audit log entry for a ticket opened or commented on in an external system; `ip` is read
 * before the provider call (see `auditDeviceWrite`).
 */
async function auditTicket(
	c: Context,
	ip: string,
	event: 'integration.ticket_create' | 'integration.ticket_comment',
	detail: Omit<AuditTicketDetail, 'tenant_name' | 'device_name'>,
): Promise<void> {
	const db = getDb()
	const [tenant] = await db
		.select({ name: tenants.name })
		.from(tenants)
		.where(eq(tenants.id, detail.tenant_id))
	const [device] =
		detail.device_id === undefined
			? []
			: await db
					.select({ name: devices.name })
					.from(devices)
					.where(eq(devices.id, detail.device_id))
	const actor = requestUser(c)
	await auditRequest(
		c,
		{
			event,
			username: actor.username,
			user_id: actor.id,
			detail: {
				...detail,
				tenant_name: tenant?.name ?? '',
				...(device ? { device_name: device.name } : {}),
			},
		},
		ip,
	)
}

/** Name a ticket comment is signed with: the requester's employee, else the username. */
async function commentAuthor(c: Context): Promise<string> {
	const user = requestUser(c)
	const [employee] =
		user.employee_id === null
			? []
			: await getDb()
					.select({ name: employees.name })
					.from(employees)
					.where(eq(employees.id, user.employee_id))
	return employee?.name || user.username
}

/** Tenant of a device in the requester's scope, or the 404/403 response. */
async function loadDeviceTenant(
	c: Context,
	deviceId: number,
	kind: 'device' | 'virtual_machine' = 'device',
): Promise<number | null | Response> {
	const tenant = await (kind === 'virtual_machine' ? vmTenant : deviceTenant)(deviceId)
	if (tenant === undefined) {
		return jsonError(c, 'Device not found', 404)
	}
	return checkTenant(c, tenant) ?? tenant
}

/**
 * Tenant an employee is handled under: its first one in the requester's
 * scope (the primary one for global requesters); or the 404/403 response.
 */
async function loadEmployeeTenant(c: Context, employeeId: number): Promise<number | Response> {
	const memberships = await employeeTenants(employeeId)
	if (memberships === undefined) {
		return jsonError(c, 'Employee not found', 404)
	}
	const scope = requestScope(c)
	return (
		checkTenants(c, memberships) ??
		memberships.find((id) => scope === undefined || scope.includes(id)) ??
		jsonError(c, 'Employee not found', 404)
	)
}

/**
 * Write gate for an external device or employee (an ignored one has no
 * conex object to scope by): scoped editors may only touch objects of the
 * companies linked to their tenants. Employees may belong to several
 * companies; any of them counts.
 */
async function checkExternalWrite(
	c: Context,
	provider: ProviderId,
	externalTenantIds: string | null | string[],
): Promise<Response | null> {
	const scope = requestScope(c)
	if (scope === undefined) {
		return null
	}
	const ids = Array.isArray(externalTenantIds) ? externalTenantIds : [externalTenantIds]
	return (await scopeCompany(provider, scope, ids)) === null ? forbidden(c) : null
}

/** External employee writable by the requester, or the 404/403 response. */
async function loadExternalEmployee(
	c: Context,
	provider: ProviderId,
	externalId: string,
): Promise<ExternalEmployee | Response> {
	const external = await readEmployee(provider, externalId)
	if (!external) {
		return jsonError(c, 'External employee not found', 404)
	}
	return (await checkExternalWrite(c, provider, external.external_tenant_ids)) ?? external
}

/** External device writable by the requester, or the 404/403 response. */
async function loadExternalDevice(
	c: Context,
	provider: ProviderId,
	externalId: string,
): Promise<ExternalDevice | Response> {
	const external = await readDevice(provider, externalId)
	if (!external) {
		return jsonError(c, 'External device not found', 404)
	}
	return (await checkExternalWrite(c, provider, external.external_tenant_id)) ?? external
}

/**
 * Company linked to the tenant of a conex device or employee (to the
 * device's site for site links), after the write gate; 400 while it is not
 * linked, else the 403 response.
 */
async function loadTenantCompany(
	c: Context,
	provider: ProviderId,
	entityType: 'device' | 'employee' | 'virtual_machine',
	entityId: number,
	tenant: number | null,
): Promise<string | Response> {
	const links =
		entityType === 'device'
			? await deviceScopeLinks(provider, entityId)
			: tenant !== null
				? await tenantLinks(provider, tenant)
				: []
	const company = links[0]
	if (!company) {
		const owner = entityType === 'device' ? tenantLevel(provider) : 'tenant'
		return jsonError(c, `The ${entityType}'s ${owner} is not linked yet`, 400)
	}
	return (await checkExternalWrite(c, provider, company.external_id)) ?? company.external_id
}

/** Whether links of `entityType` are external-tenant links (tenant or site). */
function isTenantLevel(entityType: LinkEntityType): entityType is 'tenant' | 'site' {
	return entityType === 'tenant' || entityType === 'site'
}

/**
 * Gate for external-tenant links: 400 when the provider links its external
 * tenants to the other level (UniFi consoles to sites, the rest to tenants),
 * 404 when the conex tenant or site is missing, else null.
 */
async function checkTenantLevel(
	c: Context,
	provider: ProviderId,
	entityType: 'tenant' | 'site',
	entityId: number | null,
): Promise<Response | null> {
	const level = tenantLevel(provider)
	if (entityType !== level) {
		return jsonError(c, `This integration links ${level}s, not ${entityType}s`, 400)
	}
	if (entityId === null) {
		return null
	}
	const found =
		entityType === 'site'
			? await exists(sites, eq(sites.id, entityId))
			: await exists(tenants, eq(tenants.id, entityId))
	return found
		? null
		: jsonError(c, entityType === 'site' ? 'Site not found' : 'Tenant not found', 404)
}

/**
 * First external tenant among `externalTenantIds` linked to one of the
 * `tenantIds`, null for none.
 */
async function scopeCompany(
	provider: ProviderId,
	tenantIds: readonly number[],
	externalTenantIds: readonly (string | null)[],
): Promise<string | null> {
	for (const tenantId of tenantIds) {
		for (const link of await tenantLinks(provider, tenantId)) {
			if (externalTenantIds.includes(link.external_id)) {
				return link.external_id
			}
		}
	}
	return null
}

/**
 * Integrations: `integrations.manage` configures providers (credentials
 * verified before saving, secrets never returned; enable, remove, test) and
 * syncs all tenants; `integrations.write` lists them, edits links and (with
 * `edit`) syncs single tenants from the integrations page (role form: write =
 * `integrations.write`, manage = both). The reports
 * and boards only need `view`. Links of tenants and sites are global-write
 * like tenants themselves; device and employee links follow the object's
 * tenant scope.
 * External company lists are global-only: scoped users must not see other
 * customers. `tickets.write` opens tickets for tenants in scope and lists
 * their open tickets, shows one with its files and comments, adds to it and
 * lists the devices and employees a ticket can name; `tickets.manage` also
 * sees the internal comments of a ticket.
 * `integrations.write` may also create conex devices in the external system,
 * overwrite external device fields with conex values and (with `edit`)
 * import external employees into conex.
 * Microsoft 365 consent (links, connecting and forgetting customer tenants)
 * is global `integrations.manage`; the consent callback itself is public
 * (`m365ConsentApp`).
 */
export const integrationsApp = new Hono()
	.use(authMiddleware)
	.get('/', requirePermissionMiddleware('integrations.write'), async (c) =>
		c.json(await listIntegrations()),
	)
	.get('/mode', requirePermissionMiddleware('integrations.write'), (c) =>
		c.json<IntegrationModeJson>({ mode: getConfig().integrations.mode }),
	)
	.get('/terra/last-import', async (c) => {
		const denied =
			requireGlobalPermission(c, 'integrations.manage') ?? requireGlobalPermission(c, 'edit')
		return denied ?? sendResult(c, await lastTerraImport())
	})
	.post(
		'/terra/preview',
		bodyLimit({ maxSize: 6 * 1024 * 1024 }),
		vValidator('form', TerraUploadSchema, onValidationError),
		async (c) => {
			const denied =
				requireGlobalPermission(c, 'integrations.manage') ??
				requireGlobalPermission(c, 'edit')
			if (denied) {
				return denied
			}
			const { file, modified } = c.req.valid('form')
			return sendResult(c, await previewTerra(file, modified))
		},
	)
	.get('/m365/consented', async (c) => {
		const denied = requireGlobalPermission(c, 'integrations.manage')
		return denied ?? c.json(await listM365Tenants())
	})
	.get(
		'/m365/consent-link',
		vValidator('query', M365ConsentLinkQuerySchema, onValidationError),
		async (c) => {
			const denied = requireGlobalPermission(c, 'integrations.manage')
			if (denied) {
				return denied
			}
			const query = c.req.valid('query')
			return sendResult(c, await consentLink(query.tenant, query.origin))
		},
	)
	.post('/m365/connect', vValidator('json', M365ConnectSchema, onValidationError), async (c) => {
		const denied = requireGlobalPermission(c, 'integrations.manage')
		if (denied) {
			return denied
		}
		const input = c.req.valid('json')
		const res = await connectTenant(input.ms_tenant, input.tenant_id, requestUser(c).id)
		return sendResult(
			c,
			res.map((row) => ({ ms_tenant_id: row.ms_tenant_id })),
		)
	})
	.delete(
		'/m365/consented/:ms_tenant_id',
		vValidator('param', M365TenantParamsSchema, onValidationError),
		async (c) => {
			const denied = requireGlobalPermission(c, 'integrations.manage')
			if (denied) {
				return denied
			}
			const res = await deleteM365Tenant(c.req.valid('param').ms_tenant_id)
			return sendResult(
				c,
				res.map(() => ({ ok: true })),
			)
		},
	)
	.post(
		'/',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('json', IntegrationCreateSchema, onValidationError),
		async (c) => {
			const created = await createIntegration(c.req.valid('json'), requestUser(c).id)
			if (Result.isOk(created)) {
				// Fetch the company list right away so tenants can be linked.
				await startSync(created.value.provider, null)
			}
			return sendCreated(c, created)
		},
	)
	.get(
		'/:provider',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		async (c) => sendResult(c, await getIntegration(c.req.valid('param').provider)),
	)
	.patch(
		'/:provider',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', IntegrationUpdateSchema, onValidationError),
		async (c) =>
			sendResult(
				c,
				await updateIntegration(c.req.valid('param').provider, c.req.valid('json')),
			),
	)
	.delete(
		'/:provider',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		async (c) => sendResult(c, await deleteIntegration(c.req.valid('param').provider)),
	)
	.put(
		'/:provider/device-roles',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', IntegrationDeviceRolesSchema, onValidationError),
		async (c) => {
			// Shared configuration: global like the rest of the integration's settings.
			const denied = requireGlobalPermission(c, 'integrations.manage')
			if (denied) {
				return denied
			}
			const body = c.req.valid('json')
			const res = await setDeviceRoleIds(c.req.valid('param').provider, body.role_ids)
			return sendResult(c, res)
		},
	)
	.post(
		'/:provider/test',
		requirePermissionMiddleware('integrations.manage'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', IntegrationTestSchema, onValidationError),
		async (c) => {
			const res = await testIntegration(c.req.valid('param').provider, c.req.valid('json'))
			return sendResult(
				c,
				res.map(() => ({ ok: true })),
			)
		},
	)
	.post(
		'/:provider/sync',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', IntegrationSyncQuerySchema, onValidationError),
		async (c) => {
			const query = c.req.valid('query')
			const clean = query.clean === 'true'
			const tenant = defaultTenant(c, query.tenant)
			// One tenant: whoever may match it. All tenants: managers only.
			// Syncs create and update inventory, so they need `edit` as well.
			const denied =
				requirePermission(
					c,
					tenant === undefined || clean ? 'integrations.manage' : 'integrations.write',
				) ?? requirePermission(c, 'edit')
			if (denied) {
				return denied
			}
			// Scoped users may only sync their own tenant.
			const scopeDenied =
				(clean ? requireGlobalPermission(c, 'integrations.manage') : null) ??
				checkListTenantParam(c, query.tenant)
			if (scopeDenied) {
				return scopeDenied
			}
			if (tenant === undefined && isScoped(c)) {
				return jsonError(c, 'tenant is required', 400)
			}
			return sendResult(
				c,
				await startSync(c.req.valid('param').provider, tenant ?? null, clean),
				202,
			)
		},
	)
	.post(
		'/:provider/tickets',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		ticketUploadLimit,
		vValidator('form', TicketCreateSchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('form')
			const denied = checkTenant(c, input.tenant_id)
			if (denied) {
				return denied
			}
			const ip = peer_ip(c)
			const res = await createTicket(provider, input)
			if (Result.isOk(res)) {
				await auditTicket(c, ip, 'integration.ticket_create', {
					provider,
					ticket_id: res.value.id,
					title: input.title,
					tenant_id: input.tenant_id,
					...(input.device_id !== undefined ? { device_id: input.device_id } : {}),
				})
			}
			return sendCreated(c, res)
		},
	)
	.get(
		'/:provider/tickets',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', TicketListQuerySchema, onValidationError),
		async (c) => {
			const tenant = ticketTenant(c, c.req.valid('query').tenant)
			if (tenant instanceof Response) {
				return tenant
			}
			return sendResult(c, await listTickets(c.req.valid('param').provider, tenant))
		},
	)
	.get(
		'/:provider/tickets/targets',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', TicketListQuerySchema, onValidationError),
		async (c) => {
			const tenant = ticketTenant(c, c.req.valid('query').tenant)
			if (tenant instanceof Response) {
				return tenant
			}
			return sendResult(c, await listTicketTargets(c.req.valid('param').provider, tenant))
		},
	)
	.get(
		'/:provider/tickets/:ticket',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', TicketParamsSchema, onValidationError),
		vValidator('query', TicketListQuerySchema, onValidationError),
		async (c) => {
			const tenant = ticketTenant(c, c.req.valid('query').tenant)
			if (tenant instanceof Response) {
				return tenant
			}
			const { provider, ticket } = c.req.valid('param')
			const internal = can(requestUser(c), 'tickets.manage')
			return sendResult(c, await getTicket(provider, tenant, ticket, internal))
		},
	)
	.post(
		'/:provider/tickets/:ticket/comments',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', TicketParamsSchema, onValidationError),
		vValidator('query', TicketListQuerySchema, onValidationError),
		ticketUploadLimit,
		vValidator('form', TicketCommentCreateSchema, onValidationError),
		async (c) => {
			const tenant = ticketTenant(c, c.req.valid('query').tenant)
			if (tenant instanceof Response) {
				return tenant
			}
			const { provider, ticket } = c.req.valid('param')
			const ip = peer_ip(c)
			const res = await commentTicket(
				provider,
				tenant,
				ticket,
				await commentAuthor(c),
				c.req.valid('form'),
			)
			if (Result.isError(res)) {
				return sendResult(c, res)
			}
			const { title, warnings } = res.value
			await auditTicket(c, ip, 'integration.ticket_comment', {
				provider,
				ticket_id: ticket,
				title,
				tenant_id: tenant,
			})
			return sendCreated(c, Result.ok<TicketCommentCreated>({ warnings }))
		},
	)
	.get(
		'/:provider/tickets/:ticket/files/:kind/:file',
		requirePermissionMiddleware('tickets.write'),
		vValidator('param', TicketFileParamsSchema, onValidationError),
		vValidator('query', TicketListQuerySchema, onValidationError),
		async (c) => {
			const tenant = ticketTenant(c, c.req.valid('query').tenant)
			if (tenant instanceof Response) {
				return tenant
			}
			const { provider, ticket, kind, file } = c.req.valid('param')
			const res = await downloadTicketFile(provider, tenant, ticket, kind, file)
			if (Result.isError(res)) {
				return sendResult(c, res)
			}
			// Always a download: the content comes from outside and must not run on this origin.
			return new Response(res.value.content, {
				headers: {
					'Content-Type': res.value.file.mime_type ?? 'application/octet-stream',
					'Content-Disposition': contentDisposition('attachment', res.value.file.name),
					'Cache-Control': 'private, no-store',
					'X-Content-Type-Options': 'nosniff',
				},
			})
		},
	)
	.get(
		'/:provider/sync/:id',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		async (c) => {
			const { provider, id } = c.req.valid('param')
			return sendResult(c, await getSyncRun(provider, id))
		},
	)
	.get(
		'/:provider/tenants',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', ExternalTenantQuerySchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const denied =
				requireGlobalScope(c, EXTERNAL_TENANTS_GLOBAL) ??
				(await requireConfigured(c, provider))
			if (denied) {
				return denied
			}
			const needle = c.req.valid('query').search.toLowerCase()
			const rows = new Map<string, { tenant: number | null; ignored: boolean }>()
			for (const link of await listLinks(provider, tenantLevel(provider))) {
				rows.set(link.external_id, {
					tenant: link.state === 'linked' ? link.entity_id : null,
					ignored: link.state === 'ignored',
				})
			}
			const items: ExternalTenantListItem[] = [...(await readTenants(provider)).values()]
				// Inactive and private customers are not offered, except linked ones.
				.filter(
					(t) =>
						(t.active && t.private !== true) ||
						(rows.get(t.external_id)?.tenant ?? null) !== null,
				)
				.filter(
					(t) =>
						needle === '' ||
						t.name.toLowerCase().includes(needle) ||
						(t.display_id ?? '').toLowerCase().includes(needle),
				)
				.sort((a, b) => {
					const ra = rows.get(a.external_id)
					const rb = rows.get(b.external_id)
					const oa = ra?.ignored ? 2 : ra?.tenant != null ? 1 : 0
					const ob = rb?.ignored ? 2 : rb?.tenant != null ? 1 : 0
					return oa - ob || a.name.localeCompare(b.name)
				})
				.slice(0, 100)
				.map((t) => ({
					...t,
					linked_entity_id: rows.get(t.external_id)?.tenant ?? null,
					ignored: rows.get(t.external_id)?.ignored ?? false,
				}))
			return c.json(items)
		},
	)
	.get(
		'/:provider/report',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', IntegrationReportQuerySchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider } = c.req.valid('param')
			const query = c.req.valid('query')
			const filter = await listTenantScope(c, query.tenant, query.tenant_group)
			if (filter instanceof Response) {
				return filter
			}
			const unfiltered =
				requestScope(c) === undefined &&
				query.tenant === undefined &&
				query.tenant_group === undefined
			return c.json(await buildReport(provider, filter, unfiltered))
		},
	)
	.get(
		'/:provider/board',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('query', LinkBoardQuerySchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider } = c.req.valid('param')
			const query = c.req.valid('query')
			if (isTenantLevel(query.entity_type)) {
				// Lists every external company: global users only.
				return (
					requireGlobalScope(c, EXTERNAL_TENANTS_GLOBAL) ??
					(await checkTenantLevel(c, provider, query.entity_type, null)) ??
					c.json(await tenantBoard(provider))
				)
			}
			const tenantId = defaultTenant(c, query.tenant)
			if (tenantId === undefined) {
				return jsonError(c, `tenant is required for the ${query.entity_type} board`, 400)
			}
			return (
				(await checkTenantRow(c, tenantId)) ??
				c.json(
					query.entity_type === 'employee'
						? await employeeBoard(provider, tenantId)
						: await deviceBoard(provider, tenantId),
				)
			)
		},
	)
	.get(
		'/:provider/tenant-status/:id',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider, id } = c.req.valid('param')
			return (await checkTenantRow(c, id)) ?? c.json(await tenantStatus(provider, id))
		},
	)
	.get(
		'/:provider/device-status/:id',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider, id } = c.req.valid('param')
			const tenant = await loadDeviceTenant(c, id)
			if (tenant instanceof Response) {
				return tenant
			}
			return c.json(await deviceStatus(provider, id))
		},
	)
	.get(
		'/:provider/vm-status/:id',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider, id } = c.req.valid('param')
			const tenant = await loadDeviceTenant(c, id, 'virtual_machine')
			if (tenant instanceof Response) {
				return tenant
			}
			return c.json(await vmStatus(provider, id))
		},
	)
	.get(
		'/:provider/employee-status/:id',
		requirePermissionMiddleware('view'),
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		requireConfiguredMiddleware,
		async (c) => {
			const { provider, id } = c.req.valid('param')
			const tenant = await loadEmployeeTenant(c, id)
			if (tenant instanceof Response) {
				return tenant
			}
			return c.json(await employeeStatus(provider, id, tenant))
		},
	)
	.put(
		'/:provider/links',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalLinkCreateSchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const userId = requestUser(c).id
			if (input.entity_type === 'virtual_machine' && !supportsVmMatching(provider)) {
				return jsonError(c, 'VM matching is unavailable for this provider', 400)
			}
			if (isTenantLevel(input.entity_type)) {
				const denied =
					requireGlobalPermission(c, 'integrations.write') ??
					(await checkTenantLevel(c, provider, input.entity_type, input.entity_id))
				if (denied) {
					return denied
				}
				const external = await readTenant(provider, input.external_id)
				if (!external) {
					return jsonError(c, 'External tenant not found', 404)
				}
				const res = await setLink(
					provider,
					{ ...input, external_tenant_id: external.external_id },
					'manual',
					userId,
				)
				return sendResult(c, res.map(linkJson))
			}
			const denied = requirePermission(c, 'integrations.write')
			if (denied) {
				return denied
			}
			if (input.entity_type === 'employee') {
				const tenant = await loadEmployeeTenant(c, input.entity_id)
				if (tenant instanceof Response) {
					return tenant
				}
				const external = await loadExternalEmployee(c, provider, input.external_id)
				if (external instanceof Response) {
					return external
				}
				const company =
					(await scopeCompany(provider, [tenant], external.external_tenant_ids)) ??
					external.external_tenant_id
				const res = await setLink(
					provider,
					{ ...input, external_tenant_id: company },
					'manual',
					userId,
				)
				return sendResult(c, res.map(linkJson))
			}
			const tenant = await loadDeviceTenant(c, input.entity_id, input.entity_type)
			if (tenant instanceof Response) {
				return tenant
			}
			const external = await loadExternalDevice(c, provider, input.external_id)
			if (external instanceof Response) {
				return external
			}
			const res = await setLink(
				provider,
				{ ...input, external_tenant_id: external.external_tenant_id },
				'manual',
				userId,
			)
			return sendResult(c, res.map(linkJson))
		},
	)
	.put(
		'/:provider/links/ignore',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalIgnoreSchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const userId = requestUser(c).id
			if (input.entity_type === 'virtual_machine' && !supportsVmMatching(provider)) {
				return jsonError(c, 'VM matching is unavailable for this provider', 400)
			}
			if (isTenantLevel(input.entity_type)) {
				const denied =
					requireGlobalPermission(c, 'integrations.write') ??
					(await checkTenantLevel(c, provider, input.entity_type, null))
				if (denied) {
					return denied
				}
				const external = await readTenant(provider, input.external_id)
				if (!external) {
					return jsonError(c, 'External tenant not found', 404)
				}
				const res = await ignoreExternal(
					provider,
					input.entity_type,
					external.external_id,
					external.external_id,
					userId,
				)
				return sendResult(c, res.map(linkJson))
			}
			const denied = requirePermission(c, 'integrations.write')
			if (denied) {
				return denied
			}
			if (input.entity_type === 'employee') {
				const external = await loadExternalEmployee(c, provider, input.external_id)
				if (external instanceof Response) {
					return external
				}
				// Filed under a company of the scoped user, so they can restore it.
				const scope = requestScope(c)
				const company =
					scope === undefined
						? external.external_tenant_id
						: ((await scopeCompany(provider, scope, external.external_tenant_ids)) ??
							external.external_tenant_id)
				const res = await ignoreExternal(
					provider,
					'employee',
					external.external_id,
					company,
					userId,
				)
				return sendResult(c, res.map(linkJson))
			}
			const external = await loadExternalDevice(c, provider, input.external_id)
			if (external instanceof Response) {
				return external
			}
			const res = await ignoreExternal(
				provider,
				'device',
				external.external_id,
				external.external_tenant_id,
				userId,
			)
			return sendResult(c, res.map(linkJson))
		},
	)
	.put(
		'/:provider/links/ignore-local',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalIgnoreLocalSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const userId = requestUser(c).id
			if (input.entity_type === 'virtual_machine' && !supportsVmMatching(provider)) {
				return jsonError(c, 'VM matching is unavailable for this provider', 400)
			}
			if (isTenantLevel(input.entity_type)) {
				// Tenants and sites are global-write; an ignored one has no company.
				const denied =
					requireGlobalPermission(c, 'integrations.write') ??
					(await checkTenantLevel(c, provider, input.entity_type, input.entity_id))
				if (denied) {
					return denied
				}
				const res = await ignoreLocal(
					provider,
					input.entity_type,
					input.entity_id,
					null,
					userId,
				)
				return sendResult(c, res.map(linkJson))
			}
			const tenant =
				input.entity_type === 'employee'
					? await loadEmployeeTenant(c, input.entity_id)
					: await loadDeviceTenant(c, input.entity_id, input.entity_type)
			if (tenant instanceof Response) {
				return tenant
			}
			const company = await loadTenantCompany(
				c,
				provider,
				input.entity_type,
				input.entity_id,
				tenant,
			)
			if (company instanceof Response) {
				return company
			}
			const res = await ignoreLocal(
				provider,
				input.entity_type,
				input.entity_id,
				company,
				userId,
			)
			return sendResult(c, res.map(linkJson))
		},
	)
	.put(
		'/:provider/links/accept-mismatch',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalAcceptMismatchSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadDeviceTenant(c, input.device_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const res = await acceptMismatch(
				provider,
				input.device_id,
				input.field,
				input.local,
				input.remote,
				input.accepted,
			)
			return sendResult(c, res.map(linkJson))
		},
	)
	.post(
		'/:provider/devices',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalDeviceCreateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadDeviceTenant(c, input.device_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const company = await loadTenantCompany(c, provider, 'device', input.device_id, tenant)
			if (company instanceof Response) {
				return company
			}
			const ip = peer_ip(c)
			const res = await createExternalDevice(provider, input.device_id, requestUser(c).id)
			if (Result.isOk(res)) {
				await auditDeviceWrite(c, ip, 'integration.device_create', {
					provider,
					device_id: input.device_id,
					external_id: res.value.external_id,
				})
			}
			return sendCreated(c, res)
		},
	)
	.post(
		'/:provider/devices/import',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalDeviceImportSchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			// Imports create inventory, so they need `edit` as well.
			const denied =
				requirePermission(c, 'integrations.write') ??
				requirePermission(c, 'edit') ??
				(await checkTenantRow(c, input.tenant_id))
			if (denied) {
				return denied
			}
			return sendCreated(c, await importExternalDevice(provider, input, requestUser(c).id))
		},
	)
	.post(
		'/unifi/devices/import-neighbor',
		vValidator('json', NeighborImportSchema, onValidationError),
		async (c) => {
			const input = c.req.valid('json')
			const denied =
				requirePermission(c, 'integrations.write') ?? requirePermission(c, 'edit')
			if (denied) {
				return denied
			}
			const tenant = await loadDeviceTenant(c, input.device_id)
			if (tenant instanceof Response) {
				return tenant
			}
			return sendCreated(c, await importNeighbor(input, requestUser(c).id))
		},
	)
	.put(
		'/:provider/devices',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalDeviceUpdateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadDeviceTenant(c, input.device_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const link = await linkOf(provider, 'device', input.device_id)
			if (!link) {
				return jsonError(c, 'Device is not linked', 400)
			}
			const externalDenied = await checkExternalWrite(c, provider, link.external_tenant_id)
			if (externalDenied) {
				return externalDenied
			}
			const ip = peer_ip(c)
			const before = await readDevice(provider, link.external_id)
			const res = await updateExternalDevice(provider, input.device_id, input.field)
			if (Result.isOk(res)) {
				await auditDeviceWrite(c, ip, 'integration.device_update', {
					provider,
					device_id: input.device_id,
					external_id: link.external_id,
					field: input.field,
					from: before?.[input.field] ?? null,
					to: res.value[input.field],
				})
			}
			return sendResult(c, res)
		},
	)
	.put(
		'/:provider/devices/port',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalPortUpdateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadDeviceTenant(c, input.device_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const link = await linkOf(provider, 'device', input.device_id)
			if (!link) {
				return jsonError(c, 'Device is not linked', 400)
			}
			const externalDenied = await checkExternalWrite(c, provider, link.external_tenant_id)
			if (externalDenied) {
				return externalDenied
			}
			const ip = peer_ip(c)
			const before = (await readDevice(provider, link.external_id))?.port_enabled?.[
				input.port_number
			]
			const res = await updateExternalPort(provider, input.device_id, input.port_number)
			if (Result.isOk(res)) {
				const state = (enabled: boolean | undefined): string | null =>
					enabled === undefined ? null : enabled ? 'enabled' : 'disabled'
				await auditDeviceWrite(c, ip, 'integration.device_update', {
					provider,
					device_id: input.device_id,
					external_id: link.external_id,
					field: 'port_enabled',
					port_number: input.port_number,
					from: state(before),
					to: state(res.value.port_enabled?.[input.port_number]),
				})
			}
			return sendResult(c, res)
		},
	)
	.put(
		'/:provider/devices/deactivate',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalDeviceDeactivateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const { external_id } = c.req.valid('json')
			const external = await loadExternalDevice(c, provider, external_id)
			if (external instanceof Response) {
				return external
			}
			const ip = peer_ip(c)
			const from = external.active ? 'active' : 'inactive'
			const res = await deactivateExternalDevice(provider, external)
			if (Result.isOk(res)) {
				await auditDeviceWrite(
					c,
					ip,
					'integration.device_update',
					{
						provider,
						device_id: null,
						external_id,
						field: 'status',
						from,
						to: res.value.active ? 'active' : 'inactive',
					},
					external.name,
				)
			}
			return sendResult(c, res)
		},
	)
	.put(
		'/:provider/employees/deactivate',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalEmployeeDeactivateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const { external_id } = c.req.valid('json')
			const external = await loadExternalEmployee(c, provider, external_id)
			if (external instanceof Response) {
				return external
			}
			return sendResult(c, await deactivateExternalEmployee(provider, external_id))
		},
	)
	.put(
		'/:provider/employees',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalEmployeeUpdateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadEmployeeTenant(c, input.employee_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const link = await linkOf(provider, 'employee', input.employee_id)
			if (!link) {
				return jsonError(c, 'Employee is not linked', 400)
			}
			const external = await readEmployee(provider, link.external_id)
			const externalDenied = await checkExternalWrite(
				c,
				provider,
				external?.external_tenant_ids ?? link.external_tenant_id,
			)
			if (externalDenied) {
				return externalDenied
			}
			return sendResult(
				c,
				await updateExternalEmployee(provider, input.employee_id, input.field),
			)
		},
	)
	.put(
		'/:provider/employees/assign',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalEmployeeAssignSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadEmployeeTenant(c, input.employee_id)
			if (tenant instanceof Response) {
				return tenant
			}
			// The target must be a company of one of the employee's tenants the requester sees.
			const scope = requestScope(c)
			const visible = ((await employeeTenants(input.employee_id)) ?? []).filter(
				(id) => scope === undefined || scope.includes(id),
			)
			const companies = new Set<string>()
			for (const id of visible) {
				for (const link of await tenantLinks(provider, id)) {
					companies.add(link.external_id)
				}
			}
			if (!companies.has(input.external_tenant_id)) {
				return jsonError(c, "Target is not linked to the employee's tenant", 400)
			}
			const link = await linkOf(provider, 'employee', input.employee_id)
			if (!link) {
				return jsonError(c, 'Employee is not linked', 400)
			}
			const external = await readEmployee(provider, link.external_id)
			const denied =
				(await checkExternalWrite(
					c,
					provider,
					external?.external_tenant_ids ?? link.external_tenant_id,
				)) ?? (await checkExternalWrite(c, provider, input.external_tenant_id))
			if (denied) {
				return denied
			}
			return sendResult(
				c,
				await assignExternalEmployee(provider, input.employee_id, input.external_tenant_id),
			)
		},
	)
	.post(
		'/:provider/employees/create',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalEmployeeCreateSchema, onValidationError),
		requirePermissionMiddleware('integrations.write'),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			const tenant = await loadEmployeeTenant(c, input.employee_id)
			if (tenant instanceof Response) {
				return tenant
			}
			const company = await loadTenantCompany(
				c,
				provider,
				'employee',
				input.employee_id,
				tenant,
			)
			if (company instanceof Response) {
				return company
			}
			return sendCreated(
				c,
				await createExternalEmployee(
					provider,
					input.employee_id,
					company,
					requestUser(c).id,
				),
			)
		},
	)
	.post(
		'/:provider/employees',
		vValidator('param', IntegrationParamsSchema, onValidationError),
		vValidator('json', ExternalEmployeeImportSchema, onValidationError),
		async (c) => {
			const { provider } = c.req.valid('param')
			const input = c.req.valid('json')
			// Imports create inventory, so they need `edit` as well.
			const denied =
				requirePermission(c, 'integrations.write') ??
				requirePermission(c, 'edit') ??
				(await checkTenantRow(c, input.tenant_id))
			if (denied) {
				return denied
			}
			return sendCreated(c, await importExternalEmployees(provider, input, requestUser(c).id))
		},
	)
	.delete(
		'/:provider/links/:id',
		vValidator('param', IntegrationEntityParamsSchema, onValidationError),
		async (c) => {
			const { provider, id } = c.req.valid('param')
			const link = await getLink(provider, id)
			if (Result.isError(link)) {
				return sendResult(c, link)
			}
			const row = link.value
			if (row.entity_type === 'tenant' || row.entity_type === 'site') {
				const denied = requireGlobalPermission(c, 'integrations.write')
				if (denied) {
					return denied
				}
			} else {
				const denied = requirePermission(c, 'integrations.write')
				if (denied) {
					return denied
				}
				if (row.entity_id !== null) {
					const scopeDenied =
						row.entity_type === 'employee'
							? checkTenants(c, (await employeeTenants(row.entity_id)) ?? [])
							: checkTenant(
									c,
									(await (
										row.entity_type === 'virtual_machine'
											? vmTenant
											: deviceTenant
									)(row.entity_id)) ?? null,
								)
					if (scopeDenied) {
						return scopeDenied
					}
				} else {
					const externalDenied = await checkExternalWrite(
						c,
						provider,
						row.external_tenant_id,
					)
					if (externalDenied) {
						return externalDenied
					}
				}
			}
			return sendResult(c, (await deleteLink(provider, id)).map(linkJson))
		},
	)
