import type { Result } from 'better-result'
import type {
	EmployeePushField,
	ExternalDeviceJson,
	ExternalEmployeeJson,
	ExternalPushField,
	ExternalTenantJson,
	ExternalTicketJson,
	IntegrationCapabilities,
	IntegrationProvider as ProviderId,
	TicketCommentCreated,
	TicketCreated,
	TicketDetailJson,
	TicketFileJson,
} from 'shared/src/schemas'
import type { IntegrationSecrets } from './secrets'

export type { TicketCommentCreated, TicketCreated, TicketWarning } from 'shared/src/schemas'
export type {
	ExternalDeviceJson as ExternalDevice,
	ExternalEmployeeJson as ExternalEmployee,
	ExternalTenantJson as ExternalTenant,
}

/** Ticket as fetched from the external system; the priority is resolved locally. */
export type ExternalTicket = Omit<ExternalTicketJson, 'priority'>

/** Open ticket with the external ids of its device and contact person. */
export type ExternalOpenTicket = ExternalTicket & {
	external_device_id: string | null
	external_employee_id: string | null
}

/** A ticket of any state; `closed_at` is null while it is open. */
export type ExternalTicketRecord = ExternalTicket & {
	type: string | null
	closed_at: number | null
}

/**
 * One ticket with its customer-visible files and all comments, internal ones
 * marked; `external_tenant_id` is its company.
 */
export type ExternalTicketDetail = ExternalOpenTicket &
	Pick<TicketDetailJson, 'content' | 'remitter' | 'assignment' | 'files' | 'comments'> & {
		external_tenant_id: string
	}

/**
 * One external system mapped onto normalized records, so linking, matching
 * and the consistency report are written once for every provider.
 * Methods return `Result`; HTTP/auth failures never throw.
 */
export interface IntegrationProvider {
	id: ProviderId
	/** Logs in with every stored credential; used before saving. */
	verify(): Promise<Result<void, Error>>
	/**
	 * Tenants plus their employees. With `modifiedSince` (only passed when the
	 * definition is `incremental`) only records changed since then (both lists
	 * come from one call in TANSS); providers without a delta (Octoja, UniFi,
	 * M365) ignore it. Employees are empty when the external system has none.
	 */
	listTenants(modifiedSince?: number): Promise<Result<ExternalDirectory, Error>>
	fetchDevices(externalTenantId: string): Promise<Result<ExternalDeviceJson[], Error>>
	/**
	 * Opens a ticket and returns its external id plus the parts (priority,
	 * files) that failed after it was created; absent without a ticket system.
	 */
	createTicket?(input: TicketInput): Promise<Result<TicketCreated, Error>>
	/** Open tickets of one external tenant; absent without a ticket system. */
	listTickets?(externalTenantId: string): Promise<Result<ExternalOpenTicket[], Error>>
	/** All tickets of one external tenant, done ones included; absent without a ticket system. */
	listTicketHistory?(externalTenantId: string): Promise<Result<ExternalTicketRecord[], Error>>
	/**
	 * One ticket of any company, open or closed, without internal files; the caller
	 * checks `external_tenant_id` and who may see internal comments. Absent without a ticket system.
	 */
	getTicket?(ticketId: number): Promise<Result<ExternalTicketDetail, Error>>
	/** Adds a customer-visible comment and files to a ticket; absent without a ticket system. */
	commentTicket?(
		ticketId: number,
		input: TicketCommentInput,
	): Promise<Result<TicketCommentCreated, Error>>
	/** Content of one file listed by `getTicket`; absent without a ticket system. */
	downloadTicketFile?(ticketId: number, file: TicketFileJson): Promise<Result<Blob, Error>>
	/** Tags that tickets can carry (priorities map to them by label); absent without tags. */
	listTags?(): Promise<Result<ExternalTag[], Error>>
	/** Creates a device and returns it as fetched by a sync; absent when unsupported. */
	createDevice?(input: DeviceInput): Promise<Result<ExternalDeviceJson, Error>>
	/**
	 * Overwrites fields of a device (only those the definition's
	 * capabilities allow) and returns it as fetched by a sync; absent when
	 * unsupported. `externalTenantId` is the device's tenant in the snapshot.
	 */
	updateDevice?(
		externalId: string,
		changes: DeviceUpdate,
		externalTenantId: string,
	): Promise<Result<ExternalDeviceJson, Error>>
	/**
	 * Enables or disables one switch port (one-based number) of a device;
	 * absent when unsupported. `externalTenantId` as for `updateDevice`.
	 */
	setPortEnabled?(
		externalId: string,
		port: number,
		enabled: boolean,
		externalTenantId: string,
	): Promise<Result<void, Error>>
	/** Creates an employee and returns it as fetched by a sync; absent when unsupported. */
	createEmployee?(input: EmployeeInput): Promise<Result<ExternalEmployeeJson, Error>>
	/** Overwrites fields of an employee; absent when unsupported. */
	updateEmployee?(externalId: string, changes: EmployeeUpdate): Promise<Result<void, Error>>
}

/** Plain (non-secret) configuration of an integration row. */
export interface IntegrationConfig {
	base_url: string | null
	username: string | null
	settings: Record<string, unknown>
}

/**
 * Static description of one provider: what it supports and how its stored
 * configuration becomes an {@link IntegrationProvider}. The optional
 * provider methods must agree with `capabilities` (routes check both).
 */
export interface ProviderDefinition<P extends ProviderId = ProviderId> {
	id: P
	capabilities: IntegrationCapabilities
	/**
	 * `listTenants(modifiedSince)` returns only changes, merged into the
	 * snapshot; otherwise every sync replaces the tenant and employee snapshot.
	 */
	incremental: boolean
	/** Name of each secret field in "… is required" errors. */
	secretLabels: Record<keyof IntegrationSecrets<P>, string>
	/**
	 * Whether a conex device is expected to exist in the external system;
	 * limits `device_missing_in_external` (UniFi only knows Ubiquiti
	 * hardware). Absent: every device is.
	 */
	coversDevice?(device: { manufacturer: string }): boolean
	/**
	 * Removes provider-specific tables when the integration is deleted
	 * (runs inside the delete transaction).
	 */
	deleteData?(): Promise<void>
	/**
	 * Page of a linked external tenant in the provider's web UI, from the
	 * integration's base URL (no trailing slash) and its snapshot (null when
	 * not at hand). Absent: no deep link.
	 */
	tenantUrl?(baseUrl: string, externalTenantId: string, tenant: ExternalTenantJson | null): string
	/** Page of a ticket in the provider's web UI; absent: no deep link. */
	ticketUrl?(baseUrl: string, ticketId: number): string
	/** Page of a linked external device in the provider's web UI; absent or null: no deep link. */
	deviceUrl?(baseUrl: string, externalId: string): string | null
	/** Remote desktop page of a linked external device in the provider's web UI; absent or null: none. */
	deviceRemoteUrl?(baseUrl: string, externalId: string): string | null
	/** Page of a linked external employee in the provider's web UI; absent or null: no deep link. */
	employeeUrl?(baseUrl: string, externalId: string): string | null
	/** Provider instance; fails when required configuration is missing. */
	build(
		config: IntegrationConfig,
		secrets: IntegrationSecrets<P>,
	): Result<IntegrationProvider, Error>
}

export interface ExternalDirectory {
	tenants: ExternalTenantJson[]
	/** Empty for providers without employees. */
	employees: ExternalEmployeeJson[]
}

/** Manufacturer is matched by name like on create. */
export type DeviceUpdate = Partial<Record<ExternalPushField, string>> & {
	/** Only with the `deactivate_device` capability. */
	active?: boolean
}

export type EmployeeUpdate = Partial<Record<EmployeePushField, string>> & {
	active?: boolean
	/** Assigns the employee to this external tenant as well. */
	add_external_tenant_id?: string
}

export interface DeviceInput {
	externalTenantId: string
	name: string
	serial: string | null
	/** Matched by name; omitted when the external system does not know it. */
	manufacturer: string | null
	model: string | null
	/** `server`: the built-in `server` role; else `pc`. */
	kind: 'pc' | 'server'
	active: boolean
}

export interface EmployeeInput {
	externalTenantId: string
	first_name: string | null
	last_name: string
	/** Primary conex entry of each kind. */
	email: string | null
	phone: string | null
	mobile: string | null
	active: boolean
}

export interface TicketInput {
	externalTenantId: string
	externalDeviceId?: string
	/** Contact person who reports the issue. */
	externalEmployeeId?: string
	title: string
	content: string
	/** Priority label (`P<rank> - <name>`), set as the tag of the same name. */
	priority?: string
	/** Attached after the ticket is created. */
	files?: File[]
}

/** Comment, files or both for an existing ticket. */
export interface TicketCommentInput {
	/** Name of the conex user; the external system records the integration's account. */
	author: string
	/** Empty adds the files alone. */
	content: string
	files: File[]
}

/** Ticket tag of the external system. */
export interface ExternalTag {
	external_id: string
	name: string
}
