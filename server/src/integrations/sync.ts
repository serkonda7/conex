/**
 * Sync runs: fetch external tenants, employees and ticket tags (always all)
 * and the devices of linked tenants (or sites), store the snapshot, then
 * auto-link devices and employees (`match.ts`), reporting the new links as
 * notifications to check.
 *
 * A run is started in the background and tracked in `sync_runs`; the API
 * answers right away with the `running` row and the client polls. One run
 * per provider at a time. Enabled integrations also sync on their own every
 * 30 minutes (`runDueSyncs`).
 */
import { Result } from 'better-result'
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import type {
	NotificationSubjectJson,
	IntegrationProvider as ProviderId,
	SyncRunJson,
} from 'shared/src/schemas'
import { getConfig } from '../config'
import { getDb } from '../db/connection'
import { memberOf } from '../db/employees'
import { ConflictError, NotFoundError } from '../db/errors'
import { checkTenantExists, errOf } from '../db/list'
import { notify } from '../db/notifications'
import { failInterruptedRuns } from '../db/runs'
import { devices, employees, external_links, integrations, sync_runs } from '../schema'
import { nowSeconds } from '../util/time'
import { loadDeviceAddresses } from './device_addresses'
import { deviceRoleScope, inDeviceScope } from './device_scope'
import { listLinks, type ScopeLink, scopeLinks, setLink } from './links'
import { matchDevices, matchEmployees } from './match'
import { providerDefinition } from './registry'
import {
	hasEmployees,
	mergeEmployees,
	mergeTenants,
	pruneDevices,
	readEmployees,
	replaceDevices,
	replaceEmployees,
	replaceTags,
	replaceTenants,
} from './snapshot'
import {
	getIntegrationRow,
	lastSuccessfulSyncStartedAt,
	providerFor,
	recordConnection,
	syncRunJson,
} from './store'
import type { ExternalDevice, ExternalEmployee, IntegrationProvider } from './types'

const running = new Set<ProviderId>()

interface Counts {
	tenants: number
	devices: number
	employees: number
	auto_linked: number
}

/** External ids that already have a link row, and conex ids that are linked. */
interface LinkState {
	linkedLocal: Set<number>
	takenExternal: Set<string>
}

function addLink(state: LinkState, link: { entity_id: number | null; external_id: string }): void {
	state.takenExternal.add(link.external_id)
	if (link.entity_id !== null) {
		state.linkedLocal.add(link.entity_id)
	}
}

async function linkState(
	provider: ProviderId,
	entityType: 'device' | 'employee',
): Promise<LinkState> {
	const state: LinkState = { linkedLocal: new Set(), takenExternal: new Set() }
	for (const link of await listLinks(provider, entityType)) {
		addLink(state, link)
	}
	return state
}

/** A matched pair, named for the notification about it. */
interface AutoPair {
	local_id: number
	local_name: string
	external_id: string
	external_name: string
}

/** Auto links a run wrote, by the conex tenant they were made for. */
type AutoLinked = Map<number | null, NotificationSubjectJson[]>

function addAutoLinked(
	linked: AutoLinked,
	tenantId: number | null,
	subjects: NotificationSubjectJson[],
): void {
	if (subjects.length > 0) {
		linked.set(tenantId, [...(linked.get(tenantId) ?? []), ...subjects])
	}
}

/** Writes auto links, adding them to `state`; returns the new links as subjects. */
async function writeAutoLinks(
	provider: ProviderId,
	entityType: 'device' | 'employee',
	externalTenantId: string,
	pairs: AutoPair[],
	state: LinkState,
): Promise<NotificationSubjectJson[]> {
	if (pairs.length === 0) {
		return []
	}
	// `state` dates from the start of the run, and `setLink` replaces: look up
	// the matched pairs again to keep links and ignores made since.
	const since = await getDb()
		.select({ entity_id: external_links.entity_id, external_id: external_links.external_id })
		.from(external_links)
		.where(
			and(
				eq(external_links.provider, provider),
				eq(external_links.entity_type, entityType),
				or(
					inArray(
						external_links.entity_id,
						pairs.map((p) => p.local_id),
					),
					inArray(
						external_links.external_id,
						pairs.map((p) => p.external_id),
					),
				),
			),
		)
	for (const link of since) {
		addLink(state, link)
	}
	const linked: NotificationSubjectJson[] = []
	for (const pair of pairs) {
		if (state.linkedLocal.has(pair.local_id) || state.takenExternal.has(pair.external_id)) {
			continue
		}
		const res = await setLink(
			provider,
			{
				entity_type: entityType,
				entity_id: pair.local_id,
				external_id: pair.external_id,
				external_tenant_id: externalTenantId,
			},
			'auto',
			null,
		)
		if (Result.isOk(res)) {
			addLink(state, res.value)
			linked.push({
				type: entityType,
				id: pair.local_id,
				name: pair.local_name,
				detail: pair.external_name,
			})
		}
	}
	return linked
}

/**
 * Auto-links unlinked devices of the linked tenant, or of the linked site for
 * site links; returns the new links.
 */
async function autoLink(
	provider: ProviderId,
	scope: ScopeLink,
	fetched: ExternalDevice[],
	state: LinkState,
): Promise<NotificationSubjectJson[]> {
	const where =
		scope.site_id !== null
			? eq(devices.site_id, scope.site_id)
			: scope.tenant_id !== null
				? eq(devices.tenant_id, scope.tenant_id)
				: null
	if (where === null) {
		return []
	}
	const roleScope = await deviceRoleScope(provider)
	const addresses = await loadDeviceAddresses(where)
	const locals = (
		await getDb()
			.select({
				id: devices.id,
				name: devices.name,
				serial: devices.serial,
				device_id: devices.device_id,
				device_role_id: devices.device_role_id,
			})
			.from(devices)
			.where(where)
	)
		.filter((d) => !state.linkedLocal.has(d.id) && inDeviceScope(roleScope, d.device_role_id))
		.map((d) => ({ ...d, macs: addresses.get(d.id)?.macs ?? [] }))
	const externals = fetched.filter((e) => !state.takenExternal.has(e.external_id))
	const { auto } = matchDevices(locals, externals)
	const localNames = new Map(locals.map((d) => [d.id, d.name]))
	const externalNames = new Map(externals.map((e) => [e.external_id, e.name]))
	return writeAutoLinks(
		provider,
		'device',
		scope.link.external_id,
		auto.map((pair) => ({
			local_id: pair.device_id,
			local_name: localNames.get(pair.device_id) ?? `#${pair.device_id}`,
			external_id: pair.external_id,
			external_name: externalNames.get(pair.external_id) ?? pair.external_id,
		})),
		state,
	)
}

/** Auto-links unlinked employees of one tenant; returns the new links. */
async function autoLinkEmployees(
	provider: ProviderId,
	tenantId: number,
	externalTenantId: string,
	snapshot: ExternalEmployee[],
	state: LinkState,
): Promise<NotificationSubjectJson[]> {
	const locals = (
		await getDb()
			.select({ id: employees.id, name: employees.name, emails: employees.emails })
			.from(employees)
			.where(memberOf(tenantId))
	).filter((e) => !state.linkedLocal.has(e.id))
	const externals = snapshot.filter(
		(e) =>
			e.external_tenant_ids.includes(externalTenantId) &&
			!state.takenExternal.has(e.external_id),
	)
	const { auto } = matchEmployees(locals, externals)
	const localNames = new Map(locals.map((e) => [e.id, e.name]))
	const externalNames = new Map(externals.map((e) => [e.external_id, e.name]))
	return writeAutoLinks(
		provider,
		'employee',
		externalTenantId,
		auto.map((pair) => ({
			local_id: pair.employee_id,
			local_name: localNames.get(pair.employee_id) ?? `#${pair.employee_id}`,
			external_id: pair.external_id,
			external_name: externalNames.get(pair.external_id) ?? pair.external_id,
		})),
		state,
	)
}

async function execute(
	provider: ProviderId,
	instance: IntegrationProvider,
	tenantId: number | null,
	clean: boolean,
	autoLinked: AutoLinked,
): Promise<Result<Counts, Error>> {
	const now = nowSeconds()
	const definition = providerDefinition(provider)
	// Non-incremental providers always replace the snapshot. Snapshots from
	// before employees were synced need one full fetch.
	const full =
		clean ||
		!definition.incremental ||
		(definition.capabilities.employees && !(await hasEmployees(provider)))
	const modifiedSince = full ? null : await lastSuccessfulSyncStartedAt(provider)
	const directory = await instance.listTenants(modifiedSince ?? undefined)
	if (Result.isError(directory)) {
		return directory
	}
	let tenantSnapshot = directory.value.tenants
	let employeeSnapshot = directory.value.employees
	if (modifiedSince === null) {
		await replaceTenants(provider, tenantSnapshot, now)
		await replaceEmployees(provider, employeeSnapshot, now)
	} else {
		tenantSnapshot = await mergeTenants(provider, tenantSnapshot, now)
		await mergeEmployees(provider, employeeSnapshot, now)
		employeeSnapshot = await readEmployees(provider)
	}
	if (instance.listTags) {
		const tags = await instance.listTags()
		if (Result.isError(tags)) {
			return tags
		}
		await replaceTags(provider, tags.value, now)
	}
	const known = new Set(tenantSnapshot.map((t) => t.external_id))

	const scopes = await scopeLinks(provider, tenantId === null ? undefined : [tenantId])
	const counts: Counts = {
		tenants: tenantSnapshot.length,
		devices: 0,
		employees: employeeSnapshot.length,
		auto_linked: 0,
	}
	// Site-level providers link one external tenant per site, so a tenant
	// may have several; they are fetched and auto-linked one by one and the
	// shared link state keeps a device from being linked twice.
	const deviceLinks = await linkState(provider, 'device')
	for (const link of await listLinks(provider, 'virtual_machine')) {
		deviceLinks.takenExternal.add(link.external_id)
	}
	const employeeLinks = await linkState(provider, 'employee')
	for (const scope of scopes) {
		const { link } = scope
		// Stale links (company gone) are reported, not fetched.
		if (!known.has(link.external_id)) {
			continue
		}
		const fetched = await instance.fetchDevices(link.external_id)
		if (Result.isError(fetched)) {
			return fetched
		}
		await replaceDevices(provider, link.external_id, fetched.value, now)
		counts.devices += fetched.value.length
		const linkedDevices = await autoLink(provider, scope, fetched.value, deviceLinks)
		counts.auto_linked += linkedDevices.length
		addAutoLinked(autoLinked, scope.tenant_id, linkedDevices)
		if (definition.capabilities.employees && scope.tenant_id !== null) {
			const linkedEmployees = await autoLinkEmployees(
				provider,
				scope.tenant_id,
				link.external_id,
				employeeSnapshot,
				employeeLinks,
			)
			counts.auto_linked += linkedEmployees.length
			addAutoLinked(autoLinked, scope.tenant_id, linkedEmployees)
		}
	}
	if (tenantId === null) {
		await pruneDevices(
			provider,
			scopes
				.filter((scope) => known.has(scope.link.external_id))
				.map((scope) => scope.link.external_id),
		)
	}
	return Result.ok(counts)
}

/**
 * One notification per tenant about the links a run made on its own, for
 * someone with `integrations.write` to check. Sent also when the run failed
 * later on, as the links it wrote stay.
 */
async function notifyAutoLinked(provider: ProviderId, autoLinked: AutoLinked): Promise<void> {
	for (const [tenantId, subjects] of autoLinked) {
		await notify({
			kind: 'auto_linked',
			provider,
			tenant_id: tenantId,
			permission: 'integrations.write',
			params: { count: subjects.length },
			subjects,
		})
	}
}

async function finish(
	runId: number,
	provider: ProviderId,
	result: Result<Counts, Error>,
): Promise<void> {
	try {
		await getDb()
			.update(sync_runs)
			.set(
				Result.isOk(result)
					? { state: 'ok', finished_at: nowSeconds(), counts: result.value }
					: { state: 'error', finished_at: nowSeconds(), error: result.error.message },
			)
			.where(eq(sync_runs.id, runId))
		await recordConnection(provider, Result.isOk(result) ? null : result.error.message)
	} catch (e) {
		console.error('Failed to record sync result:', e)
	}
}

/**
 * Starts a sync in the background and returns its `running` row.
 * `tenantId` limits device fetching to that tenant's company (or the
 * consoles of its sites).
 */
export async function startSync(
	provider: ProviderId,
	tenantId: number | null,
	clean = false,
): Promise<Result<SyncRunJson, Error>> {
	const row = await getIntegrationRow(provider)
	if (Result.isError(row)) {
		return row
	}
	if (!row.value.enabled) {
		return Result.err(new ConflictError('Integration is disabled'))
	}
	const tenant = await checkTenantExists(tenantId)
	if (Result.isError(tenant)) {
		return tenant
	}
	if (running.has(provider)) {
		return Result.err(new ConflictError('A sync is already running'))
	}
	const instance = providerFor(row.value)
	running.add(provider)
	let run: typeof sync_runs.$inferSelect | undefined
	try {
		run = (
			await getDb()
				.insert(sync_runs)
				.values({
					provider,
					tenant_id: tenantId,
					started_at: nowSeconds(),
					state: 'running',
				})
				.returning()
		)[0]
	} catch (e) {
		running.delete(provider)
		return Result.err(errOf(e))
	}
	if (!run) {
		running.delete(provider)
		return Result.err(new Error('Sync run insert returned no row'))
	}
	const runId = run.id
	void (async (): Promise<void> => {
		let result: Result<Counts, Error>
		const autoLinked: AutoLinked = new Map()
		try {
			result = Result.isError(instance)
				? instance
				: await execute(provider, instance.value, tenantId, clean, autoLinked)
		} catch (e) {
			result = Result.err(errOf(e))
		}
		await finish(runId, provider, result)
		await notifyAutoLinked(provider, autoLinked)
		running.delete(provider)
	})()
	return Result.ok(syncRunJson(run))
}

export async function getSyncRun(
	provider: ProviderId,
	id: number,
): Promise<Result<SyncRunJson, Error>> {
	const row = (
		await getDb()
			.select()
			.from(sync_runs)
			.where(and(eq(sync_runs.provider, provider), eq(sync_runs.id, id)))
			.limit(1)
	)[0]
	return row ? Result.ok(syncRunJson(row)) : Result.err(new NotFoundError('Sync run not found'))
}

/** Marks interrupted integration sync runs as failed. Called once at startup. */
export async function failInterruptedSyncs(): Promise<void> {
	await failInterruptedRuns(sync_runs)
}

/** A full sync starts on its own once the last one is this old. */
export const AUTO_SYNC_INTERVAL_SECONDS = 30 * 60

/**
 * Sweep task (every minute): starts a full sync for every enabled integration
 * whose last full run (any outcome, so a failing one retries on the same
 * schedule, not every tick) started at least `AUTO_SYNC_INTERVAL_SECONDS`
 * ago, or that never ran.
 * Tenant-scoped runs do not count, since they skip the other tenants' devices.
 * Skipped in `offline` mode, where every run would only fail.
 */
export async function runDueSyncs(): Promise<void> {
	if (getConfig().integrations.mode === 'offline') {
		return
	}
	const enabled = await getDb()
		.select({ provider: integrations.provider })
		.from(integrations)
		.where(eq(integrations.enabled, true))
	if (enabled.length === 0) {
		return
	}
	const lastFull = await getDb()
		.selectDistinctOn([sync_runs.provider], {
			provider: sync_runs.provider,
			started_at: sync_runs.started_at,
		})
		.from(sync_runs)
		.where(isNull(sync_runs.tenant_id))
		.orderBy(sync_runs.provider, desc(sync_runs.started_at), desc(sync_runs.id))
	const startedAt = new Map(lastFull.map((run) => [run.provider, run.started_at]))
	const now = nowSeconds()
	for (const { provider } of enabled) {
		const last = startedAt.get(provider)
		if (running.has(provider as ProviderId)) {
			continue
		}
		if (last !== undefined && now - last < AUTO_SYNC_INTERVAL_SECONDS) {
			continue
		}
		const started = await startSync(provider as ProviderId, null)
		if (Result.isError(started)) {
			console.error(`Automatic ${provider} sync failed to start:`, started.error.message)
		}
	}
}
