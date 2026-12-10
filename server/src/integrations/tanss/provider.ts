import { Result } from 'better-result'
import type { TicketFileJson, TicketFileKind } from 'shared/src/schemas'
import { trimmedText } from '../external_call'
import type {
	DeviceInput,
	DeviceUpdate,
	EmployeeInput,
	EmployeeUpdate,
	ExternalDevice,
	ExternalDirectory,
	ExternalEmployee,
	ExternalTag,
	ExternalTenant,
	ExternalTicket,
	ExternalTicketDetail,
	IntegrationProvider,
	TicketCreated,
	TicketInput,
	TicketWarning,
} from '../types'
import {
	PC_LINK_TYPE,
	PERIPHERY_LINK_TYPE,
	type TanssCompany,
	type TanssCredentials,
	type TanssEmployee,
	type TanssPc,
	type TanssPeriphery,
	TanssSession,
	type TanssTicket,
	type TanssTicketFile,
} from './client'

function toTenant(company: TanssCompany): ExternalTenant {
	return {
		external_id: String(company.id),
		display_id: company.displayId,
		name: company.name,
		active: company.active,
		private: company.private,
		headquarter_id: company.headquarterId === null ? null : String(company.headquarterId),
	}
}

function toEmployee(employee: TanssEmployee): ExternalEmployee {
	const companyIds = employee.companyIds.map(String)
	return {
		external_id: String(employee.id),
		external_tenant_id: companyIds[0] ?? null,
		external_tenant_ids: companyIds,
		name: [employee.firstName, employee.lastName].filter((p) => p !== null).join(' '),
		first_name: employee.firstName,
		last_name: employee.lastName,
		salutation: employee.salutation,
		title: employee.title,
		email: employee.email,
		phone: employee.phone,
		mobile: employee.mobile,
		active: employee.active,
	}
}

function addresses(entries: TanssPc['ips']): { macs: string[]; ips: string[] } {
	const macs: string[] = []
	const ips: string[] = []
	for (const entry of entries ?? []) {
		if (entry.mac) {
			macs.push(entry.mac)
		}
		if (entry.ip) {
			ips.push(entry.ip)
		}
	}
	return { macs, ips }
}

function toDevice(
	pc: TanssPc,
	companyId: string,
	manufacturers: Map<number, string>,
): ExternalDevice {
	const { macs, ips } = addresses(pc.ips)
	return {
		external_id: `pc:${pc.id}`,
		external_tenant_id: companyId,
		kind: pc.server === true ? 'server' : 'pc',
		name: trimmedText(pc.name) ?? `#${pc.id}`,
		serial: trimmedText(pc.serialNumber),
		asset_tag: trimmedText(pc.inventoryNumber),
		manufacturer:
			pc.manufacturerId !== undefined ? (manufacturers.get(pc.manufacturerId) ?? null) : null,
		model: trimmedText(pc.model),
		macs,
		ips,
		active: pc.active !== false,
	}
}

/** `type` is the free-text description TANSS shows in lists; used as model. */
function peripheryToDevice(
	periphery: TanssPeriphery,
	companyId: string,
	manufacturers: Map<number, string>,
): ExternalDevice {
	const { macs, ips } = addresses(periphery.ips)
	return {
		external_id: `periphery:${periphery.id}`,
		external_tenant_id: companyId,
		kind: 'periphery',
		name: trimmedText(periphery.name) ?? trimmedText(periphery.type) ?? `#${periphery.id}`,
		serial: trimmedText(periphery.serialNumber),
		asset_tag: trimmedText(periphery.inventoryNumber),
		manufacturer:
			periphery.manufacturerId !== undefined
				? (manufacturers.get(periphery.manufacturerId) ?? null)
				: null,
		model: trimmedText(periphery.type),
		macs,
		ips,
		active: periphery.active !== false,
	}
}

/** Last change is `modified`, else the last status change. */
function toTicket({ ticket, statusName }: TanssTicket): ExternalTicket {
	return {
		id: ticket.id ?? 0,
		title: trimmedText(ticket.title) ?? `#${ticket.id}`,
		status: statusName,
		created_at: ticket.creationDate || null,
		// TANSS sends 0 (not null) for tickets never changed since creation.
		modified_at: ticket.modified || ticket.lastStateChangeDate || null,
		tags: ((ticket as { tags?: { name?: unknown }[] }).tags ?? [])
			.map((tag) => trimmedText(tag.name as string | undefined))
			.filter((name): name is string => name !== null),
	}
}

/** Customer-visible files only: TANSS hides internal ones from customers too. */
function toFiles(rows: TanssTicketFile[], kind: TicketFileKind): TicketFileJson[] {
	return rows
		.filter((row) => row.id !== undefined && row.internal !== true)
		.map((row) => ({
			id: row.id ?? 0,
			kind,
			name: trimmedText(row.fileName) ?? `#${row.id}`,
			mime_type:
				trimmedText(row.mimeType) ?? (row.type ? `image/${row.type.toLowerCase()}` : null),
			description: trimmedText(row.description),
			created_at: row.date || null,
		}))
}

/** Device ids are `pc:<id>` or `periphery:<id>` (see `toDevice`). */
function parseDeviceId(
	externalId: string,
): Result<{ type: 'pc' | 'periphery'; id: number }, Error> {
	const match = /^(pc|periphery):(\d+)$/.exec(externalId)
	if (!match) {
		return Result.err(new Error(`Invalid TANSS device id ${externalId}`))
	}
	return Result.ok({ type: match[1] as 'pc' | 'periphery', id: Number(match[2]) })
}

/** Parses a TANSS company or employee id, rejecting non-integers. */
function tanssId(raw: string, what: 'company' | 'employee'): Result<number, Error> {
	const id = Number(raw)
	if (!Number.isInteger(id)) {
		return Result.err(new Error(`Invalid TANSS ${what} id ${raw}`))
	}
	return Result.ok(id)
}

/** Id of the manufacturer or tag named `name` (case-insensitive). */
function idByName(names: Map<number, string>, name: string | null): number | undefined {
	const wanted = name?.trim().toLowerCase()
	return [...names].find(([, n]) => n.trim().toLowerCase() === wanted)?.[0]
}

/**
 * TANSS: tenant ↔ company (branches are companies of their own), device ↔
 * PC/server or periphery, employee ↔ employee (contact person) of the
 * company. Components are out of scope for now.
 */
export class TanssProvider implements IntegrationProvider {
	readonly id = 'tanss' as const
	private readonly session: TanssSession
	private manufacturers: Map<number, string> | null = null

	constructor(creds: TanssCredentials) {
		this.session = new TanssSession(creds)
	}

	async verify(): Promise<Result<void, Error>> {
		const login = await this.session.login()
		if (Result.isError(login)) {
			return login
		}
		const customers = await this.session.listCustomers()
		if (Result.isError(customers)) {
			return Result.err(new Error(`ERP token rejected: ${customers.error.message}`))
		}
		return Result.ok(undefined)
	}

	async listTenants(modifiedSince?: number): Promise<Result<ExternalDirectory, Error>> {
		const res = await this.session.listCustomers(modifiedSince)
		return res.map(({ companies, employees }) => ({
			tenants: companies.map(toTenant),
			employees: employees.map(toEmployee),
		}))
	}

	async fetchDevices(externalTenantId: string): Promise<Result<ExternalDevice[], Error>> {
		const parsedCompany = tanssId(externalTenantId, 'company')
		if (Result.isError(parsedCompany)) {
			return parsedCompany
		}
		const companyId = parsedCompany.value
		const manufacturers = await this.manufacturerNames()
		if (Result.isError(manufacturers)) {
			return manufacturers
		}
		const pcs = await this.session.listPcs(companyId)
		if (Result.isError(pcs)) {
			return pcs
		}
		const peripheries = await this.session.listPeripheries(companyId)
		if (Result.isError(peripheries)) {
			return peripheries
		}
		return Result.ok([
			...pcs.value
				.filter((pc) => pc.id !== undefined)
				.map((pc) => toDevice(pc, externalTenantId, manufacturers.value)),
			...peripheries.value
				.filter((periphery) => periphery.id !== undefined)
				.map((periphery) =>
					peripheryToDevice(periphery, externalTenantId, manufacturers.value),
				),
		])
	}

	/** Manufacturer id → name, fetched once per provider instance. */
	private async manufacturerNames(): Promise<Result<Map<number, string>, Error>> {
		if (this.manufacturers === null) {
			const names = await this.session.manufacturerNames()
			if (Result.isError(names)) {
				return names
			}
			this.manufacturers = names.value
		}
		return Result.ok(this.manufacturers)
	}

	/**
	 * Creates a PC/server or a periphery (`input.kind`); the manufacturer is
	 * matched by name (case-insensitive). A periphery's model is its `type`.
	 */
	async createDevice(input: DeviceInput): Promise<Result<ExternalDevice, Error>> {
		const parsedCompany = tanssId(input.externalTenantId, 'company')
		if (Result.isError(parsedCompany)) {
			return parsedCompany
		}
		const companyId = parsedCompany.value
		const manufacturers = await this.manufacturerNames()
		if (Result.isError(manufacturers)) {
			return manufacturers
		}
		const manufacturerId = idByName(manufacturers.value, input.manufacturer)
		const common = {
			companyId,
			name: input.name,
			active: input.active,
			...(input.serial !== null ? { serialNumber: input.serial } : {}),
			...(input.asset_tag !== null ? { inventoryNumber: input.asset_tag } : {}),
			...(manufacturerId !== undefined ? { manufacturerId } : {}),
		}
		if (input.kind === 'periphery') {
			// TANSS rejects peripheries without a type (INVALID_PARAMETER_VALUE).
			const types = await this.session.peripheryTypeNames()
			if (Result.isError(types)) {
				return types
			}
			const peripheryTypeId = idByName(types.value, input.role)
			if (peripheryTypeId === undefined) {
				return Result.err(
					new Error(`Periphery type "${input.role ?? ''}" does not exist in TANSS`),
				)
			}
			const created = await this.session.createPeriphery({
				...common,
				peripheryTypeId,
				...(input.model !== null ? { type: input.model } : {}),
			})
			return created.map((periphery) =>
				peripheryToDevice(periphery, input.externalTenantId, manufacturers.value),
			)
		}
		const created = await this.session.createPc({
			...common,
			server: input.kind === 'server',
			...(input.model !== null ? { model: input.model } : {}),
		})
		return created.map((pc) => toDevice(pc, input.externalTenantId, manufacturers.value))
	}

	async createTicket(input: TicketInput): Promise<Result<TicketCreated, Error>> {
		const parsedCompany = tanssId(input.externalTenantId, 'company')
		if (Result.isError(parsedCompany)) {
			return parsedCompany
		}
		const companyId = parsedCompany.value
		let link: { typeId: number; id: number } | undefined
		if (input.externalDeviceId !== undefined) {
			const device = parseDeviceId(input.externalDeviceId)
			if (Result.isError(device)) {
				return device
			}
			link = {
				typeId: device.value.type === 'pc' ? PC_LINK_TYPE : PERIPHERY_LINK_TYPE,
				id: device.value.id,
			}
		}
		let remitterId: number | undefined
		if (input.externalEmployeeId !== undefined) {
			const remitter = tanssId(input.externalEmployeeId, 'employee')
			if (Result.isError(remitter)) {
				return remitter
			}
			remitterId = remitter.value
		}
		// Resolved first: a priority without its tag must not leave an untagged ticket.
		let tagId: number | undefined
		if (input.priority !== undefined) {
			const tags = await this.session.tagNames()
			if (Result.isError(tags)) {
				return tags
			}
			tagId = idByName(tags.value, input.priority)
			if (tagId === undefined) {
				return Result.err(new Error(`Tag "${input.priority}" does not exist in TANSS`))
			}
		}
		const created = await this.session.createTicket({
			companyId,
			...(link !== undefined ? { link } : {}),
			...(remitterId !== undefined ? { remitterId } : {}),
			title: input.title,
			content: input.content,
		})
		if (Result.isError(created)) {
			return created
		}
		const ticketId = created.value
		// The ticket exists now: an error would invite a duplicate, so what
		// is missing becomes a warning.
		const warnings: TicketWarning[] = []
		if (tagId !== undefined) {
			const tagged = await this.session.tagTicket(tagId, ticketId)
			if (Result.isError(tagged)) {
				warnings.push({ part: 'priority', message: tagged.error.message })
			}
		}
		if (input.files !== undefined && input.files.length > 0) {
			const uploaded = await this.session.uploadTicketFiles(ticketId, input.files)
			if (Result.isError(uploaded)) {
				warnings.push({ part: 'files', message: uploaded.error.message })
			}
		}
		return Result.ok({ id: ticketId, warnings })
	}

	async listTags(): Promise<Result<ExternalTag[], Error>> {
		const tags = await this.session.tagNames()
		return tags.map((names) =>
			[...names].map(([id, name]) => ({ external_id: String(id), name })),
		)
	}

	async listTickets(externalTenantId: string): Promise<Result<ExternalTicket[], Error>> {
		const parsedCompany = tanssId(externalTenantId, 'company')
		if (Result.isError(parsedCompany)) {
			return parsedCompany
		}
		const companyId = parsedCompany.value
		const res = await this.session.listOpenTickets(companyId)
		return res.map((tickets) => tickets.filter((t) => t.ticket.id !== undefined).map(toTicket))
	}

	async getTicket(ticketId: number): Promise<Result<ExternalTicketDetail, Error>> {
		const res = await this.session.getTicket(ticketId)
		if (Result.isError(res)) {
			return res
		}
		const files = await this.session.ticketFiles(ticketId)
		if (Result.isError(files)) {
			return files
		}
		const { ticket, employeeNames } = res.value
		const employeeName = (id: number | undefined): string | null =>
			id ? (employeeNames.get(id) ?? null) : null
		return Result.ok({
			...toTicket(res.value),
			external_tenant_id: String(ticket.companyId ?? ''),
			content: trimmedText(ticket.content),
			remitter: employeeName(ticket.remitterId),
			assignment: trimmedText(ticket.assignmentName),
			files: [
				...toFiles(files.value.documents, 'document'),
				...toFiles(files.value.images, 'image'),
			],
		})
	}

	downloadTicketFile(ticketId: number, file: TicketFileJson): Promise<Result<Blob, Error>> {
		return this.session.downloadTicketFile(ticketId, file.kind, file.id)
	}

	/**
	 * Read-modify-write: TANSS replaces the whole object on update, so the
	 * current one is fetched and only the given fields are changed. A
	 * periphery's model is its `type`.
	 */
	async updateDevice(
		externalId: string,
		changes: DeviceUpdate,
	): Promise<Result<ExternalDevice, Error>> {
		const device = parseDeviceId(externalId)
		if (Result.isError(device)) {
			return device
		}
		const manufacturers = await this.manufacturerNames()
		if (Result.isError(manufacturers)) {
			return manufacturers
		}
		let manufacturerId: number | undefined
		if (changes.manufacturer !== undefined) {
			manufacturerId = idByName(manufacturers.value, changes.manufacturer)
			if (manufacturerId === undefined) {
				return Result.err(
					new Error(`Manufacturer "${changes.manufacturer}" does not exist in TANSS`),
				)
			}
		}
		const common = {
			...(changes.name !== undefined ? { name: changes.name } : {}),
			...(manufacturerId !== undefined ? { manufacturerId } : {}),
		}
		const { id } = device.value
		if (device.value.type === 'pc') {
			const current = await this.session.getPc(id)
			if (Result.isError(current)) {
				return current
			}
			// Details are read-only lists, not part of the update body.
			const { serviceIcons, components, peripheries, softwarelicenses, ...pc } = current.value
			const updated = await this.session.updatePc(id, {
				...pc,
				...common,
				...(changes.model !== undefined ? { model: changes.model } : {}),
			})
			return updated.map((row) =>
				toDevice(row, String(row.companyId ?? pc.companyId), manufacturers.value),
			)
		}
		const current = await this.session.getPeriphery(id)
		if (Result.isError(current)) {
			return current
		}
		const updated = await this.session.updatePeriphery(id, {
			...current.value,
			...common,
			...(changes.model !== undefined ? { type: changes.model } : {}),
		})
		return updated.map((row) =>
			peripheryToDevice(
				row,
				String(row.companyId ?? current.value.companyId),
				manufacturers.value,
			),
		)
	}

	/**
	 * Creates an employee (contact person) of the company (user API);
	 * salutation and title stay unset (TANSS keeps them as ids).
	 */
	async createEmployee(input: EmployeeInput): Promise<Result<ExternalEmployee, Error>> {
		const company = tanssId(input.externalTenantId, 'company')
		if (Result.isError(company)) {
			return company
		}
		const created = await this.session.createEmployee({
			companyAssignments: [
				{ companyId: company.value, standard: true, accessToAllBranches: true },
			],
			name: [input.first_name, input.last_name].filter((p) => p !== null).join(' '),
			lastName: input.last_name,
			active: input.active,
			...(input.first_name !== null ? { firstName: input.first_name } : {}),
			...(input.email !== null ? { emailAddress: input.email } : {}),
			...(input.phone !== null ? { telephoneNumber: input.phone } : {}),
			...(input.mobile !== null ? { mobilePhone: input.mobile } : {}),
		})
		return created.map((id) =>
			toEmployee({
				id,
				firstName: input.first_name,
				lastName: input.last_name,
				salutation: null,
				title: null,
				email: input.email,
				phone: input.phone,
				mobile: input.mobile,
				active: input.active,
				companyIds: [company.value],
			}),
		)
	}

	/** Partial update: TANSS keeps every field not sent; an added company is assigned besides the others. */
	async updateEmployee(
		externalId: string,
		changes: EmployeeUpdate,
	): Promise<Result<void, Error>> {
		const employee = tanssId(externalId, 'employee')
		if (Result.isError(employee)) {
			return employee
		}
		const { add_external_tenant_id: target, ...fields } = changes
		if (target !== undefined) {
			const company = tanssId(target, 'company')
			if (Result.isError(company)) {
				return company
			}
			const added = await this.session.addEmployeeCompany(employee.value, company.value)
			if (Result.isError(added) || Object.keys(fields).length === 0) {
				return added
			}
		}
		return this.session.updateEmployee(employee.value, {
			...(fields.active !== undefined ? { active: fields.active } : {}),
			...(fields.first_name !== undefined ? { firstName: fields.first_name } : {}),
			...(fields.last_name !== undefined ? { lastName: fields.last_name } : {}),
			...(fields.email !== undefined ? { emailAddress: fields.email } : {}),
			...(fields.phone !== undefined ? { telephoneNumber: fields.phone } : {}),
			...(fields.mobile !== undefined ? { mobilePhone: fields.mobile } : {}),
		})
	}
}
