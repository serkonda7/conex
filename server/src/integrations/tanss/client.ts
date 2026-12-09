/**
 * Thin `tanss-api` wrapper: every call returns a `Result`, nothing throws.
 *
 * Two credentials, two isolated client instances (never the shared
 * `client` singleton, so no auth state leaks between integrations):
 * - user API (`/api/v1/...`, PCs, peripheries and manufacturers): JWT from
 *   `POST /api/v1/login`, valid ~4 h with a 2 min idle timeout. A session
 *   logs in lazily and re-logs in once on 401.
 * - ERP API (`/api/erp/v1/...`, company list): the ERP role token.
 * Both are sent verbatim in the `apiToken` header (already `Bearer ...`).
 * The raw generated functions are used with each facade's `instance`, so
 * errors stay `{ data, error }` values instead of thrown exceptions.
 */

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Result } from 'better-result'
import {
	type Customer,
	type CustomerEmployee,
	type CustomersCombine,
	createErpClient,
	createTanssClient,
	type EmployeeCreate,
	TanssApiError as FacadeError,
	getApiV1EmployeesId,
	getApiV1EmployeesTechnicians,
	getApiV1Manufacturers,
	getApiV1PcsPcId,
	getApiV1PeripheriesPeripheryId,
	getApiV1Tags,
	getApiV1TicketsTicketId,
	getApiV1TicketsTicketIdDocuments,
	getApiV1TicketsTicketIdDocumentsDocumentId,
	getApiV1TicketsTicketIdScreenshots,
	getApiV1TicketsTicketIdScreenshotsImageId,
	type PutApiErpV1EmployeesIdData,
	postApiV1Login,
	postApiV1Pcs,
	postApiV1Peripheries,
	postApiV1TagsAssignment,
	postApiV1Tickets,
	postApiV1TicketsTicketIdUpload,
	putApiV1Pcs,
	putApiV1PcsPcId,
	putApiV1Peripheries,
	putApiV1PeripheriesPeripheryId,
	putApiV1SupportsList,
	putApiV1Tickets,
	type TicketList,
	type TnsEmployeeCompanyAssignmentSettingsValue,
	type TnsEmployeeSettingsUpdateResult,
	type TnsPeripheryWithIpGuarantee,
	type TnsPeripheryWithIpGuaranteeWritable,
	type TnsPersonalComputer,
	type TnsPersonalComputerWithDetails,
	type TnsPersonalComputerWithIpGuarantee,
	type TnsPlanningType,
	type TnsSupportList,
	type TnsTicketFile,
	type TnsTicketImage,
} from 'tanss-api'
import * as v from 'valibot'
import { ensureIntegrationsLive } from '../../config'

/** Login credentials of the TANSS user API plus the ERP API token. */
export interface TanssCredentials {
	base_url: string
	username: string
	password: string
	erp_token: string
}

/** Company row of the ERP customer list (raw TANSS field names). */
export interface TanssCompany {
	id: number
	name: string
	displayId: string | null
	active: boolean
	/** Private person, not a business customer. */
	private: boolean
	headquarterId: number | null
}

/** Employee (contact person) row of the ERP customer list. */
export interface TanssEmployee {
	id: number
	firstName: string | null
	lastName: string
	/** `Herr` → `mr`, `Frau …` → `ms`; null for any other salutation. */
	salutation: 'mr' | 'ms' | null
	title: string | null
	email: string | null
	phone: string | null
	mobile: string | null
	active: boolean
	/** Preferred company first, then the other assigned ones (deduplicated). */
	companyIds: number[]
}

/** Companies and their employees, as the ERP customer list returns them. */
export interface TanssCustomers {
	companies: TanssCompany[]
	employees: TanssEmployee[]
}

export type TanssEmployeeUpdate = PutApiErpV1EmployeesIdData['body']

export type TanssEmployeeCreate = EmployeeCreate

export type TanssPc = TnsPersonalComputerWithDetails

export type TanssPeriphery = TnsPeripheryWithIpGuarantee

/** Open ticket with its status name resolved from the linked entities. */
export interface TanssTicket {
	ticket: TicketList
	statusName: string | null
}

/** One ticket with the names `meta.linkedEntities` resolves for it. */
export interface TanssTicketDetail extends TanssTicket {
	/** Employee id → name (remitter). */
	employeeNames: Map<number, string>
}

/** Ticket file metadata; images are the ticket's screenshots. */
export type TanssTicketFile = Omit<TnsTicketFile & TnsTicketImage, 'image'>

/** Technician of the own company (planning resource). */
export interface TanssTechnician {
	id: number
	name: string
	/** Employee email; suggested as the Outlook mailbox. */
	email: string | null
}

/** Appointments with the names `meta.linkedEntities` resolves for them. */
export interface TanssAppointments {
	supports: TnsSupportList[]
	ticketTitles: Map<number, string>
	companyNames: Map<number, string>
}

/** Raised for HTTP failures; `status` 401/403 means bad credentials. */
class TanssApiError extends Error {
	constructor(
		message: string,
		readonly status: number | null,
	) {
		super(message)
		this.name = 'TanssApiError'
	}
}

interface HeyApiResult {
	data?: unknown
	error?: unknown
	response?: Response
}

const LoginResponseSchema = v.object({
	content: v.object({ apiKey: v.pipe(v.string(), v.minLength(1)) }),
})

const TicketResponseSchema = v.object({
	content: v.object({ id: v.pipe(v.number(), v.integer()) }),
})

/** Single PC/server or periphery response. */
const DeviceResponseSchema = v.object({
	content: v.looseObject({ id: v.pipe(v.number(), v.integer()) }),
})

/** TANSS link types (`linkTypeId` of tickets and assignments). */
export const PC_LINK_TYPE = 1
export const PERIPHERY_LINK_TYPE = 3
const TICKET_LINK_TYPE = 11

export interface TanssTicketInput {
	companyId: number
	/** Device (PC/server or periphery) the ticket is about. */
	link?: { typeId: number; id: number }
	/** TANSS employee (contact person) who reports the issue. */
	remitterId?: number
	title: string
	content: string
}

/** Single ticket (user API). */
const TicketDetailResponseSchema = v.object({
	content: v.looseObject({ id: v.pipe(v.number(), v.integer()) }),
})

/** One-time download link of a ticket file (valid 15 minutes). */
const FilePassResponseSchema = v.object({
	content: v.object({ url: v.pipe(v.string(), v.minLength(1)) }),
})

/** Single ticket (user API); only the title is read. */
const TicketTitleResponseSchema = v.object({
	content: v.optional(v.nullable(v.looseObject({ title: v.optional(v.unknown()) }))),
})

/** Single company (ERP API); only the address is read. */
const CompanyAddressResponseSchema = v.object({
	content: v.optional(
		v.nullable(
			v.looseObject({
				street: v.optional(v.unknown()),
				postcode: v.optional(v.unknown()),
				city: v.optional(v.unknown()),
			}),
		),
	),
})

/** Created employee (user API); only the id is read. */
const EmployeeCreatedResponseSchema = v.object({
	content: v.looseObject({ id: v.pipe(v.number(), v.integer()) }),
})

const EmployeeResponseSchema = v.object({
	content: v.optional(v.nullable(v.looseObject({ emailAddress: v.optional(v.unknown()) }))),
})

/**
 * The first appointment list of a process is dumped as-is (probe for field
 * names and recurring entries); the sync polls every few minutes, so later
 * ones are not.
 */
let appointmentsDumped = false

const ContentListSchema = v.object({ content: v.optional(v.nullable(v.array(v.unknown()))) })

const LinkedEntitiesSchema = v.object({
	meta: v.optional(
		v.nullable(
			v.object({ linkedEntities: v.optional(v.nullable(v.record(v.string(), v.unknown()))) }),
		),
	),
})

/**
 * Id → name of one `meta.linkedEntities` kind; TANSS sends either a list of
 * `{ id, name }` or an object keyed by id (values `{ name }` or the name).
 */
function linkedNames(data: unknown, kind: string): Map<number, string> {
	const names = new Map<number, string>()
	const parsed = v.safeParse(LinkedEntitiesSchema, data)
	const entities = parsed.success ? parsed.output.meta?.linkedEntities?.[kind] : undefined
	if (typeof entities !== 'object' || entities === null) {
		return names
	}
	const entries: [unknown, unknown][] = Array.isArray(entities)
		? entities.map((e: unknown) => [(e as { id?: unknown } | null)?.id, e])
		: Object.entries(entities)
	for (const [key, value] of entries) {
		const id = num(key)
		const name =
			typeof value === 'string' ? str(value) : str((value as { name?: unknown } | null)?.name)
		if (id !== null && name !== null) {
			names.set(id, name)
		}
	}
	return names
}

const DUMP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const DUMP_PRUNE_INTERVAL_MS = 60 * 60 * 1000
/** Misspelled default dump dir of earlier versions; pruned until it is empty. */
const LEGACY_DUMP_DIR = resolve('data/inegrations')

/** Hash and save time of the newest body saved per endpoint (this process). */
const lastDumps = new Map<string, { hash: string; savedAt: number }>()
let dumpsPrunedAt = 0

/**
 * Saves successful, unmodified API response bodies outside the database:
 * only when the body differs from the last one saved for the endpoint, and
 * files older than 7 days are deleted. Failures are logged, never returned,
 * so they cannot stop a sync.
 */
async function saveRawResponse(endpoint: string, payload: unknown): Promise<void> {
	const outputDir = resolve(process.env.CONEX_TANSS_DUMP_DIR ?? 'data/integrations')
	const body = `${JSON.stringify(payload) ?? 'null'}\n`
	const hash = createHash('sha256').update(body).digest('hex')
	const now = Date.now()
	if (now - dumpsPrunedAt >= DUMP_PRUNE_INTERVAL_MS) {
		dumpsPrunedAt = now
		await pruneRawResponses(outputDir, now - DUMP_RETENTION_MS)
		if (outputDir !== LEGACY_DUMP_DIR) {
			await pruneRawResponses(LEGACY_DUMP_DIR, now - DUMP_RETENTION_MS)
		}
	}
	if (lastDumps.get(endpoint)?.hash === hash) {
		return
	}
	const timestamp = new Date(now).toISOString().replaceAll(':', '-')
	const filename = `${timestamp}-${endpoint}-${randomUUID()}.json`
	const saved = await Result.tryPromise({
		try: async () => {
			await mkdir(outputDir, { recursive: true, mode: 0o700 })
			await writeFile(resolve(outputDir, filename), body, { encoding: 'utf8', mode: 0o600 })
		},
		catch: (e: unknown) => e,
	})
	if (Result.isError(saved)) {
		console.error(`Failed to save TANSS ${endpoint} response:`, saved.error)
		return
	}
	lastDumps.set(endpoint, { hash, savedAt: now })
}

/**
 * Deletes saved responses last modified before `cutoff`; endpoints whose last
 * save is that old are forgotten, so their next body is saved again.
 */
async function pruneRawResponses(outputDir: string, cutoff: number): Promise<void> {
	for (const [endpoint, last] of lastDumps) {
		if (last.savedAt < cutoff) {
			lastDumps.delete(endpoint)
		}
	}
	const pruned = await Result.tryPromise({
		try: async () => {
			const names = await readdir(outputDir).catch((e: NodeJS.ErrnoException) => {
				if (e.code === 'ENOENT') {
					return []
				}
				throw e
			})
			for (const name of names) {
				if (!name.endsWith('.json')) {
					continue
				}
				const path = resolve(outputDir, name)
				if ((await stat(path)).mtimeMs < cutoff) {
					await unlink(path)
				}
			}
		},
		catch: (e: unknown) => e,
	})
	if (Result.isError(pruned)) {
		console.error('Failed to delete old TANSS responses:', pruned.error)
	}
}

/** TANSS answers errors as `{ error: { text } }` or `{ meta: { text } }`. */
function errorText(error: unknown): string | null {
	if (typeof error !== 'object' || error === null) {
		return typeof error === 'string' && error !== '' ? error : null
	}
	const record = error as Record<string, unknown>
	for (const key of ['error', 'meta']) {
		const nested = record[key]
		if (typeof nested === 'object' && nested !== null) {
			const text = (nested as Record<string, unknown>).text
			if (typeof text === 'string' && text !== '') {
				return text
			}
		}
	}
	return typeof record.message === 'string' ? record.message : null
}

async function call(
	what: string,
	run: () => Promise<HeyApiResult>,
): Promise<Result<unknown, Error>> {
	const live = ensureIntegrationsLive('TANSS')
	if (Result.isError(live)) {
		return live
	}
	const res = await Result.tryPromise({
		try: run,
		// Facade methods (ERP client) throw instead of returning `error`.
		catch: (e: unknown) =>
			new TanssApiError(
				`TANSS ${what} failed: ${e instanceof Error ? e.message : String(e)}`,
				e instanceof FacadeError ? (e.status ?? null) : null,
			),
	})
	if (Result.isError(res)) {
		return res
	}
	const { data, error, response } = res.value
	const status = response?.status ?? null
	if (error !== undefined || (status !== null && status >= 400)) {
		const detail = errorText(error) ?? (status !== null ? `HTTP ${status}` : 'no response')
		return Result.err(new TanssApiError(`TANSS ${what} failed: ${detail}`, status))
	}
	return Result.ok(data)
}

/** Logs in a TANSS user and returns the `Bearer ...` API key. */
async function tanssLogin(
	baseUrl: string,
	username: string,
	password: string,
): Promise<Result<string, Error>> {
	const client = createTanssClient({ baseUrl, token: '' }).instance
	const res = await call('login', () => postApiV1Login({ client, body: { username, password } }))
	if (Result.isError(res)) {
		return res
	}
	const parsed = v.safeParse(LoginResponseSchema, res.value)
	if (!parsed.success) {
		// Accounts with two-factor auth answer without an API key until a
		// token is supplied; unattended syncs cannot do that.
		return Result.err(
			new TanssApiError(
				'TANSS login returned no API key (two-factor auth enabled for this user?)',
				null,
			),
		)
	}
	return Result.ok(parsed.output.content.apiKey)
}

function str(value: unknown): string | null {
	if (typeof value === 'string') {
		return value.trim() === '' ? null : value.trim()
	}
	if (typeof value === 'number') {
		return String(value)
	}
	return null
}

function num(value: unknown): number | null {
	if (typeof value === 'number' && Number.isInteger(value)) {
		return value
	}
	if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
		return Number(value.trim())
	}
	return null
}

/** Customer category that marks suppliers; they are never tenants. */
const SUPPLIER_CATEGORY = 'Lieferant'

/** `categories: [{ id, name, section }]` contains the supplier category. */
function isSupplier(categories: unknown): boolean {
	return (
		Array.isArray(categories) &&
		categories.some(
			(c: unknown) =>
				typeof c === 'object' &&
				c !== null &&
				str((c as { name?: unknown }).name) === SUPPLIER_CATEGORY,
		)
	)
}

/** Rows without id or name are skipped, as are suppliers (see `isSupplier`). */
function toCompany(raw: Customer): TanssCompany | null {
	const id = num(raw.id)
	const name = str(raw.name)
	if (id === null || name === null || isSupplier(raw.categories)) {
		return null
	}
	return {
		id,
		name,
		displayId: str(raw.customer_number),
		active: raw.active !== false,
		private: raw.private === true,
		headquarterId: num(raw.headquarters),
	}
}

/** `Herr` → `mr`, `Frau` / `Frau Dr.` → `ms`, anything else unknown. */
function salutationOf(raw: unknown): 'mr' | 'ms' | null {
	const word = str(raw)?.split(/\s+/)[0]?.toLowerCase()
	return word === 'herr' || word === 'mr' ? 'mr' : word === 'frau' || word === 'ms' ? 'ms' : null
}

/**
 * Rows without id or any name are skipped. `name` is the last name in
 * TANSS and stands in for a missing `last_name`; a first name alone becomes
 * the last name. Company id 0 means "no preferred company".
 */
function toEmployee(raw: CustomerEmployee): TanssEmployee | null {
	const id = num(raw.id)
	let firstName = str(raw.first_name)
	let lastName = str(raw.last_name) ?? str(raw.name)
	if (lastName === null) {
		lastName = firstName
		firstName = null
	}
	if (id === null || lastName === null) {
		return null
	}
	const companyIds: number[] = []
	for (const candidate of [
		raw.preferred_customer?.id,
		...(raw.assigned_to_customers ?? []).map((c) => c.id),
	]) {
		const companyId = num(candidate)
		if (companyId !== null && companyId !== 0 && !companyIds.includes(companyId)) {
			companyIds.push(companyId)
		}
	}
	return {
		id,
		firstName,
		lastName,
		salutation: salutationOf(raw.salutation),
		title: str(raw.function),
		email: str(raw.email),
		phone: str(raw.phone_number_1) ?? str(raw.phone_number_2),
		mobile: str(raw.mobile_number_1) ?? str(raw.mobile_number_2),
		active: raw.active !== false,
		companyIds,
	}
}

/** `id` → `name` of a list response (manufacturers, tags). */
function idNames(data: unknown): Map<number, string> {
	const names = new Map<number, string>()
	for (const raw of listContent(data)) {
		const row = raw as { id?: unknown; name?: unknown }
		const id = num(row.id)
		const name = str(row.name)
		if (id !== null && name !== null) {
			names.set(id, name)
		}
	}
	return names
}

function listContent(data: unknown): unknown[] {
	if (Array.isArray(data)) {
		return data
	}
	const parsed = v.safeParse(ContentListSchema, data)
	return parsed.success ? (parsed.output.content ?? []) : []
}

/** One authenticated TANSS connection (one sync run or one check). */
export class TanssSession {
	private apiKey: string | null = null
	private readonly erp: ReturnType<typeof createErpClient>
	private readonly tanss: ReturnType<typeof createTanssClient>

	constructor(private readonly creds: TanssCredentials) {
		this.erp = createErpClient({ baseUrl: creds.base_url, token: creds.erp_token })
		this.tanss = createTanssClient({ baseUrl: creds.base_url, token: '' })
	}

	async login(): Promise<Result<void, Error>> {
		const res = await tanssLogin(this.creds.base_url, this.creds.username, this.creds.password)
		if (Result.isError(res)) {
			return res
		}
		this.apiKey = res.value
		this.tanss.setToken(res.value)
		return Result.ok(undefined)
	}

	/** User-API call with lazy login and one re-login on 401. */
	private async userCall(
		what: string,
		run: (client: ReturnType<typeof createTanssClient>['instance']) => Promise<HeyApiResult>,
	): Promise<Result<unknown, Error>> {
		for (let attempt = 0; attempt < 2; attempt++) {
			if (this.apiKey === null) {
				const login = await this.login()
				if (Result.isError(login)) {
					return login
				}
			}
			const res = await call(what, () => run(this.tanss.instance))
			if (
				Result.isError(res) &&
				res.error instanceof TanssApiError &&
				res.error.status === 401 &&
				attempt === 0
			) {
				this.apiKey = null
				continue
			}
			return res
		}
		return Result.err(new TanssApiError(`TANSS ${what} failed: unauthorized`, 401))
	}

	/**
	 * All companies and employees on the first sync; changed ones on later
	 * syncs.
	 */
	async listCustomers(modifiedSince?: number): Promise<Result<TanssCustomers, Error>> {
		const res = await call('customer list', async () => ({
			data:
				modifiedSince === undefined
					? await this.erp.customers.listAll()
					: await this.erp.customers.listModified(modifiedSince),
		}))
		if (Result.isError(res)) {
			return res
		}
		await saveRawResponse(
			modifiedSince === undefined
				? 'customers-listAll'
				: `customers-listModified-${modifiedSince}`,
			res.value,
		)
		const data = res.value as CustomersCombine
		const companies: TanssCompany[] = []
		for (const raw of data.customers ?? []) {
			const company = toCompany(raw)
			if (company) {
				companies.push(company)
			}
		}
		const employees: TanssEmployee[] = []
		for (const raw of data.employees ?? []) {
			const employee = toEmployee(raw)
			if (employee) {
				employees.push(employee)
			}
		}
		return Result.ok({ companies, employees })
	}

	/** PCs and servers of exactly one company (branches are their own tenants). */
	async listPcs(companyId: number): Promise<Result<TanssPc[], Error>> {
		const res = await this.userCall('PC list', (client) =>
			putApiV1Pcs({
				client,
				body: {
					companyId,
					branches: 'COMPANY_ONLY',
					active: 'ACTIVE_AND_INACTIVE',
					servers: 'SERVERS_AND_PCS',
				},
			}),
		)
		if (Result.isError(res)) {
			return res
		}
		await saveRawResponse(`pcs-company-${companyId}`, res.value)
		return res.map((data) => listContent(data) as TanssPc[])
	}

	/** Peripheries of exactly one company (branches are their own tenants). */
	async listPeripheries(companyId: number): Promise<Result<TanssPeriphery[], Error>> {
		const res = await this.userCall('periphery list', (client) =>
			putApiV1Peripheries({
				client,
				body: { companyId, branches: 'COMPANY_ONLY', active: 'ACTIVE_AND_INACTIVE' },
			}),
		)
		if (Result.isError(res)) {
			return res
		}
		await saveRawResponse(`peripheries-company-${companyId}`, res.value)
		return res.map((data) => listContent(data) as TanssPeriphery[])
	}

	/** Manufacturer id → name. */
	async manufacturerNames(): Promise<Result<Map<number, string>, Error>> {
		const res = await this.userCall('manufacturer list', (client) =>
			getApiV1Manufacturers({ client }),
		)
		if (Result.isError(res)) {
			return res
		}
		await saveRawResponse('manufacturers', res.value)
		return res.map(idNames)
	}

	/** Tag id → name. */
	async tagNames(): Promise<Result<Map<number, string>, Error>> {
		const res = await this.userCall('tag list', (client) => getApiV1Tags({ client }))
		return res.map(idNames)
	}

	/** Adds a tag to a ticket. */
	async tagTicket(tagId: number, ticketId: number): Promise<Result<void, Error>> {
		const res = await this.userCall('ticket tag', (client) =>
			postApiV1TagsAssignment({
				client,
				body: { tagId, linkTypeId: TICKET_LINK_TYPE, linkId: ticketId },
			}),
		)
		return res.map(() => undefined)
	}

	/** Creates a ticket and returns its TANSS id. */
	async createTicket(input: TanssTicketInput): Promise<Result<number, Error>> {
		const res = await this.userCall('ticket create', (client) =>
			postApiV1Tickets({
				client,
				// Without a remitter tickets are opened by the integration user.
				query: { remitterCheck: false },
				body: {
					companyId: input.companyId,
					title: input.title,
					content: input.content,
					...(input.remitterId !== undefined ? { remitterId: input.remitterId } : {}),
					...(input.link !== undefined
						? { linkTypeId: input.link.typeId, linkId: input.link.id }
						: {}),
				},
			}),
		)
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(TicketResponseSchema, res.value)
		if (!parsed.success) {
			return Result.err(new TanssApiError('TANSS ticket create returned no ticket id', null))
		}
		return Result.ok(parsed.output.content.id)
	}

	/** Attaches files to a ticket. */
	async uploadTicketFiles(ticketId: number, files: File[]): Promise<Result<void, Error>> {
		const res = await this.userCall('ticket upload', (client) =>
			postApiV1TicketsTicketIdUpload({ client, path: { ticketId }, body: { files } }),
		)
		return res.map(() => undefined)
	}

	/** Open tickets of exactly one company (TANSS skips done tickets by default). */
	async listOpenTickets(companyId: number): Promise<Result<TanssTicket[], Error>> {
		const res = await this.userCall('ticket list', (client) =>
			putApiV1Tickets({ client, body: { companies: [companyId] } }),
		)
		if (Result.isError(res)) {
			return res
		}
		await saveRawResponse(`tickets-company-${companyId}`, res.value)
		const states = linkedNames(res.value, 'ticketStates')
		return Result.ok(
			(listContent(res.value) as TicketList[]).map((ticket) => ({
				ticket,
				statusName:
					ticket.statusId !== undefined ? (states.get(ticket.statusId) ?? null) : null,
			})),
		)
	}

	/** One ticket of any company, open or closed. */
	async getTicket(ticketId: number): Promise<Result<TanssTicketDetail, Error>> {
		const res = await this.userCall('ticket fetch', (client) =>
			getApiV1TicketsTicketId({ client, path: { ticketId } }),
		)
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(TicketDetailResponseSchema, res.value)
		if (!parsed.success) {
			return Result.err(new TanssApiError(`TANSS ticket ${ticketId} not found`, 404))
		}
		const ticket = parsed.output.content as TicketList
		const states = linkedNames(res.value, 'ticketStates')
		return Result.ok({
			ticket,
			statusName:
				ticket.statusId !== undefined ? (states.get(ticket.statusId) ?? null) : null,
			employeeNames: linkedNames(res.value, 'employees'),
		})
	}

	/** Documents and images of a ticket, internal ones included. */
	async ticketFiles(
		ticketId: number,
	): Promise<Result<{ documents: TanssTicketFile[]; images: TanssTicketFile[] }, Error>> {
		const documents = await this.userCall('ticket documents', (client) =>
			getApiV1TicketsTicketIdDocuments({ client, path: { ticketId } }),
		)
		if (Result.isError(documents)) {
			return documents
		}
		const images = await this.userCall('ticket images', (client) =>
			getApiV1TicketsTicketIdScreenshots({ client, path: { ticketId } }),
		)
		if (Result.isError(images)) {
			return images
		}
		// The image list carries base64 data; only the metadata is kept.
		const meta = (raw: unknown): TanssTicketFile => {
			const { image: _image, ...rest } = raw as TnsTicketImage
			return rest
		}
		return Result.ok({
			documents: listContent(documents.value).map(meta),
			images: listContent(images.value).map(meta),
		})
	}

	/** Content of a ticket document or image, via its one-time download link. */
	async downloadTicketFile(
		ticketId: number,
		kind: 'document' | 'image',
		fileId: number,
	): Promise<Result<Blob, Error>> {
		const res = await this.userCall('ticket file link', (client) =>
			kind === 'document'
				? getApiV1TicketsTicketIdDocumentsDocumentId({
						client,
						path: { ticketId, documentId: fileId },
					})
				: getApiV1TicketsTicketIdScreenshotsImageId({
						client,
						path: { ticketId, imageId: fileId },
					}),
		)
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(FilePassResponseSchema, res.value)
		if (!parsed.success) {
			return Result.err(new TanssApiError('TANSS ticket file link missing', null))
		}
		const url = new URL(parsed.output.content.url, this.creds.base_url)
		const downloaded = await call('ticket file download', async () => {
			const response = await fetch(url)
			return response.ok
				? { data: await response.blob(), response }
				: { error: `HTTP ${response.status}`, response }
		})
		return downloaded.map((data) => data as Blob)
	}

	/** Technicians of the own company with their email (one detail call each). */
	async listTechnicians(): Promise<Result<TanssTechnician[], Error>> {
		const res = await this.userCall('technician list', (client) =>
			getApiV1EmployeesTechnicians({ client }),
		)
		if (Result.isError(res)) {
			return res
		}
		const technicians: TanssTechnician[] = []
		for (const raw of listContent(res.value)) {
			const row = raw as { id?: unknown; name?: unknown }
			const id = num(row.id)
			if (id === null) {
				continue
			}
			const email = await this.employeeEmail(id)
			if (Result.isError(email)) {
				return email
			}
			technicians.push({ id, name: str(row.name) ?? `#${id}`, email: email.value })
		}
		return Result.ok(technicians)
	}

	/** `emailAddress` of a user-API employee (technician), if set. */
	private async employeeEmail(employeeId: number): Promise<Result<string | null, Error>> {
		const res = await this.userCall('employee fetch', (client) =>
			getApiV1EmployeesId({ client, path: { id: employeeId } }),
		)
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(EmployeeResponseSchema, res.value)
		return Result.ok(parsed.success ? str(parsed.output.content?.emailAddress) : null)
	}

	/** Title of a ticket; null when it has none. */
	async ticketTitle(ticketId: number): Promise<Result<string | null, Error>> {
		const res = await this.userCall('ticket fetch', (client) =>
			getApiV1TicketsTicketId({ client, path: { ticketId } }),
		)
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(TicketTitleResponseSchema, res.value)
		return Result.ok(parsed.success ? str(parsed.output.content?.title) : null)
	}

	/** Postal address of a company (`street, postcode city`); null when it has none. */
	async companyAddress(companyId: number): Promise<Result<string | null, Error>> {
		const res = await call('company fetch', async () => ({
			data: await this.erp.companies.get(companyId),
		}))
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(CompanyAddressResponseSchema, res.value)
		const company = parsed.success ? parsed.output.content : null
		if (!company) {
			return Result.ok(null)
		}
		const place = [str(company.postcode), str(company.city)].filter((p) => p !== null).join(' ')
		const parts = [str(company.street), place].filter((p) => p !== null && p !== '')
		return Result.ok(parts.length > 0 ? parts.join(', ') : null)
	}

	/**
	 * Planned supports of the given technicians that start within
	 * [`from`, `to`] (unix seconds); recurring appointments are requested
	 * expanded (`fetchRecurring`).
	 */
	async listAppointments(
		from: number,
		to: number,
		employeeIds: number[],
		planningTypes: TnsPlanningType[],
	): Promise<Result<TanssAppointments, Error>> {
		const res = await this.userCall('appointment list', (client) =>
			putApiV1SupportsList({
				client,
				body: {
					timeframe: { from, to },
					employees: employeeIds,
					planningTypes,
					fetchRecurring: true,
				},
			}),
		)
		if (Result.isError(res)) {
			return res
		}
		if (!appointmentsDumped) {
			appointmentsDumped = true
			await saveRawResponse(`supports-list-${from}-${to}`, res.value)
		}
		return Result.ok({
			supports: listContent(res.value) as TnsSupportList[],
			ticketTitles: linkedNames(res.value, 'tickets'),
			companyNames: linkedNames(res.value, 'companies'),
		})
	}

	/** Overwrites the given fields of an employee (ERP API; omitted fields stay). */
	async updateEmployee(
		employeeId: number,
		changes: TanssEmployeeUpdate,
	): Promise<Result<void, Error>> {
		const res = await call('employee update', async () => ({
			data: await this.erp.employees.update(employeeId, changes),
		}))
		return res.map(() => undefined)
	}

	/**
	 * Assigns an employee to `companyId` in addition to its other companies.
	 * TANSS replaces the whole aspect, so the assignments and access flags
	 * read first are sent back unchanged.
	 */
	async addEmployeeCompany(employeeId: number, companyId: number): Promise<Result<void, Error>> {
		const current = await this.userCall('employee settings fetch', async () => ({
			data: await this.tanss.employees.settings.get(employeeId),
		}))
		if (Result.isError(current)) {
			return current
		}
		const settings = (
			current.value as { content?: { aspects?: { COMPANY_ASSIGNMENT?: unknown } } } | null
		)?.content?.aspects?.COMPANY_ASSIGNMENT as
			| TnsEmployeeCompanyAssignmentSettingsValue
			| undefined
		const assignments = settings?.assignments ?? []
		if (assignments.some((a) => a.companyId === companyId)) {
			return Result.ok(undefined)
		}
		const value: TnsEmployeeCompanyAssignmentSettingsValue = {
			assignments: [
				...assignments,
				{ companyId, standard: assignments.length === 0, accessToAllBranches: true },
			],
			accessToAllCompanies: settings?.accessToAllCompanies ?? false,
			unrestrictedCompanyAccess: settings?.unrestrictedCompanyAccess ?? false,
			freelancer: settings?.freelancer ?? false,
			paidFreelancer: settings?.paidFreelancer ?? false,
		}
		const res = await this.userCall('employee company update', async () => ({
			data: await this.tanss.employees.settings.update(employeeId, {
				aspects: { COMPANY_ASSIGNMENT: value },
			}),
		}))
		if (Result.isError(res)) {
			return res
		}
		// HTTP 202 even when the aspect was not written.
		const result = (res.value as { content?: TnsEmployeeSettingsUpdateResult } | null)?.content
		const error = result?.errors?.COMPANY_ASSIGNMENT
		if (error !== undefined) {
			return Result.err(
				new TanssApiError(`TANSS employee company update failed: ${error}`, null),
			)
		}
		if (result?.skippedForbidden?.includes('COMPANY_ASSIGNMENT')) {
			return Result.err(
				new TanssApiError('TANSS employee company update failed: not permitted', 403),
			)
		}
		return Result.ok(undefined)
	}

	/** Creates an employee (contact person) and returns its TANSS id. */
	async createEmployee(employee: TanssEmployeeCreate): Promise<Result<number, Error>> {
		// The facade throws on errors; `call` turns that into a Result (401 included).
		const res = await this.userCall('employee create', async () => ({
			data: await this.tanss.employees.create(employee),
		}))
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(EmployeeCreatedResponseSchema, res.value)
		if (!parsed.success) {
			return Result.err(
				new TanssApiError('TANSS employee create returned no employee id', null),
			)
		}
		return Result.ok(parsed.output.content.id)
	}

	/** Creates a PC/server and returns it as stored by TANSS. */
	async createPc(pc: TnsPersonalComputer): Promise<Result<TanssPc, Error>> {
		const res = await this.userCall('PC create', (client) => postApiV1Pcs({ client, body: pc }))
		if (Result.isError(res)) {
			return res
		}
		const parsed = v.safeParse(DeviceResponseSchema, res.value)
		if (!parsed.success) {
			return Result.err(new TanssApiError('TANSS PC create returned no PC id', null))
		}
		return Result.ok(parsed.output.content as TanssPc)
	}

	/** One PC/server, as needed for a read-modify-write update. */
	async getPc(pcId: number): Promise<Result<TanssPc, Error>> {
		const res = await this.userCall('PC fetch', (client) =>
			getApiV1PcsPcId({ client, path: { pcId } }),
		)
		return parseDevice<TanssPc>('PC fetch', res)
	}

	/**
	 * Saves a PC/server. TANSS replaces the stored object (including IPs),
	 * so `pc` must be complete: fetch it with `getPc` first.
	 */
	async updatePc(
		pcId: number,
		pc: TnsPersonalComputerWithIpGuarantee,
	): Promise<Result<TanssPc, Error>> {
		const res = await this.userCall('PC update', (client) =>
			putApiV1PcsPcId({ client, path: { pcId }, body: pc }),
		)
		return parseDevice<TanssPc>('PC update', res)
	}

	/** Creates a periphery and returns it as stored by TANSS. */
	async createPeriphery(
		periphery: TnsPeripheryWithIpGuaranteeWritable,
	): Promise<Result<TanssPeriphery, Error>> {
		const res = await this.userCall('periphery create', (client) =>
			postApiV1Peripheries({ client, body: periphery }),
		)
		return parseDevice<TanssPeriphery>('periphery create', res)
	}

	async getPeriphery(peripheryId: number): Promise<Result<TanssPeriphery, Error>> {
		const res = await this.userCall('periphery fetch', (client) =>
			getApiV1PeripheriesPeripheryId({ client, path: { peripheryId } }),
		)
		return parseDevice<TanssPeriphery>('periphery fetch', res)
	}

	/** Saves a periphery; like `updatePc`, `periphery` must be complete. */
	async updatePeriphery(
		peripheryId: number,
		periphery: TanssPeriphery,
	): Promise<Result<TanssPeriphery, Error>> {
		const res = await this.userCall('periphery update', (client) =>
			putApiV1PeripheriesPeripheryId({ client, path: { peripheryId }, body: periphery }),
		)
		return parseDevice<TanssPeriphery>('periphery update', res)
	}
}

function parseDevice<T>(what: string, res: Result<unknown, Error>): Result<T, Error> {
	if (Result.isError(res)) {
		return res
	}
	const parsed = v.safeParse(DeviceResponseSchema, res.value)
	if (!parsed.success) {
		return Result.err(new TanssApiError(`TANSS ${what} returned no device`, null))
	}
	return Result.ok(parsed.output.content as T)
}
