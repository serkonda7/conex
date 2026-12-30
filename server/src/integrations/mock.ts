/**
 * Mock integration mode: providers serve data captured from the live system
 * instead of making any outbound request. Snapshots live outside the database
 * in `<data dir>/[integrations] mockDir/<provider>.json` and are validated on
 * load. Writes mutate an in-memory copy for the process lifetime only; the
 * captured file is never touched.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Result } from 'better-result'
import {
	EmployeeSalutationSchema,
	type ExternalDeviceJson,
	type ExternalEmployeeJson,
	type ExternalTenantJson,
	formatValibotIssues,
	type IntegrationCapabilities,
	IntegrationProviderSchema,
	type IntegrationProvider as ProviderId,
	type TicketCommentCreated,
	type TicketCommentJson,
	type TicketCreated,
	type TicketFileJson,
} from 'shared/src/schemas'
import * as v from 'valibot'
import { getConfig, isMockMode } from '../config'
import { get_server_root, resolveInDataDir } from '../util/server_root'
import { nowSeconds } from '../util/time'
import { providerDefinition } from './registry'
import type { IntegrationSecrets } from './secrets'
import type {
	DeviceInput,
	DeviceUpdate,
	EmployeeInput,
	EmployeeUpdate,
	ExternalDirectory,
	ExternalOpenTicket,
	ExternalTag,
	ExternalTicket,
	ExternalTicketDetail,
	ExternalTicketRecord,
	IntegrationConfig,
	IntegrationProvider,
	TicketCommentInput,
	TicketInput,
} from './types'

// Typed against the shared records so the snapshot schema cannot drift from them.
const ExternalTenantSchema: v.GenericSchema<unknown, ExternalTenantJson> = v.object({
	external_id: v.string(),
	display_id: v.nullable(v.string()),
	name: v.string(),
	active: v.boolean(),
	private: v.boolean(),
	headquarter_id: v.nullable(v.string()),
	domains: v.optional(v.array(v.string())),
})

const ExternalEmployeeSchema: v.GenericSchema<unknown, ExternalEmployeeJson> = v.object({
	external_id: v.string(),
	external_tenant_id: v.nullable(v.string()),
	external_tenant_ids: v.array(v.string()),
	name: v.string(),
	first_name: v.nullable(v.string()),
	last_name: v.string(),
	salutation: v.nullable(EmployeeSalutationSchema),
	title: v.nullable(v.string()),
	email: v.nullable(v.string()),
	phone: v.nullable(v.string()),
	mobile: v.nullable(v.string()),
	active: v.boolean(),
})

const ExternalDeviceSchema: v.GenericSchema<unknown, ExternalDeviceJson> = v.object({
	external_id: v.string(),
	external_tenant_id: v.string(),
	kind: v.string(),
	name: v.string(),
	serial: v.nullable(v.string()),
	manufacturer: v.nullable(v.string()),
	model: v.nullable(v.string()),
	macs: v.array(v.string()),
	ips: v.array(v.string()),
	port_enabled: v.optional(v.record(v.string(), v.boolean())),
	port_last_seen: v.optional(v.record(v.string(), v.number())),
	ports_up: v.optional(v.array(v.number())),
	uplink_ports: v.optional(v.array(v.number())),
	port_client_counts: v.optional(v.record(v.string(), v.number())),
	port_neighbors: v.optional(
		v.record(
			v.string(),
			v.object({
				mac: v.string(),
				port: v.nullable(v.number()),
				name: v.nullable(v.string()),
			}),
		),
	),
	active: v.boolean(),
})

/**
 * Normalized ticket without the locally resolved priority (see `ExternalTicket`);
 * done tickets of a snapshot have `closed_at`.
 */
const ExternalTicketSchema: v.GenericSchema<unknown, MockTicket> = v.object({
	id: v.number(),
	title: v.string(),
	status: v.nullable(v.string()),
	created_at: v.nullable(v.number()),
	modified_at: v.nullable(v.number()),
	tags: v.array(v.string()),
	external_device_id: v.optional(v.nullable(v.string())),
	external_employee_id: v.optional(v.nullable(v.string())),
	type: v.optional(v.nullable(v.string())),
	closed_at: v.optional(v.nullable(v.number())),
})

type MockTicket = ExternalTicket &
	Partial<ExternalOpenTicket> & { type?: string | null; closed_at?: number | null }

const ExternalTagSchema: v.GenericSchema<unknown, ExternalTag> = v.object({
	external_id: v.string(),
	name: v.string(),
})

const ExternalDirectorySchema = v.object({
	tenants: v.array(ExternalTenantSchema),
	employees: v.array(ExternalEmployeeSchema),
})

/** Shape of one `<mockDir>/<provider>.json` file. */
export const SnapshotSchema = v.object({
	version: v.literal(1),
	provider: IntegrationProviderSchema,
	captured_at: v.string(),
	directory: ExternalDirectorySchema,
	devices: v.record(v.string(), v.array(ExternalDeviceSchema)),
	tickets: v.optional(v.record(v.string(), v.array(ExternalTicketSchema))),
	tags: v.optional(v.array(ExternalTagSchema)),
})

export type Snapshot = v.InferOutput<typeof SnapshotSchema>

interface MockTicketBody {
	content: string
	files: { file: File; created_at: number }[]
	comments: TicketCommentJson[]
}

/** One loaded snapshot plus the counters of its in-memory writes. */
interface MockState {
	snapshot: Snapshot
	nextTicketId: number
	/** Description, files and comments added in this process (snapshots have none). */
	ticketBodies: Map<number, MockTicketBody>
	nextDevice: number
	nextEmployee: number
}

/** Loaded snapshots, kept for the process lifetime so UI writes stay visible. */
const states = new Map<ProviderId, MockState>()

const PROVIDER_LABELS: Record<ProviderId, string> = {
	tanss: 'TANSS',
	octoja: 'Octoja',
	unifi: 'UniFi',
	m365: 'Microsoft 365',
}

/** Absolute path of the snapshot directory; `override` is for the capture script. */
export function mockDirPath(serverRoot: string, override?: string): string {
	return resolveInDataDir(serverRoot, override ?? getConfig().integrations.mockDir)
}

function snapshotPath(provider: ProviderId): Result<string, Error> {
	const root = get_server_root()
	if (Result.isError(root)) {
		return root
	}
	return Result.ok(path.join(mockDirPath(root.value), `${provider}.json`))
}

/** Loads and validates a snapshot once, then returns the mutable in-memory copy. */
function loadSnapshot(provider: ProviderId): Result<MockState, Error> {
	const existing = states.get(provider)
	if (existing) {
		return Result.ok(existing)
	}
	const filePath = snapshotPath(provider)
	if (Result.isError(filePath)) {
		return filePath
	}
	const label = PROVIDER_LABELS[provider]
	if (!fs.existsSync(filePath.value)) {
		return Result.err(
			new Error(
				`No mock data for ${label}: ${filePath.value} missing (run bun run integrations:snapshot on a live instance)`,
			),
		)
	}
	const json = Result.try({
		try: (): unknown => JSON.parse(fs.readFileSync(filePath.value, 'utf8')) as unknown,
		catch: (): Error =>
			new Error(`Mock data for ${label} at ${filePath.value} is not valid JSON`),
	})
	if (Result.isError(json)) {
		return json
	}
	const parsed = v.safeParse(SnapshotSchema, json.value)
	if (!parsed.success) {
		return Result.err(
			new Error(
				`Invalid mock data for ${label} at ${filePath.value}: ${formatValibotIssues(parsed.issues)}`,
			),
		)
	}
	if (parsed.output.provider !== provider) {
		return Result.err(
			new Error(
				`Mock data for ${label} at ${filePath.value} is for provider ${parsed.output.provider}`,
			),
		)
	}
	const snapshot: Snapshot = structuredClone(parsed.output)
	let maxTicketId = 0
	for (const list of Object.values(snapshot.tickets ?? {})) {
		for (const ticket of list) {
			maxTicketId = Math.max(maxTicketId, ticket.id)
		}
	}
	const state: MockState = {
		snapshot,
		nextTicketId: maxTicketId + 1,
		ticketBodies: new Map(),
		nextDevice: 1,
		nextEmployee: 1,
	}
	states.set(provider, state)
	return Result.ok(state)
}

/**
 * Creates a provider that only reads the snapshot and keeps writes in memory.
 * Optional methods are exposed only where the real definition declares the
 * capability, so routes gate features exactly as they do in live mode.
 */
export function mockProvider(provider: ProviderId): IntegrationProvider {
	const capabilities: IntegrationCapabilities = providerDefinition(provider).capabilities
	const instance: IntegrationProvider = {
		id: provider,
		verify: async (): Promise<Result<void, Error>> =>
			loadSnapshot(provider).map(() => undefined),
		listTenants: async (_modifiedSince?: number): Promise<Result<ExternalDirectory, Error>> =>
			loadSnapshot(provider).map((state) => state.snapshot.directory),
		fetchDevices: async (
			externalTenantId: string,
		): Promise<Result<ExternalDeviceJson[], Error>> =>
			loadSnapshot(provider).map((state) => state.snapshot.devices[externalTenantId] ?? []),
	}
	if (capabilities.tickets) {
		instance.listTickets = async (
			externalTenantId: string,
		): Promise<Result<ExternalOpenTicket[], Error>> =>
			loadSnapshot(provider).map((state) =>
				(state.snapshot.tickets?.[externalTenantId] ?? [])
					.filter((ticket) => !ticket.closed_at)
					.map(({ type: _type, closed_at: _closed, ...ticket }) => ({
						...ticket,
						external_device_id: ticket.external_device_id ?? null,
						external_employee_id: ticket.external_employee_id ?? null,
					})),
			)
		instance.listTicketHistory = async (
			externalTenantId: string,
		): Promise<Result<ExternalTicketRecord[], Error>> =>
			loadSnapshot(provider).map((state) =>
				(state.snapshot.tickets?.[externalTenantId] ?? []).map((ticket) => ({
					...ticket,
					type: ticket.type ?? null,
					closed_at: ticket.closed_at ?? null,
				})),
			)
		instance.listTags = async (): Promise<Result<ExternalTag[], Error>> =>
			loadSnapshot(provider).map((state) => state.snapshot.tags ?? [])
		instance.createTicket = async (input: TicketInput): Promise<Result<TicketCreated, Error>> =>
			loadSnapshot(provider).map((state) => {
				const id = state.nextTicketId++
				const ticket: ExternalOpenTicket = {
					id,
					title: input.title,
					status: null,
					created_at: nowSeconds(),
					modified_at: nowSeconds(),
					// A priority label is a ticket tag; `withPriorities` resolves it locally.
					tags: input.priority === undefined ? [] : [input.priority],
					external_device_id: input.externalDeviceId ?? null,
					external_employee_id: input.externalEmployeeId ?? null,
				}
				const tickets = state.snapshot.tickets ?? {}
				tickets[input.externalTenantId] = [
					...(tickets[input.externalTenantId] ?? []),
					ticket,
				]
				state.snapshot.tickets = tickets
				state.ticketBodies.set(id, {
					content: input.content,
					files: (input.files ?? []).map((file) => ({ file, created_at: nowSeconds() })),
					comments: [],
				})
				return { id, warnings: [] }
			})
		instance.getTicket = async (
			ticketId: number,
		): Promise<Result<ExternalTicketDetail, Error>> => {
			const state = loadSnapshot(provider)
			if (Result.isError(state)) {
				return state
			}
			for (const [tenant, list] of Object.entries(state.value.snapshot.tickets ?? {})) {
				const ticket = list.find((row) => row.id === ticketId)
				if (ticket) {
					const body = state.value.ticketBodies.get(ticketId)
					return Result.ok({
						...ticket,
						external_device_id: ticket.external_device_id ?? null,
						external_employee_id: ticket.external_employee_id ?? null,
						external_tenant_id: tenant,
						content: body?.content || null,
						remitter: null,
						assignment: null,
						files: (body?.files ?? []).map(
							({ file, created_at }, index): TicketFileJson => ({
								id: index + 1,
								kind: 'document',
								name: file.name,
								mime_type: file.type || null,
								description: null,
								created_at,
							}),
						),
						comments: body?.comments ?? [],
					})
				}
			}
			return Result.err(new Error(`Ticket ${ticketId} does not exist`))
		}
		instance.commentTicket = async (
			ticketId: number,
			input: TicketCommentInput,
		): Promise<Result<TicketCommentCreated, Error>> =>
			loadSnapshot(provider).map((state) => {
				const now = nowSeconds()
				const body = state.ticketBodies.get(ticketId) ?? {
					content: '',
					files: [],
					comments: [],
				}
				state.ticketBodies.set(ticketId, {
					content: body.content,
					files: [
						...body.files,
						...input.files.map((file) => ({ file, created_at: now })),
					],
					comments:
						input.content === ''
							? body.comments
							: [
									...body.comments,
									{
										id: body.comments.length + 1,
										author: input.author,
										title: null,
										content: input.content,
										internal: false,
										created_at: now,
									},
								],
				})
				for (const list of Object.values(state.snapshot.tickets ?? {})) {
					for (const ticket of list) {
						if (ticket.id === ticketId) {
							ticket.modified_at = now
						}
					}
				}
				return { warnings: [] }
			})
		instance.downloadTicketFile = async (
			ticketId: number,
			file: TicketFileJson,
		): Promise<Result<Blob, Error>> =>
			loadSnapshot(provider).andThen((state) => {
				const content = state.ticketBodies.get(ticketId)?.files[file.id - 1]?.file
				return content
					? Result.ok(content)
					: Result.err(new Error(`File ${file.id} of ticket ${ticketId} does not exist`))
			})
	}
	if (capabilities.device_push.length > 0 || capabilities.deactivate_device) {
		instance.updateDevice = async (
			externalId: string,
			changes: DeviceUpdate,
		): Promise<Result<ExternalDeviceJson, Error>> => {
			const state = loadSnapshot(provider)
			if (Result.isError(state)) {
				return state
			}
			for (const list of Object.values(state.value.snapshot.devices)) {
				const device = list.find(
					(row: ExternalDeviceJson) => row.external_id === externalId,
				)
				if (device) {
					if (changes.name !== undefined) {
						device.name = changes.name
					}
					if (changes.manufacturer !== undefined) {
						device.manufacturer = changes.manufacturer
					}
					if (changes.model !== undefined) {
						device.model = changes.model
					}
					if (changes.active !== undefined) {
						device.active = changes.active
					}
					return Result.ok(device)
				}
			}
			return Result.err(new Error(`Mock device ${externalId} not found`))
		}
	}
	if (provider === 'unifi') {
		instance.setPortEnabled = async (
			externalId: string,
			port: number,
			enabled: boolean,
		): Promise<Result<void, Error>> => {
			const state = loadSnapshot(provider)
			if (Result.isError(state)) {
				return state
			}
			for (const list of Object.values(state.value.snapshot.devices)) {
				const device = list.find(
					(row: ExternalDeviceJson) => row.external_id === externalId,
				)
				if (device?.port_enabled?.[port] !== undefined) {
					device.port_enabled[port] = enabled
					return Result.ok(undefined)
				}
			}
			return Result.err(new Error(`Mock port ${port} of ${externalId} not found`))
		}
	}
	if (capabilities.push) {
		instance.updateEmployee = async (
			externalId: string,
			changes: EmployeeUpdate,
		): Promise<Result<void, Error>> => {
			const state = loadSnapshot(provider)
			if (Result.isError(state)) {
				return state
			}
			const employee = state.value.snapshot.directory.employees.find(
				(row) => row.external_id === externalId,
			)
			if (!employee) {
				return Result.err(new Error(`Mock employee ${externalId} not found`))
			}
			if (changes.first_name !== undefined) {
				employee.first_name = changes.first_name
			}
			if (changes.last_name !== undefined) {
				employee.last_name = changes.last_name
			}
			if (changes.email !== undefined) {
				employee.email = changes.email
			}
			if (changes.phone !== undefined) {
				employee.phone = changes.phone
			}
			if (changes.mobile !== undefined) {
				employee.mobile = changes.mobile
			}
			if (changes.active !== undefined) {
				employee.active = changes.active
			}
			const added = changes.add_external_tenant_id
			if (added !== undefined && !employee.external_tenant_ids.includes(added)) {
				employee.external_tenant_ids = [...employee.external_tenant_ids, added]
				employee.external_tenant_id ??= added
			}
			// Same derivation as `updateExternalEmployee`, so the next sync keeps the name.
			employee.name = [employee.first_name, employee.last_name]
				.filter((part) => part !== null)
				.join(' ')
			return Result.ok(undefined)
		}
	}
	if (capabilities.create_employee) {
		instance.createEmployee = async (
			input: EmployeeInput,
		): Promise<Result<ExternalEmployeeJson, Error>> =>
			loadSnapshot(provider).map((state) => {
				const employee: ExternalEmployeeJson = {
					external_id: `mock-${state.nextEmployee++}`,
					external_tenant_id: input.externalTenantId,
					external_tenant_ids: [input.externalTenantId],
					name: [input.first_name, input.last_name].filter((p) => p !== null).join(' '),
					first_name: input.first_name,
					last_name: input.last_name,
					salutation: null,
					title: null,
					email: input.email,
					phone: input.phone,
					mobile: input.mobile,
					active: input.active,
				}
				state.snapshot.directory.employees.push(employee)
				return employee
			})
	}
	if (capabilities.create_device) {
		instance.createDevice = async (
			input: DeviceInput,
		): Promise<Result<ExternalDeviceJson, Error>> =>
			loadSnapshot(provider).map((state) => {
				// Type-prefixed like real ids (`pc:123`), so code splitting them keeps working.
				const device: ExternalDeviceJson = {
					external_id: `pc:mock-${state.nextDevice++}`,
					external_tenant_id: input.externalTenantId,
					kind: input.kind,
					name: input.name,
					serial: input.serial,
					manufacturer: input.manufacturer,
					model: input.model,
					macs: [],
					ips: [],
					active: input.active,
				}
				const devices = state.snapshot.devices[input.externalTenantId] ?? []
				state.snapshot.devices[input.externalTenantId] = [...devices, device]
				return device
			})
	}
	return instance
}

/**
 * The single place where a provider instance is built: `mock` mode returns the
 * snapshot-backed provider without needing any credentials, live/offline use
 * the real definition (offline is stopped at each network choke point).
 */
export function buildProvider(
	provider: ProviderId,
	config: IntegrationConfig,
	secrets: IntegrationSecrets,
): Result<IntegrationProvider, Error> {
	if (isMockMode()) {
		return Result.ok(mockProvider(provider))
	}
	return providerDefinition(provider).build(config, secrets)
}
