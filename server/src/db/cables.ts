import { Result } from 'better-result'
import {
	and,
	asc,
	eq,
	getTableColumns,
	inArray,
	or,
	type SQL,
	type SQLWrapper,
	sql,
} from 'drizzle-orm'
import { alias, type PgColumn } from 'drizzle-orm/pg-core'
import { passThroughGroup } from 'shared/src/ports'
import type { CableCreate, CableUpdate } from 'shared/src/schemas'
import { cables, devices, interfaces } from '../schema'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import { ConflictError, NotFoundError } from './errors'
import type { ListParams, Page } from './list'
import {
	exists,
	findById,
	insertedId,
	inTenants,
	isPatchEmpty,
	pageRows,
	pickDefined,
	searchCondition,
	tryWrite,
} from './list'

export type CableRow = typeof cables.$inferSelect

/**
 * Both endpoint devices of a cable sit in `tenantIds` (the cable read rule of
 * `authz.ts` as SQL), so no peer name from another tenant leaks.
 */
export function cableInTenants(tenantIds: readonly number[]): SQL {
	const endIn = (end: PgColumn): SQL =>
		sql`EXISTS (SELECT 1 FROM ${interfaces} AS scope_i JOIN ${devices} AS scope_d ON scope_d.id = scope_i.device_id WHERE scope_i.id = ${end} AND ${inTenants(sql`scope_d.tenant_id`, tenantIds)})`
	return sql`(${endIn(cables.a_interface_id)} AND ${endIn(cables.b_interface_id)})`
}

/** `cableEnds`: the relation to join and its two columns. */
export interface CableEnds {
	table: SQL
	interface_id: SQL<number>
	peer_interface_id: SQL<number>
}

/**
 * Every cable once per end, as `(interface_id, peer_interface_id)`. Joined on
 * `interface_id = <interface>` it finds the cable on an interface with a hash
 * or index join; `a_interface_id = id OR b_interface_id = id` instead scans
 * `cables` once per interface row.
 */
export function cableEnds(name = 'cable_ends'): CableEnds {
	const ends = sql.identifier(name)
	const { a_interface_id: a, b_interface_id: b } = cables
	return {
		table: sql`(
			select ${a} as interface_id, ${b} as peer_interface_id from ${cables}
			union all
			select ${b}, ${a} from ${cables}
		) as ${ends}`,
		interface_id: sql<number>`${ends}.interface_id`,
		peer_interface_id: sql<number>`${ends}.peer_interface_id`,
	}
}

/** Cable with either end on one of `ifaceIds` (a list or a subquery). */
function cableTouches(ifaceIds: number[] | SQLWrapper): SQL | undefined {
	return or(inArray(cables.a_interface_id, ifaceIds), inArray(cables.b_interface_id, ifaceIds))
}

// ---------------------------------------------------------------------------
// Cables
// ---------------------------------------------------------------------------

export interface CableListParams extends ListParams {
	status?: string
	interface?: number
	device?: number
	/**
	 * Tenant scope for scoped editors/viewers: restricts the list to cables
	 * whose both endpoint devices sit in scope tenants (strict — shared
	 * endpoints excluded), so no peer name from another tenant leaks.
	 * `undefined` means unconstrained.
	 */
	scopeTenantIds?: readonly number[]
}

export function listCables(params: CableListParams): Promise<Page<CableRow>> {
	const where = and(
		searchCondition(params.search, [cables.label, cables.kind]),
		params.status ? eq(cables.status, params.status) : undefined,
		params.interface ? cableTouches([params.interface]) : undefined,
		params.device
			? cableTouches(
					getDb()
						.select({ id: interfaces.id })
						.from(interfaces)
						.where(eq(interfaces.device_id, params.device)),
				)
			: undefined,
		params.scopeTenantIds !== undefined ? cableInTenants(params.scopeTenantIds) : undefined,
	)
	return pageRows(cables, where, [asc(cables.id)], params)
}

function getCable(id: number): Promise<Result<CableRow, Error>> {
	return findById(cables, id, 'Cable not found')
}

const aEnd = alias(interfaces, 'a_end')
const bEnd = alias(interfaces, 'b_end')
const aDevice = alias(devices, 'a_device')
const bDevice = alias(devices, 'b_device')

/**
 * The cable with the tenants of both endpoint devices (`null` for a missing
 * end, as `cableTenants`), in one statement for the access gate.
 */
export async function getCableWithTenants(
	id: number,
): Promise<Result<{ cable: CableRow; tenants: [number | null, number | null] }, Error>> {
	const [row] = await getDb()
		.select({
			...getTableColumns(cables),
			a_tenant: aDevice.tenant_id,
			b_tenant: bDevice.tenant_id,
		})
		.from(cables)
		.leftJoin(aEnd, eq(aEnd.id, cables.a_interface_id))
		.leftJoin(aDevice, eq(aDevice.id, aEnd.device_id))
		.leftJoin(bEnd, eq(bEnd.id, cables.b_interface_id))
		.leftJoin(bDevice, eq(bDevice.id, bEnd.device_id))
		.where(eq(cables.id, id))
		.limit(1)
	if (!row) {
		return Result.err(new NotFoundError('Cable not found'))
	}
	const { a_tenant, b_tenant, ...cable } = row
	return Result.ok({ cable, tenants: [a_tenant, b_tenant] })
}

/**
 * Connects two free interfaces with a cable. Guards (all 409 unless an
 * endpoint is missing, which is 404):
 * - the two ends are distinct (same interface twice rejected);
 * - both interfaces exist;
 * - both interfaces are free (`connected=false`, no cable on either end);
 * - neither is an unpatched patch-panel port (a cable there leads nowhere);
 * - the two ends are not in the same pass-through group of a patch panel
 *   (a front port and its own rear port, or two front ports of one rear port);
 * - both devices belong to the same tenant (or both are shared): cables
 *   never cross tenants.
 * The insert plus both `connected=true` flips run in one transaction.
 * Same-device links are allowed when the interfaces differ (v1).
 */
export async function connectCable(input: CableCreate): Promise<Result<CableRow, Error>> {
	if (input.a_interface_id === input.b_interface_id) {
		return Result.err(new ConflictError('Cannot connect an interface to itself'))
	}
	const endIds = [input.a_interface_id, input.b_interface_id]
	const found = await getDb()
		.select({ ...getTableColumns(interfaces), tenant_id: devices.tenant_id })
		.from(interfaces)
		.innerJoin(devices, eq(devices.id, interfaces.device_id))
		.where(inArray(interfaces.id, endIds))
	const aIface = found.find((iface) => iface.id === input.a_interface_id)
	if (!aIface) {
		return Result.err(new NotFoundError('Interface a_interface_id not found'))
	}
	const bIface = found.find((iface) => iface.id === input.b_interface_id)
	if (!bIface) {
		return Result.err(new NotFoundError('Interface b_interface_id not found'))
	}
	const aGroup = passThroughGroup(aIface)
	if (aGroup !== null && aGroup === passThroughGroup(bIface)) {
		return Result.err(
			new ConflictError('Cannot connect two ports of the same pass-through on a patch panel'),
		)
	}
	if (aIface.tenant_id !== bIface.tenant_id) {
		return Result.err(new ConflictError('Cannot connect devices of different tenants'))
	}
	const touching = await getDb()
		.select({ a: cables.a_interface_id, b: cables.b_interface_id })
		.from(cables)
		.where(cableTouches(endIds))
	const cabled = new Set(touching.flatMap((cable) => [cable.a, cable.b]))
	for (const iface of [aIface, bIface]) {
		if (!iface.patched) {
			return Result.err(new ConflictError(`Interface ${iface.name} is not patched`))
		}
		if (iface.connected || cabled.has(iface.id)) {
			return Result.err(new ConflictError(`Interface ${iface.name} is already connected`))
		}
	}
	const row: Omit<CableRow, 'id'> = {
		a_interface_id: input.a_interface_id,
		b_interface_id: input.b_interface_id,
		status: input.status ?? 'connected',
		kind: input.kind ?? null,
		label: input.label ?? null,
		description: input.description ?? null,
	}
	const id = await tryWrite(
		() =>
			withTransaction(async () => {
				const db = getDb()
				const cableId = insertedId(
					await db.insert(cables).values(row).returning({ id: cables.id }),
				)
				await db
					.update(interfaces)
					.set({ connected: true })
					.where(inArray(interfaces.id, [row.a_interface_id, row.b_interface_id]))
				return cableId
			}),
		() => new ConflictError('One of these interfaces is already connected'),
	)
	if (Result.isError(id)) {
		return id
	}
	return await logCreate('cable', await getCable(id.value))
}

/** Creates the cables of one path in order, all or none (see `connectCable`). */
export function connectCables(inputs: readonly CableCreate[]): Promise<Result<CableRow[], Error>> {
	return tryWrite(() =>
		withTransaction(async () => {
			const rows: CableRow[] = []
			for (const input of inputs) {
				const created = await connectCable(input)
				if (Result.isError(created)) {
					// Rolls back the cables before it.
					throw created.error
				}
				rows.push(created.value)
			}
			return rows
		}),
	)
}

export async function updateCable(
	id: number,
	input: CableUpdate,
): Promise<Result<CableRow, Error>> {
	const current = await getCable(id)
	if (Result.isError(current)) {
		return current
	}
	const patch = pickDefined(input, ['status', 'kind', 'label', 'description'])
	let updated: Result<CableRow, Error> = current
	if (!isPatchEmpty(patch)) {
		const written = await tryWrite(
			() => getDb().update(cables).set(patch).where(eq(cables.id, id)).returning(),
			'A record with these values already exists',
		)
		if (Result.isError(written)) {
			return written
		}
		const [row] = written.value
		updated = row ? Result.ok(row) : Result.err(new NotFoundError('Cable not found'))
	}
	return await logUpdate('cable', current.value, updated)
}

/**
 * Deletes a cable and frees both ends (`connected=false`). Missing peer
 * interface rows (e.g. after a forced cleanup) are tolerated: the flags that
 * can be cleared are cleared and the cable row is always removed.
 */
export async function deleteCable(id: number): Promise<Result<CableRow, Error>> {
	const current = await getCable(id)
	if (Result.isError(current)) {
		return current
	}
	const cable = current.value
	const deleted = await tryWrite(() =>
		withTransaction(async () => {
			const db = getDb()
			await db.delete(cables).where(eq(cables.id, id))
			await db
				.update(interfaces)
				.set({ connected: false })
				.where(inArray(interfaces.id, [cable.a_interface_id, cable.b_interface_id]))
		}),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	return await logDelete('cable', cable)
}

/** True when any cable touches an interface of the device (blocks device delete). */
export function deviceHasCables(deviceId: number): Promise<boolean> {
	return exists(
		cables,
		cableTouches(
			getDb()
				.select({ id: interfaces.id })
				.from(interfaces)
				.where(eq(interfaces.device_id, deviceId)),
		),
	)
}
