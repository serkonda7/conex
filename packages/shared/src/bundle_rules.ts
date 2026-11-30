/**
 * Matching of managed-bundle rules (`BundleRules`) against a device, VM or
 * employee.
 * Pure, so the server (billing, preview, device service) and tests share it.
 */
import type { BUNDLE_RULE_KINDS, BundleRuleCondition, BundleRules } from './schemas'

/** What a rule condition can test of a device, VM or employee. */
export interface BundleRuleSubject {
	kind: (typeof BUNDLE_RULE_KINDS)[number]
	/** The object's role and all its ancestor roles; none for employees. */
	role_ids: readonly number[]
	device_type_id: number | null
	manufacturer_id: number | null
	/** Of the device, or of the host device of a VM. */
	site_id: number | null
	name: string
	/** Devices and VMs only (null for employees). */
	backed_up: boolean | null
	/** Employees only (null for devices and VMs). */
	m365_linked: boolean | null
}

type IdField = Extract<BundleRuleCondition, { ids: number[] }>['field']

/** The subject's ids of an id field (none when it has no value). */
function idsOf(field: IdField, s: BundleRuleSubject): readonly number[] {
	if (field === 'device_role') {
		return s.role_ids
	}
	const value = {
		device_type: s.device_type_id,
		manufacturer: s.manufacturer_id,
		site: s.site_id,
	}[field]
	return value === null ? [] : [value]
}

export function matchesCondition(c: BundleRuleCondition, s: BundleRuleSubject): boolean {
	switch (c.field) {
		case 'kind':
			return s.kind === c.value
		// A field the subject's kind lacks (null) matches neither yes nor no.
		case 'backed_up':
		case 'm365_linked':
			return s[c.field] === c.value
		case 'name': {
			const name = s.name.toLocaleLowerCase()
			const text = c.value.toLocaleLowerCase()
			switch (c.op) {
				case 'contains':
					return name.includes(text)
				case 'not_contains':
					return !name.includes(text)
				case 'starts_with':
					return name.startsWith(text)
				case 'ends_with':
					return name.endsWith(text)
			}
			return false
		}
		default: {
			const wanted = new Set(c.ids)
			const hit = idsOf(c.field, s).some((id) => wanted.has(id))
			return c.op === 'in' ? hit : !hit
		}
	}
}

/** Whether a group asks for employees (`kind is employee`): they are opt-in. */
function wantsEmployees(group: readonly BundleRuleCondition[]): boolean {
	return group.some((c) => c.field === 'kind' && c.value === 'employee')
}

/**
 * Some group whose conditions all hold; no group matches nothing. Employees
 * match only groups with `kind is employee`.
 */
export function matchesBundleRules(rules: BundleRules, s: BundleRuleSubject): boolean {
	return rules.some(
		(group) =>
			(s.kind !== 'employee' || wantsEmployees(group)) &&
			group.every((c) => matchesCondition(c, s)),
	)
}

/** Ids a rule set references in `field`, e.g. to block deleting a role in use. */
export function ruleIds(rules: BundleRules, field: IdField): number[] {
	return rules.flatMap((group) =>
		group.flatMap((c) => (c.field === field && 'ids' in c ? c.ids : [])),
	)
}
