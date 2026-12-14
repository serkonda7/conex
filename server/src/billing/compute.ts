/**
 * Counts the lots of every contract from the current inventory: which
 * objects each (tenant, bundle, metric) bills, the resulting lot counts and
 * the findings that are not billed. Shared by the live view and snapshots;
 * see `BILLING_METRICS` for what each metric counts.
 */
import { Result } from 'better-result'
import { and, asc, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import {
	bundleMetrics,
	matchingGroups,
	metricsOf,
	presenceLinesOf,
	sumFieldsOf,
} from 'shared/src/bundle_rules'
import { OTHER_PORT_KINDS } from 'shared/src/ports'
import {
	BILLABLE_STATUSES,
	type BillingBundleJson,
	type BillingExceptionJson,
	type BillingItemType,
	type BillingLineMetric,
	type BillingLineMetricConfig,
	parseFieldRef,
	STORAGE_STEP_GB_DEFAULT,
	SUM_STEP_DEFAULT,
} from 'shared/src/schemas'
import { loadRuleObjects } from '../db/bundle_rules'
import { getDb } from '../db/connection'
import { errOf } from '../db/list'
import {
	device_roles,
	devices,
	interfaces,
	managed_bundles,
	service_levels,
	tenant_bundles,
	tenants,
} from '../schema'

/** Port kinds that are no network ports (power, console, …, logical interfaces). */
const NON_NETWORK_PORT_KINDS: string[] = [...OTHER_PORT_KINDS, 'virtual', 'bridge', 'lag']

/** One billed line: a metric of a contract. */
export interface CountRow {
	tenant_id: number
	tenant_name: string
	customer_number: string | null
	bundle_id: number
	bundle_name: string
	service_level_name: string
	metric: BillingLineMetric
	/**
	 * Custom name of a `presence` line, the `module.field` of a `sum` line;
	 * empty for the metric's own.
	 */
	line_name: string
	quantity: number
	lots: number
	carried: boolean
}

/** A billed line without its numbers. */
export type BilledLine = Omit<CountRow, 'quantity' | 'lots' | 'carried'>

/** An object behind a count. */
export interface ItemRow {
	tenant_id: number
	bundle_id: number
	metric: BillingLineMetric
	line_name: string
	item_type: BillingItemType
	item_id: string
	ref_id: number | null
	item_repr: string
	detail: string | null
}

export interface BillingData {
	bundles: BillingBundleJson[]
	counts: CountRow[]
	items: ItemRow[]
	exceptions: BillingExceptionJson[]
}

/** Lots of one metric from its object count (the sum for `sum`, GB for `storage`). */
export function lotsOf(config: BillingLineMetricConfig, quantity: number): number {
	switch (config.metric) {
		case 'base':
			return 1
		case 'presence':
		case 'wlan':
			return quantity > 0 ? 1 : 0
		case 'sum':
			return Math.ceil(quantity / (config.step ?? SUM_STEP_DEFAULT))
		case 'storage':
			return Math.ceil(quantity / (config.step_gb ?? STORAGE_STEP_GB_DEFAULT))
		default:
			return quantity
	}
}

/** Key of the (tenant, bundle, metric, line name) a count or item belongs to. */
export function lineKey(row: {
	tenant_id: number
	bundle_id: number
	metric: string
	line_name?: string
}): string {
	return `${row.tenant_id}:${row.bundle_id}:${row.metric}:${row.line_name ?? ''}`
}

/** Key of an item within its period. */
export function itemKey(
	row: Parameters<typeof lineKey>[0] & { item_type: string; item_id: string },
): string {
	return `${lineKey(row)}:${row.item_type}:${row.item_id}`
}

/** Contracts with the names their counts carry, by tenant name. */
function selectContracts(): Promise<Omit<BilledLine, 'bundle_name' | 'metric' | 'line_name'>[]> {
	return getDb()
		.select({
			tenant_id: tenant_bundles.tenant_id,
			tenant_name: tenants.name,
			customer_number: tenants.customer_number,
			bundle_id: tenant_bundles.managed_bundle_id,
			service_level_name: service_levels.name,
		})
		.from(tenant_bundles)
		.innerJoin(tenants, eq(tenants.id, tenant_bundles.tenant_id))
		.innerJoin(service_levels, eq(service_levels.id, tenant_bundles.service_level_id))
		.orderBy(asc(tenants.name), asc(tenants.id))
}

/** Counts every contract against the current inventory. */
export async function computeBilling(): Promise<Result<BillingData, Error>> {
	try {
		return Result.ok(await compute())
	} catch (err) {
		return Result.err(errOf(err))
	}
}

async function compute(): Promise<BillingData> {
	const db = getDb()
	// Independent reads: one round trip of latency instead of five.
	const [roleRows, rawBundles, tenantRows, contracts, objects] = await Promise.all([
		db.select({ id: device_roles.id, name: device_roles.name }).from(device_roles),
		db
			.select({
				id: managed_bundles.id,
				name: managed_bundles.name,
				contract_metrics: managed_bundles.billing_metrics,
				rules: managed_bundles.device_rules,
			})
			.from(managed_bundles)
			.orderBy(asc(managed_bundles.name), asc(managed_bundles.id)),
		db
			.select({
				id: tenants.id,
				name: tenants.name,
				billing_ignored: tenants.billing_ignored,
			})
			.from(tenants),
		selectContracts(),
		loadRuleObjects({ statuses: BILLABLE_STATUSES }),
	])
	const roleName = new Map(roleRows.map((r) => [r.id, r.name]))
	const bundleRows = rawBundles.map((b) => ({
		...b,
		metrics: bundleMetrics(b.contract_metrics, b.rules),
	}))
	const bundles = new Map(bundleRows.map((b) => [b.id, b]))
	const tenantName = new Map(tenantRows.map((t) => [t.id, t.name]))
	const ignoredTenants = new Set(tenantRows.filter((t) => t.billing_ignored).map((t) => t.id))

	const contracted = new Set(contracts.map((c) => `${c.tenant_id}:${c.bundle_id}`))

	const items: ItemRow[] = []
	const exceptions: BillingExceptionJson[] = []
	const exception = (
		kind: BillingExceptionJson['kind'],
		fields: Partial<Omit<BillingExceptionJson, 'kind' | 'tenant_name' | 'bundle_name'>>,
	): void => {
		const tenant_id = fields.tenant_id ?? null
		const bundle_id = fields.bundle_id ?? null
		exceptions.push({
			kind,
			tenant_id,
			tenant_name: tenant_id === null ? null : (tenantName.get(tenant_id) ?? null),
			bundle_id,
			bundle_name: bundle_id === null ? null : (bundles.get(bundle_id)?.name ?? null),
			item_type: fields.item_type ?? null,
			ref_id: fields.ref_id ?? null,
			item_repr: fields.item_repr ?? null,
		})
	}

	// Devices, VMs and active employees: each counts in every bundle whose
	// rules match it, an employee for its primary tenant, once per metric of
	// the groups it matches. A group billing `sum` adds the summed field of
	// each matched object that has its module.
	const sums = new Map<string, number>()
	// Matched devices of groups billing `active_ports`, per
	// tenant, bundle and metric.
	const portDevices = new Map<
		string,
		{
			tenant_id: number
			bundle_id: number
			metric: 'active_ports'
			line_name: string
			ids: number[]
		}
	>()
	for (const o of objects) {
		const type = o.kind
		const ref = { item_type: type, ref_id: o.id, item_repr: o.name }
		for (const bundle of bundleRows) {
			// Each group is tested once; metrics, flat rates and sums derive from the hits.
			const groups = matchingGroups(bundle.rules, o)
			if (groups.length === 0) {
				continue
			}
			if (o.tenant_id === null) {
				exception('no_tenant', { ...ref, bundle_id: bundle.id })
				continue
			}
			if (o.kind === 'vm' && o.host_device_id === null) {
				exception('hostless_vm', { ...ref, tenant_id: o.tenant_id, bundle_id: bundle.id })
				continue
			}
			if (!contracted.has(`${o.tenant_id}:${bundle.id}`)) {
				if (ignoredTenants.has(o.tenant_id)) {
					continue
				}
				exception('not_contracted', {
					...ref,
					tenant_id: o.tenant_id,
					bundle_id: bundle.id,
				})
				continue
			}
			// Objects and flat rates list the object itself, a flat rate once per
			// line name of the groups it matches.
			const metrics = metricsOf(groups)
			const presenceLines = presenceLinesOf(groups)
			const objectLines = [
				...(metrics.has('objects') ? [{ metric: 'objects' as const, line_name: '' }] : []),
				...[...presenceLines].map((line_name) => ({
					metric: 'presence' as const,
					line_name,
				})),
			]
			for (const line of objectLines) {
				items.push({
					tenant_id: o.tenant_id,
					bundle_id: bundle.id,
					...line,
					item_type: type,
					item_id: String(o.id),
					ref_id: o.id,
					item_repr: o.name,
					detail:
						o.device_role_id === null ? null : (roleName.get(o.device_role_id) ?? null),
				})
			}
			for (const sumField of sumFieldsOf(groups)) {
				const parsed = parseFieldRef(sumField)
				const data = parsed ? o.module_data?.[parsed.module] : undefined
				if (!parsed || !data) {
					continue
				}
				const raw = data[parsed.field]
				const value = typeof raw === 'number' ? raw : null
				const line = {
					tenant_id: o.tenant_id,
					bundle_id: bundle.id,
					metric: 'sum' as const,
					line_name: sumField,
				}
				items.push({
					...line,
					item_type: type,
					item_id: String(o.id),
					ref_id: o.id,
					item_repr: o.name,
					detail: value === null ? null : String(value),
				})
				sums.set(lineKey(line), (sums.get(lineKey(line)) ?? 0) + (value ?? 0))
				if (value === null) {
					exception('sum_value_missing', {
						...ref,
						tenant_id: o.tenant_id,
						bundle_id: bundle.id,
					})
				}
			}
			if (o.kind === 'device' && metrics.has('active_ports')) {
				const line = {
					tenant_id: o.tenant_id,
					bundle_id: bundle.id,
					metric: 'active_ports' as const,
					line_name: '',
				}
				const entry = portDevices.get(lineKey(line)) ?? { ...line, ids: [] }
				entry.ids.push(o.id)
				portDevices.set(lineKey(line), entry)
			}
		}
	}

	// Ports: enabled network ports of the matched devices, connected or not.
	const portDeviceIds = [...new Set([...portDevices.values()].flatMap((e) => e.ids))]
	if (portDeviceIds.length > 0) {
		const ports = await db
			.select({
				id: interfaces.id,
				name: interfaces.name,
				device_id: devices.id,
				device_name: devices.name,
			})
			.from(interfaces)
			.innerJoin(devices, eq(devices.id, interfaces.device_id))
			.where(
				and(
					inArray(devices.id, portDeviceIds),
					eq(interfaces.enabled, true),
					isNull(interfaces.side),
					notInArray(interfaces.kind, NON_NETWORK_PORT_KINDS),
				),
			)
			.orderBy(asc(devices.name), asc(interfaces.id))
		// Grouped by device, so each line visits only its own devices' ports;
		// the query's position keeps a line's ports in query order.
		const portsByDevice = new Map<number, { at: number; port: (typeof ports)[number] }[]>()
		for (const [at, port] of ports.entries()) {
			const list = portsByDevice.get(port.device_id) ?? []
			list.push({ at, port })
			portsByDevice.set(port.device_id, list)
		}
		for (const entry of portDevices.values()) {
			const linePorts = entry.ids
				.flatMap((id) => portsByDevice.get(id) ?? [])
				.sort((a, b) => a.at - b.at)
			for (const { port: p } of linePorts) {
				items.push({
					tenant_id: entry.tenant_id,
					bundle_id: entry.bundle_id,
					metric: entry.metric,
					line_name: '',
					item_type: 'interface',
					item_id: String(p.id),
					ref_id: p.device_id,
					item_repr: `${p.device_name} · ${p.name}`,
					detail: null,
				})
			}
		}
	}

	// Counts: every metric of every contract, also when nothing was found.
	const perLine = new Map<string, number>()
	for (const i of items) {
		perLine.set(lineKey(i), (perLine.get(lineKey(i)) ?? 0) + 1)
	}
	const counts: CountRow[] = []
	for (const c of contracts) {
		const bundle = bundles.get(c.bundle_id)
		for (const config of bundle?.metrics ?? []) {
			const line = {
				tenant_id: c.tenant_id,
				bundle_id: c.bundle_id,
				metric: config.metric,
				line_name: config.name ?? '',
			}
			let quantity = perLine.get(lineKey(line)) ?? 0
			if (config.metric === 'base') {
				quantity = 1
			} else if (config.metric === 'sum') {
				// Whole units: values may have decimals.
				quantity = Math.ceil(sums.get(lineKey(line)) ?? 0)
			}
			counts.push({
				...c,
				bundle_name: bundle?.name ?? '',
				...line,
				quantity,
				lots: lotsOf(config, quantity),
				carried: false,
			})
		}
	}

	const contractedBundles = new Set(contracts.map((c) => c.bundle_id))
	return {
		bundles: bundleRows
			.filter((b) => contractedBundles.has(b.id) && b.metrics.length > 0)
			.map((b) => ({ id: b.id, name: b.name, metrics: b.metrics })),
		counts,
		items,
		exceptions,
	}
}
