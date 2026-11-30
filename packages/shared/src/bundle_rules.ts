/**
 * Matching of managed-bundle rules (`BundleRules`) against a device, VM or
 * employee.
 * Pure, so the server (billing, preview, device service) and tests share it.
 */
import {
	BILLING_METRICS,
	type BillingMetricConfig,
	type BUNDLE_RULE_KINDS,
	type BundleRuleCondition,
	type BundleRuleGroup,
	type BundleRules,
	type ObjectBillingMetric,
} from './schemas'

/** What a rule condition can test of a device, VM or employee. */
export interface BundleRuleSubject {
	kind: (typeof BUNDLE_RULE_KINDS)[number]
	/** The object's role and all its ancestor roles; none for employees. */
	role_ids: readonly number[]
	/** Devices and VMs only (null for employees). */
	backed_up: boolean | null
	/** Employees only (null for devices and VMs). */
	m365_linked: boolean | null
}

type IdField = Extract<BundleRuleCondition, { ids: number[] }>['field']

export function matchesCondition(c: BundleRuleCondition, s: BundleRuleSubject): boolean {
	switch (c.field) {
		case 'kind':
			return s.kind === c.value
		// A field the subject's kind lacks (null) matches neither yes nor no.
		case 'backed_up':
		case 'm365_linked':
			return s[c.field] === c.value
		default: {
			const wanted = new Set(c.ids)
			// `device_role` is the only id field.
			const hit = s.role_ids.some((id) => wanted.has(id))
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

/**
 * Every metric a bundle bills, in `BILLING_METRICS` order: the object
 * metrics of its rule groups and its contract metrics.
 */
export function bundleMetrics(
	contractMetrics: readonly BillingMetricConfig[],
	rules: BundleRules,
): BillingMetricConfig[] {
	const used = new Set<string>(rules.flatMap((group) => group.metrics))
	return BILLING_METRICS.flatMap((metric) => {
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
