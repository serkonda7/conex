/**
 * Integrations API wrappers (TANSS, Microsoft 365): configuration,
 * sync runs, links and the consistency report. Errors surface as
 * `Result.err` with the server's `{ error }` message.
 */
import { Result } from 'better-result'
import type { TerraLastImport, TerraPreview } from 'shared/src/schemas'
import type {
	AcceptableMismatchField,
	DeviceIntegrationStatus,
	EmployeeIntegrationStatus,
	EmployeePushField,
	ExternalDeviceImport,
	ExternalDeviceJson,
	ExternalEmployeeJson,
	ExternalLinkJson,
	ExternalPushField,
	ExternalTenantListItem,
	IntegrationCreate,
	IntegrationJson,
	IntegrationModeJson,
	IntegrationProvider,
	IntegrationReport,
	IntegrationTest,
	IntegrationUpdate,
	LinkBoard,
	LinkBoardExternal,
	LinkBoardLocal,
	LinkEntityType,
	M365ConsentLinkJson,
	M365TenantJson,
	NeighborImport,
	SyncRunJson,
	TenantIntegrationStatus,
	TicketCommentCreate,
	TicketCommentCreated,
	TicketCreate,
	TicketCreated,
	TicketDetailJson,
	TicketFileJson,
	TicketListJson,
	TicketTargetsJson,
	VmIntegrationStatus,
} from 'shared/src/types'
import { t } from '../i18n'
import { invalidate_queries } from '../lib/query'
import { client, failed, poll_run, to_query, to_result } from './client'

export type {
	ExternalEmployeeJson,
	ExternalLinkJson,
	ExternalTenantListItem,
	IntegrationJson,
	IntegrationProvider,
	IntegrationReport,
	LinkBoard,
	LinkBoardExternal,
	LinkBoardLocal,
	LinkEntityType,
	M365ConsentLinkJson,
	M365TenantJson,
	SyncRunJson,
	TenantIntegrationStatus,
	TicketDetailJson,
	TicketFileJson,
	TicketListJson,
}

export async function fetch_integrations(): Promise<Result<IntegrationJson[], Error>> {
	const res = await client.integrations.$get()
	return to_result<IntegrationJson[]>(res, failed.list('noun.integration'))
}

/** How the server reaches external systems (`live`, or blocked / mocked for development). */
export async function fetch_integration_mode(): Promise<Result<IntegrationModeJson, Error>> {
	const res = await client.integrations.mode.$get()
	return to_result<IntegrationModeJson>(res, t('integration.modeFailed'))
}

/** One integration by id, from the list endpoint (there is no single-row route). */
export async function fetch_integration(id: number): Promise<Result<IntegrationJson, Error>> {
	const res = await fetch_integrations()
	if (Result.isError(res)) {
		return res
	}
	const row = res.value.find((i) => i.id === id)
	return row ? Result.ok(row) : Result.err(new Error(t('integration.notFound')))
}

export async function create_integration(
	input: IntegrationCreate,
): Promise<Result<IntegrationJson, Error>> {
	const res = await client.integrations.$post({ json: input })
	return to_result<IntegrationJson>(res, failed.create('noun.integration'))
}

export async function update_integration(
	provider: IntegrationProvider,
	patch: IntegrationUpdate,
): Promise<Result<IntegrationJson, Error>> {
	const res = await client.integrations[':provider'].$patch({ param: { provider }, json: patch })
	return to_result<IntegrationJson>(res, failed.update('noun.integration'))
}

export interface IntegrationDeviceRoles {
	role_ids: number[]
}

/** Replaces the device roles the integration matches devices of (empty: no device). */
export async function update_integration_device_roles(
	provider: IntegrationProvider,
	roles: IntegrationDeviceRoles,
): Promise<Result<IntegrationDeviceRoles, Error>> {
	const res = await client.integrations[':provider']['device-roles'].$put({
		param: { provider },
		json: roles,
	})
	return to_result<IntegrationDeviceRoles>(res, failed.update('noun.integration'))
}

export async function delete_integration(
	provider: IntegrationProvider,
): Promise<Result<unknown, Error>> {
	const res = await client.integrations[':provider'].$delete({ param: { provider } })
	return to_result<unknown>(res, failed.delete('noun.integration'))
}

export async function test_integration(
	provider: IntegrationProvider,
	input: IntegrationTest,
): Promise<Result<unknown, Error>> {
	const res = await client.integrations[':provider'].test.$post({
		param: { provider },
		json: input,
	})
	return to_result<unknown>(res, t('integration.testFailed'))
}

export async function start_sync(
	provider: IntegrationProvider,
	tenant?: number,
	clean = false,
): Promise<Result<SyncRunJson, Error>> {
	const res = await client.integrations[':provider'].sync.$post({
		param: { provider },
		query: { ...to_query({ tenant }), clean: clean ? 'true' : undefined },
	})
	return to_result<SyncRunJson>(res, t('integration.syncFailed'))
}

export async function create_ticket(
	provider: IntegrationProvider,
	input: TicketCreate,
): Promise<Result<TicketCreated, Error>> {
	const res = await client.integrations[':provider'].tickets.$post({
		param: { provider },
		// Multipart for the files; the ids travel as strings.
		form: {
			tenant_id: String(input.tenant_id),
			...(input.device_id !== undefined ? { device_id: String(input.device_id) } : {}),
			...(input.employee_id !== undefined ? { employee_id: String(input.employee_id) } : {}),
			...(input.priority_id !== undefined ? { priority_id: String(input.priority_id) } : {}),
			title: input.title,
			content: input.content,
			files: input.files,
		},
	})
	return to_result<TicketCreated>(res, t('ticket.createFailed'))
}

/** Open tickets of `tenant` (scoped users: always their own tenant). */
export async function fetch_tickets(
	provider: IntegrationProvider,
	tenant?: number,
): Promise<Result<TicketListJson, Error>> {
	const res = await client.integrations[':provider'].tickets.$get({
		param: { provider },
		query: to_query({ tenant }),
	})
	return to_result<TicketListJson>(res, t('ticket.listFailed'))
}

/** One ticket of `tenant` (scoped users: always their own tenant) with its files. */
export async function fetch_ticket(
	provider: IntegrationProvider,
	ticket: number,
	tenant?: number,
): Promise<Result<TicketDetailJson, Error>> {
	const res = await client.integrations[':provider'].tickets[':ticket'].$get({
		param: { provider, ticket: String(ticket) },
		query: to_query({ tenant }),
	})
	return to_result<TicketDetailJson>(res, t('ticket.loadFailed'))
}

/** Adds a comment, files or both to a ticket of `tenant`. */
export async function comment_ticket(
	provider: IntegrationProvider,
	ticket: number,
	input: TicketCommentCreate,
	tenant?: number,
): Promise<Result<TicketCommentCreated, Error>> {
	const res = await client.integrations[':provider'].tickets[':ticket'].comments.$post({
		param: { provider, ticket: String(ticket) },
		query: to_query({ tenant }),
		form: { content: input.content, files: input.files },
	})
	return to_result<TicketCommentCreated>(res, t('ticket.commentFailed'))
}

/** Download URL of a ticket file (same-origin, the session cookie authorizes it). */
export function ticket_file_url(
	provider: IntegrationProvider,
	ticket: number,
	file: TicketFileJson,
	tenant?: number,
): string {
	const query = tenant === undefined ? '' : `?tenant=${tenant}`
	return `/api/integrations/${provider}/tickets/${ticket}/files/${file.kind}/${file.id}${query}`
}

/** Active devices and employees of `tenant` linked to the external system. */
export async function fetch_ticket_targets(
	provider: IntegrationProvider,
	tenant: number,
): Promise<Result<TicketTargetsJson, Error>> {
	const res = await client.integrations[':provider'].tickets.targets.$get({
		param: { provider },
		query: to_query({ tenant }),
	})
	return to_result<TicketTargetsJson>(res, t('ticket.targetsFailed'))
}

async function fetch_sync_run(
	provider: IntegrationProvider,
	id: number,
): Promise<Result<SyncRunJson, Error>> {
	const res = await client.integrations[':provider'].sync[':id'].$get({
		param: { provider, id: String(id) },
	})
	return to_result<SyncRunJson>(res, t('integration.syncFailed'))
}

/** Polls a sync run until it leaves `running` (1.5 s steps), then refreshes cached data. */
export async function wait_for_sync(
	provider: IntegrationProvider,
	run: SyncRunJson,
): Promise<Result<SyncRunJson, Error>> {
	if (run.state !== 'running') {
		invalidate_queries()
		return Result.ok(run)
	}
	return poll_run(
		() => fetch_sync_run(provider, run.id),
		(current: SyncRunJson): boolean => current.state === 'running',
	)
}

/** Starts a sync run and waits for it; a run that ends in `error` fails. */
export async function run_sync(
	provider: IntegrationProvider,
	tenant?: number,
	clean = false,
): Promise<Result<SyncRunJson, Error>> {
	const started = await start_sync(provider, tenant, clean)
	if (Result.isError(started)) {
		return started
	}
	const done = await wait_for_sync(provider, started.value)
	if (Result.isOk(done) && done.value.state === 'error') {
		return Result.err(new Error(done.value.error ?? t('integration.syncFailed')))
	}
	return done
}

export async function fetch_external_tenants(
	provider: IntegrationProvider,
	search: string,
): Promise<Result<ExternalTenantListItem[], Error>> {
	const res = await client.integrations[':provider'].tenants.$get({
		param: { provider },
		query: { search },
	})
	return to_result<ExternalTenantListItem[]>(res, failed.list('noun.externalTenant'))
}

export async function fetch_integration_report(
	provider: IntegrationProvider,
	filters: { tenant?: number; tenant_group?: number },
): Promise<Result<IntegrationReport, Error>> {
	const res = await client.integrations[':provider'].report.$get({
		param: { provider },
		query: to_query({ tenant: filters.tenant, tenant_group: filters.tenant_group }),
	})
	return to_result<IntegrationReport>(res, t('integration.reportFailed'))
}

/** Link board of tenants, or of one tenant's devices or employees. */
export async function fetch_link_board(
	provider: IntegrationProvider,
	entity_type: LinkBoard['entity_type'],
	tenant?: number,
): Promise<Result<LinkBoard, Error>> {
	const res = await client.integrations[':provider'].board.$get({
		param: { provider },
		query: { entity_type, ...to_query({ tenant }) },
	})
	return to_result<LinkBoard>(res, t('integration.boardFailed'))
}

export async function fetch_tenant_integration(
	provider: IntegrationProvider,
	tenantId: number,
): Promise<Result<TenantIntegrationStatus, Error>> {
	const res = await client.integrations[':provider']['tenant-status'][':id'].$get({
		param: { provider, id: String(tenantId) },
	})
	return to_result<TenantIntegrationStatus>(res, t('integration.statusFailed'))
}

export async function fetch_device_integration(
	provider: IntegrationProvider,
	deviceId: number,
): Promise<Result<DeviceIntegrationStatus, Error>> {
	const res = await client.integrations[':provider']['device-status'][':id'].$get({
		param: { provider, id: String(deviceId) },
	})
	return to_result<DeviceIntegrationStatus>(res, t('integration.statusFailed'))
}

export async function fetch_vm_integration(
	provider: IntegrationProvider,
	vmId: number,
): Promise<Result<VmIntegrationStatus, Error>> {
	const res = await client.integrations[':provider']['vm-status'][':id'].$get({
		param: { provider, id: String(vmId) },
	})
	return to_result<VmIntegrationStatus>(res, t('integration.statusFailed'))
}

export async function fetch_employee_integration(
	provider: IntegrationProvider,
	employeeId: number,
): Promise<Result<EmployeeIntegrationStatus, Error>> {
	const res = await client.integrations[':provider']['employee-status'][':id'].$get({
		param: { provider, id: String(employeeId) },
	})
	return to_result<EmployeeIntegrationStatus>(res, t('integration.statusFailed'))
}

export async function link_external(
	provider: IntegrationProvider,
	entity_type: LinkEntityType,
	entity_id: number,
	external_id: string,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].links.$put({
		param: { provider },
		json: { entity_type, entity_id, external_id },
	})
	return to_result<ExternalLinkJson>(res, t('integration.linkFailed'))
}

export async function ignore_external(
	provider: IntegrationProvider,
	entity_type: LinkEntityType,
	external_id: string,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].links.ignore.$put({
		param: { provider },
		json: { entity_type, external_id },
	})
	return to_result<ExternalLinkJson>(res, t('integration.linkFailed'))
}

/**
 * Accepts a device mismatch as it is: hidden from the report while both values
 * stay. `accepted` false takes that back.
 */
export async function accept_mismatch(
	provider: IntegrationProvider,
	device_id: number,
	field: AcceptableMismatchField,
	local: string | null,
	remote: string | null,
	accepted = true,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].links['accept-mismatch'].$put({
		param: { provider },
		json: { device_id, field, local, remote, accepted },
	})
	return to_result<ExternalLinkJson>(res, t('integration.acceptFailed'))
}

/** Marks a conex tenant, device or employee as intentionally absent from the external system. */
export async function ignore_local(
	provider: IntegrationProvider,
	entity_type: LinkEntityType,
	entity_id: number,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].links['ignore-local'].$put({
		param: { provider },
		json: { entity_type, entity_id },
	})
	return to_result<ExternalLinkJson>(res, t('integration.linkFailed'))
}

/** Creates conex employees of a tenant from external ones and links them. */
export async function import_external_employees(
	provider: IntegrationProvider,
	tenant_id: number,
	external_ids: string[],
): Promise<Result<{ created: number }, Error>> {
	const res = await client.integrations[':provider'].employees.$post({
		param: { provider },
		json: { tenant_id, external_ids },
	})
	return to_result<{ created: number }>(res, t('integration.importEmployeesFailed'))
}

/** Creates a conex device or VM from an external device and links the two. */
export async function import_external_device(
	provider: IntegrationProvider,
	input: ExternalDeviceImport,
): Promise<Result<{ id: number }, Error>> {
	const res = await client.integrations[':provider'].devices.import.$post({
		param: { provider },
		json: input,
	})
	return to_result<{ id: number }>(res, t('integration.importDeviceFailed'))
}

/** Creates the unknown device UniFi sees on a switch port and cables the two. */
export async function import_unifi_neighbor(
	json: NeighborImport,
): Promise<Result<{ id: number }, Error>> {
	const res = await client.integrations.unifi.devices['import-neighbor'].$post({ json })
	return to_result<{ id: number }>(res, t('integration.importDeviceFailed'))
}

/** Creates a conex device in the external system and links the two. */
export async function create_external_device(
	provider: IntegrationProvider,
	device_id: number,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].devices.$post({
		param: { provider },
		json: { device_id },
	})
	return to_result<ExternalLinkJson>(res, t('integration.createExternalFailed'))
}

/** Creates a conex employee in the external system and links the two. */
export async function create_external_employee(
	provider: IntegrationProvider,
	employee_id: number,
): Promise<Result<ExternalLinkJson, Error>> {
	const res = await client.integrations[':provider'].employees.create.$post({
		param: { provider },
		json: { employee_id },
	})
	return to_result<ExternalLinkJson>(res, t('integration.createExternalEmployeeFailed'))
}

/** Overwrites one field of the linked external device with the conex value. */
export async function update_external_device(
	provider: IntegrationProvider,
	device_id: number,
	field: ExternalPushField,
): Promise<Result<ExternalDeviceJson, Error>> {
	const res = await client.integrations[':provider'].devices.$put({
		param: { provider },
		json: { device_id, field },
	})
	return to_result<ExternalDeviceJson>(res, t('integration.updateExternalFailed'))
}

/** Sets an external device inactive, including one not linked to conex. */
export async function deactivate_external_device(
	provider: IntegrationProvider,
	external_id: string,
): Promise<Result<ExternalDeviceJson, Error>> {
	const res = await client.integrations[':provider'].devices.deactivate.$put({
		param: { provider },
		json: { external_id },
	})
	return to_result<ExternalDeviceJson>(res, t('integration.updateExternalFailed'))
}

/** Writes the conex enabled state of one port (one-based number) to the linked switch. */
export async function update_external_port(
	provider: IntegrationProvider,
	device_id: number,
	port_number: number,
): Promise<Result<ExternalDeviceJson, Error>> {
	const res = await client.integrations[':provider'].devices.port.$put({
		param: { provider },
		json: { device_id, port_number },
	})
	return to_result<ExternalDeviceJson>(res, t('integration.updateExternalFailed'))
}

export async function unlink_external(
	provider: IntegrationProvider,
	linkId: number,
): Promise<Result<unknown, Error>> {
	const res = await client.integrations[':provider'].links[':id'].$delete({
		param: { provider, id: String(linkId) },
	})
	return to_result<unknown>(res, t('integration.unlinkFailed'))
}

/** Overwrites one field of the linked external employee with the conex value. */
export async function update_external_employee(
	provider: IntegrationProvider,
	employee_id: number,
	field: EmployeePushField,
): Promise<Result<ExternalEmployeeJson, Error>> {
	const res = await client.integrations[':provider'].employees.$put({
		param: { provider },
		json: { employee_id, field },
	})
	return to_result<ExternalEmployeeJson>(res, t('integration.updateExternalEmployeeFailed'))
}

/** Assigns the linked external employee to a company linked to the employee's tenant as well. */
export async function assign_external_employee(
	provider: IntegrationProvider,
	employee_id: number,
	external_tenant_id: string,
): Promise<Result<ExternalEmployeeJson, Error>> {
	const res = await client.integrations[':provider'].employees.assign.$put({
		param: { provider },
		json: { employee_id, external_tenant_id },
	})
	return to_result<ExternalEmployeeJson>(res, t('integration.updateExternalEmployeeFailed'))
}

/** Deactivates an external employee, including one not linked to conex. */
export async function deactivate_external_employee(
	provider: IntegrationProvider,
	external_id: string,
): Promise<Result<ExternalEmployeeJson, Error>> {
	const res = await client.integrations[':provider'].employees.deactivate.$put({
		param: { provider },
		json: { external_id },
	})
	return to_result<ExternalEmployeeJson>(res, t('integration.updateExternalEmployeeFailed'))
}

/** Customer Entra tenants that consented to the MSP's app. */
export async function fetch_m365_tenants(): Promise<Result<M365TenantJson[], Error>> {
	const res = await client.integrations.m365.consented.$get()
	return to_result<M365TenantJson[]>(res, t('m365.tenantsFailed'))
}

/** Admin consent link that connects the customer's Entra tenant to `tenant`. */
export async function fetch_m365_consent_link(
	tenant: number,
): Promise<Result<M365ConsentLinkJson, Error>> {
	const res = await client.integrations.m365['consent-link'].$get({
		query: { tenant: String(tenant), origin: window.location.origin },
	})
	return to_result<M365ConsentLinkJson>(res, t('m365.consentLinkFailed'))
}

/** Connects `tenant` to an Entra tenant (id or domain) whose admin already consented. */
export async function connect_m365_tenant(
	tenant_id: number,
	ms_tenant: string,
): Promise<Result<{ ms_tenant_id: string }, Error>> {
	const res = await client.integrations.m365.connect.$post({ json: { tenant_id, ms_tenant } })
	return to_result<{ ms_tenant_id: string }>(res, t('m365.connectFailed'))
}

export async function preview_terra(file: File): Promise<Result<TerraPreview[], Error>> {
	const res = await client.integrations.terra.preview.$post({
		form: { file, modified: String(file.lastModified) },
	})
	return to_result<TerraPreview[]>(res, t('api.uploadFailed', { name: file.name }))
}

export async function fetch_terra_last_import(): Promise<Result<TerraLastImport | null, Error>> {
	const res = await client.integrations.terra['last-import'].$get()
	return to_result<TerraLastImport | null>(res, t('terra.lastImportFailed'))
}
