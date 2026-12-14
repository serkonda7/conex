/**
 * Restore fields of devices and VMs (`restore_plans`): the backup and restore
 * plan's per-system data (restore order, RTO and RPO, who to call). A write
 * is logged as a `restore_plan` change, named after its device or VM and
 * scoped to that object's tenant.
 */
import { Result } from 'better-result'
import { eq, inArray, type SQL } from 'drizzle-orm'
import type { RestorePlanInput } from 'shared/src/schemas'
import { devices, restore_plans, virtual_machines } from '../schema'
import { logCreate, logDelete, logDeletes, logUpdate } from './changelog'
import { getDb } from './connection'
import { NotFoundError } from './errors'
import { tryWrite } from './list'

export type RestoreTarget = 'device' | 'vm'

/** One stored restore plan (a device or VM has at most one). */
export type RestorePlanRow = typeof restore_plans.$inferSelect

/** Change-log snapshot: the plan named after its object, with the object's tenant. */
type RestoreSnapshot = RestorePlanRow & { name: string; tenant_id: number | null }

interface Owner {
	id: number
	name: string
	tenant_id: number | null
}

/** A row of a restore plan list: the plan with its device or VM. */
export interface RestorePlanListItem extends RestorePlanRow {
	target: RestoreTarget
	object_id: number
	object_name: string
}

/** The device or VM the plan belongs to, or NotFound. */
async function ownerOf(target: RestoreTarget, id: number): Promise<Result<Owner, Error>> {
	const rows =
		target === 'device'
			? await getDb()
					.select({ id: devices.id, name: devices.name, tenant_id: devices.tenant_id })
					.from(devices)
					.where(eq(devices.id, id))
					.limit(1)
			: await getDb()
					.select({
						id: virtual_machines.id,
						name: virtual_machines.name,
						tenant_id: virtual_machines.tenant_id,
					})
					.from(virtual_machines)
					.where(eq(virtual_machines.id, id))
					.limit(1)
	const owner = rows[0]
	return owner
		? Result.ok(owner)
		: Result.err(
				new NotFoundError(
					target === 'device' ? 'Device not found' : 'Virtual machine not found',
				),
			)
}

/** The object columns of a joined list row. */
function objectOf(row: { object_id: number; object_name: string }): {
	object_id: number
	object_name: string
} {
	return { object_id: row.object_id, object_name: row.object_name }
}

/** Condition selecting the plan of the object `id`. */
function planOf(target: RestoreTarget, id: number): SQL {
	return target === 'device'
		? eq(restore_plans.device_id, id)
		: eq(restore_plans.virtual_machine_id, id)
}

async function currentPlan(target: RestoreTarget, id: number): Promise<RestorePlanRow | undefined> {
	const rows = await getDb().select().from(restore_plans).where(planOf(target, id)).limit(1)
	return rows[0]
}

function snapshotOf(row: RestorePlanRow, owner: Owner): RestoreSnapshot {
	return { ...row, name: owner.name, tenant_id: owner.tenant_id }
}

/** The restore plan of a device or VM, `null` when none is set. NotFound for a missing object. */
export async function getRestorePlan(
	target: RestoreTarget,
	id: number,
): Promise<Result<RestorePlanRow | null, Error>> {
	const owner = await ownerOf(target, id)
	if (Result.isError(owner)) {
		return owner
	}
	return Result.ok((await currentPlan(target, id)) ?? null)
}

/**
 * Creates or replaces the restore plan of a device or VM (the whole record).
 * A plan without any value is removed instead (`null`): an empty plan would
 * still list the object as critical.
 */
export async function setRestorePlan(
	target: RestoreTarget,
	id: number,
	input: RestorePlanInput,
): Promise<Result<RestorePlanRow | null, Error>> {
	const fields = {
		restore_order: input.restore_order ?? null,
		rto_minutes: input.rto_minutes ?? null,
		rpo_minutes: input.rpo_minutes ?? null,
		contact: input.contact?.trim() || null,
		notes: input.notes?.trim() || null,
	}
	if (Object.values(fields).every((value) => value === null)) {
		return clearRestorePlan(target, id)
	}
	const owner = await ownerOf(target, id)
	if (Result.isError(owner)) {
		return owner
	}
	const before = await currentPlan(target, id)
	const objectColumns =
		target === 'device'
			? { device_id: id, virtual_machine_id: null }
			: { device_id: null, virtual_machine_id: id }
	const written = await tryWrite(async () =>
		getDb()
			.insert(restore_plans)
			.values({ ...objectColumns, ...fields })
			.onConflictDoUpdate({
				target:
					target === 'device'
						? restore_plans.device_id
						: restore_plans.virtual_machine_id,
				set: fields,
			})
			.returning(),
	)
	if (Result.isError(written)) {
		return written
	}
	const row = written.value[0]
	if (!row) {
		return Result.err(new NotFoundError('Restore plan could not be saved'))
	}
	const after = snapshotOf(row, owner.value)
	if (before) {
		await logUpdate('restore_plan', snapshotOf(before, owner.value), Result.ok(after))
	} else {
		await logCreate('restore_plan', Result.ok(after))
	}
	return Result.ok(row)
}

/** Removes the restore plan of a device or VM; `null` when it had none. */
export async function clearRestorePlan(
	target: RestoreTarget,
	id: number,
): Promise<Result<RestorePlanRow | null, Error>> {
	const owner = await ownerOf(target, id)
	if (Result.isError(owner)) {
		return owner
	}
	const before = await currentPlan(target, id)
	if (!before) {
		return Result.ok(null)
	}
	const deleted = await tryWrite(() =>
		getDb().delete(restore_plans).where(eq(restore_plans.id, before.id)),
	)
	if (Result.isError(deleted)) {
		return deleted
	}
	await logDelete('restore_plan', snapshotOf(before, owner.value))
	return Result.ok(null)
}

/**
 * Restore plans of a tenant's devices and VMs, in restore order (plans
 * without an order last), then by object name. For the backup and restore
 * plan document.
 */
export function listTenantRestorePlans(
	tenantId: number,
): Promise<Result<RestorePlanListItem[], Error>> {
	return tryWrite(() => loadTenantRestorePlans(tenantId))
}

async function loadTenantRestorePlans(tenantId: number): Promise<RestorePlanListItem[]> {
	const deviceRows = await getDb()
		.select({ plan: restore_plans, object_id: devices.id, object_name: devices.name })
		.from(restore_plans)
		.innerJoin(devices, eq(devices.id, restore_plans.device_id))
		.where(eq(devices.tenant_id, tenantId))
	const vmRows = await getDb()
		.select({
			plan: restore_plans,
			object_id: virtual_machines.id,
			object_name: virtual_machines.name,
		})
		.from(restore_plans)
		.innerJoin(virtual_machines, eq(virtual_machines.id, restore_plans.virtual_machine_id))
		.where(eq(virtual_machines.tenant_id, tenantId))
	const items: RestorePlanListItem[] = [
		...deviceRows.map((r) => ({ ...r.plan, target: 'device' as const, ...objectOf(r) })),
		...vmRows.map((r) => ({ ...r.plan, target: 'vm' as const, ...objectOf(r) })),
	]
	return items.sort(
		(a, b) =>
			(a.restore_order ?? Number.MAX_SAFE_INTEGER) -
				(b.restore_order ?? Number.MAX_SAFE_INTEGER) ||
			a.object_name.localeCompare(b.object_name),
	)
}

/**
 * Removes the restore plans of devices or VMs that move to another tenant:
 * their contact and notes belong to the old one. Runs on the caller's
 * `getDb()`, so inside `withTransaction` it commits with the move.
 */
export async function dropRestorePlans(
	target: RestoreTarget,
	owners: readonly Owner[],
): Promise<void> {
	if (owners.length === 0) {
		return
	}
	const ids = owners.map((owner) => owner.id)
	const removed = await getDb()
		.delete(restore_plans)
		.where(
			target === 'device'
				? inArray(restore_plans.device_id, ids)
				: inArray(restore_plans.virtual_machine_id, ids),
		)
		.returning()
	const byId = new Map(owners.map((owner) => [owner.id, owner]))
	await logDeletes(
		'restore_plan',
		removed.flatMap((row) => {
			const owner = byId.get(
				(target === 'device' ? row.device_id : row.virtual_machine_id) ?? 0,
			)
			return owner ? [snapshotOf(row, owner)] : []
		}),
	)
}
