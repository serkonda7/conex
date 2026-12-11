/**
 * Matching of managed-bundle rules (`BundleRules`) against a device, VM or
 * employee.
 * Pure, so the server (billing, preview, device service) and tests share it.
 */
import {
	BILLING_METRICS,
	type BillingLineMetricConfig,
	type BUNDLE_RULE_KINDS,
	type BundleRuleCondition,
	type BundleRuleGroup,
	type BundleRules,
	type ModuleKey,
	type ObjectBillingMetric,
	SUM_STEP_DEFAULT,
} from './schemas'

/** What a rule condition can test of a device, VM or employee. */
export interface BundleRuleSubject {
	kind: (typeof BUNDLE_RULE_KINDS)[number]
	/** The object's role and all its ancestor roles; none for employees. */
	role_ids: readonly number[]
	/** Of the device's type; null for VMs and employees. */
	manufacturer_id: number | null
	/** Keys of the attached modules; devices and VMs only (null for employees). */
	modules: readonly ModuleKey[] | null
	/** Employees only (null for devices and VMs). */
	m365_linked: boolean | null
}

type IdField = Extract<BundleRuleCondition, { ids: number[] }>['field']

/** The subject's ids of an id field (none when it has no value). */
function idsOf(field: IdField, s: BundleRuleSubject): readonly number[] {
	if (field === 'device_role') {
		return s.role_ids
	}
	return s.manufacturer_id === null ? [] : [s.manufacturer_id]
}

export function matchesCondition(c: BundleRuleCondition, s: BundleRuleSubject): boolean {
	switch (c.field) {
		case 'kind':
			return s.kind === c.value
		// A field the subject's kind lacks (null) matches neither yes nor no.
		case 'module':
			return s.modules !== null && s.modules.includes(c.value) === (c.op === 'has')
		case 'm365_linked':
			return s[c.field] === c.value
		default: {
			const wanted = new Set(c.ids)
			const hit = idsOf(c.field, s).some((id) => wanted.has(id))
			return c.op === 'in' ? hit : !hit
		}
	}
}

/** Whether a group asks for employees (`kind is employee`): they are opt-in. */
function wantsEmployees(group: BundleRuleGroup): boolean {
	return group.conditions.some((c) => c.field === 'kind' && c.value === 'employee')
}

/**
 * Whether all conditions of the group hold. Employees match only groups
 * with `kind is employee`.
 */
export function matchesGroup(group: BundleRuleGroup, s: BundleRuleSubject): boolean {
	return (
		(s.kind !== 'employee' || wantsEmployees(group)) &&
		group.conditions.every((c) => matchesCondition(c, s))
	)
}

/** Some group matches; no group matches nothing. */
export function matchesBundleRules(rules: BundleRules, s: BundleRuleSubject): boolean {
	return rules.some((group) => matchesGroup(group, s))
}

/** Object metrics the matching groups bill `s` as. */
export function matchedMetrics(rules: BundleRules, s: BundleRuleSubject): Set<ObjectBillingMetric> {
	return new Set(rules.flatMap((group) => (matchesGroup(group, s) ? group.metrics : [])))
}

/** Line name of a group's flat rate: its custom name, or empty for the metric's own. */
export function presenceLine(group: BundleRuleGroup): string {
	return group.presence_name ?? ''
}

/** Flat-rate lines (`presenceLine`) the matching groups bill `s` in. */
export function matchedPresenceLines(rules: BundleRules, s: BundleRuleSubject): Set<string> {
	return new Set(
		rules
			.filter((group) => group.metrics.includes('presence') && matchesGroup(group, s))
			.map(presenceLine),
	)
}

/** Fields (`module.field`) the matching groups bill the sum of for `s`. */
export function matchedSumFields(rules: BundleRules, s: BundleRuleSubject): Set<string> {
	return new Set(
		rules.flatMap((group) =>
			group.sum_field !== undefined && matchesGroup(group, s) ? [group.sum_field] : [],
		),
	)
}

/**
 * Every line a bundle bills, in `BILLING_METRICS` order: the object metrics
 * of its rule groups and its contract metrics. `presence` gives a line per
 * flat-rate name, the unnamed one first, then by first use; `sum` a line
 * per summed field, by first use.
 */
export function bundleMetrics(
	contractMetrics: readonly BillingLineMetricConfig[],
	rules: BundleRules,
): BillingLineMetricConfig[] {
	const used = new Set<string>(rules.flatMap((group) => group.metrics))
	const presence = [
		...new Set(rules.filter((group) => group.metrics.includes('presence')).map(presenceLine)),
	].sort((a, b) => Number(a !== '') - Number(b !== ''))
	const sums = new Map<string, number>()
	for (const group of rules) {
		if (group.sum_field !== undefined && !sums.has(group.sum_field)) {
			sums.set(group.sum_field, group.sum_step ?? SUM_STEP_DEFAULT)
		}
	}
	return BILLING_METRICS.flatMap((metric): BillingLineMetricConfig[] => {
		if (metric === 'presence') {
			return presence.map((name) => (name === '' ? { metric } : { metric, name }))
		}
		if (metric === 'sum') {
			return [...sums].map(([name, step]) => ({ metric, name, step }))
		}
		const config = contractMetrics.find((m) => m.metric === metric)
		return config ? [config] : used.has(metric) ? [{ metric }] : []
	})
}

/** Ids a rule set references in `field`, e.g. to block deleting a role in use. */
export function ruleIds(rules: BundleRules, field: IdField): number[] {
	return rules.flatMap((group) =>
		group.conditions.flatMap((c) => (c.field === field && 'ids' in c ? c.ids : [])),
	)
}
