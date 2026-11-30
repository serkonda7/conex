/**
 * Matching of managed-bundle rules (`BundleRules`) against a device or VM.
 * Pure, so the server (billing, preview, device service) and tests share it.
 */
import type { BundleRuleCondition, BundleRules } from './schemas'

/** What a rule condition can test of a device or VM. */
export interface BundleRuleSubject {
	kind: 'device' | 'vm'
	/** The object's role and all its ancestor roles. */
	role_ids: readonly number[]
	device_type_id: number | null
	manufacturer_id: number | null
	/** Of the device, or of the host device of a VM. */
	site_id: number | null
	name: string
	backed_up: boolean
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
		case 'backed_up':
			return s.backed_up === c.value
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

/** Some group whose conditions all hold; no group matches nothing. */
export function matchesBundleRules(rules: BundleRules, s: BundleRuleSubject): boolean {
	return rules.some((group) => group.every((c) => matchesCondition(c, s)))
}

/** Ids a rule set references in `field`, e.g. to block deleting a role in use. */
export function ruleIds(rules: BundleRules, field: IdField): number[] {
	return rules.flatMap((group) =>
		group.flatMap((c) => (c.field === field && 'ids' in c ? c.ids : [])),
	)
}
