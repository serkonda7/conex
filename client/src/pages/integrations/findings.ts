/** Grouping of consistency findings: one entry per object, over all integrations. */
import type { FindingKind, IntegrationFinding, IntegrationReport } from 'shared/src/schemas'
import type { IntegrationJson, IntegrationProvider } from '../../api/integrations'
import type { Kind } from './boards'

/** What kind of work a finding is; the issue filter of the open list. */
export const ISSUE_TYPES = [
	'suggestion',
	'data',
	'status',
	'assignment',
	'port',
	'connection',
	'missing',
	'gone',
] as const

export type IssueType = (typeof ISSUE_TYPES)[number]

const ISSUE_TYPE_OF: Record<FindingKind, IssueType> = {
	tenant_unlinked: 'missing',
	site_unlinked: 'missing',
	tenant_missing_in_conex: 'missing',
	tenant_stale: 'gone',
	tenant_inactive: 'status',
	tenant_customer_number_mismatch: 'data',
	tenant_domain_unverified: 'data',
	device_missing_in_conex: 'missing',
	device_missing_in_external: 'missing',
	device_suggestion: 'suggestion',
	device_stale: 'gone',
	device_mismatch: 'data',
	device_assignment_mismatch: 'assignment',
	device_status_mismatch: 'status',
	device_port_mismatch: 'port',
	device_connection_mismatch: 'connection',
	employee_missing_in_conex: 'missing',
	employee_missing_in_external: 'missing',
	employee_suggestion: 'suggestion',
	employee_stale: 'gone',
	employee_mismatch: 'data',
	employee_assignment_mismatch: 'assignment',
	employee_status_mismatch: 'status',
	employee_inactive_in_external: 'status',
	priority_tag_missing: 'missing',
}

export function issueType(kind: FindingKind): IssueType {
	return ISSUE_TYPE_OF[kind]
}

export function parseIssueType(raw: string): IssueType | '' {
	return (ISSUE_TYPES as readonly string[]).includes(raw) ? (raw as IssueType) : ''
}

/** One finding with the integration that reported it. */
export interface Issue {
	key: string
	integration: IntegrationJson
	provider: IntegrationProvider
	kind: Kind
	finding: IntegrationFinding
}

/** An object with its open issues in every integration. */
export interface IssueGroup {
	key: string
	name: string
	/** Detail page; null for objects only known externally. */
	href: string | null
	kind: Kind
	tenant_id: number | null
	tenant_name: string | null
	issues: Issue[]
}

function kindOf(finding: IntegrationFinding, integration: IntegrationJson): Kind {
	if (finding.kind.startsWith('device_')) {
		return 'device'
	}
	if (finding.kind.startsWith('employee_')) {
		return 'employee'
	}
	return finding.kind !== 'priority_tag_missing' && integration.capabilities.link_level === 'site'
		? 'site'
		: 'tenant'
}

function issueKey(f: IntegrationFinding, provider: IntegrationProvider): string {
	return [
		provider,
		f.kind,
		f.tenant_id,
		f.site_id,
		f.device_id,
		f.employee_id,
		f.external_id,
		f.field,
		f.port_number,
		f.local,
	].join('|')
}

export function issuesOf(report: IntegrationReport, integration: IntegrationJson): Issue[] {
	return report.findings.map((finding) => ({
		key: issueKey(finding, integration.provider),
		integration,
		provider: integration.provider,
		kind: kindOf(finding, integration),
		finding,
	}))
}

/** `next` with the objects of `prev` for issues that did not change. */
export function keepIssues(prev: Issue[], next: Issue[]): Issue[] {
	const content = (issue: Issue): string =>
		JSON.stringify([issue.finding, issue.integration.capabilities])
	const known = new Map(prev.map((issue) => [issue.key, issue]))
	return next.map((issue) => {
		const old = known.get(issue.key)
		return old && content(old) === content(issue) ? old : issue
	})
}

/** conex object of an issue; null when the object only exists externally. */
export function localObject({
	kind,
	finding: f,
}: Issue): { id: number; name: string; href: string } | null {
	const [id, name] =
		kind === 'device'
			? [f.device_id, f.device_name]
			: kind === 'employee'
				? [f.employee_id, f.employee_name]
				: kind === 'site'
					? [f.site_id, f.site_name]
					: [f.tenant_id, f.tenant_name]
	return id === null ? null : { id, name: name ?? `#${id}`, href: `/${kind}s/${id}` }
}

/** Issues by object: tenants and sites first (they block the rest), then by name. */
export function groupIssues(issues: Issue[]): IssueGroup[] {
	const groups = new Map<string, IssueGroup>()
	for (const issue of issues) {
		const local = localObject(issue)
		const f = issue.finding
		const key = local
			? `${issue.kind}:${local.id}`
			: `${issue.provider}:${issue.kind}:${f.external_id ?? f.local}`
		const group = groups.get(key)
		if (group) {
			group.issues.push(issue)
			continue
		}
		groups.set(key, {
			key,
			name: local?.name ?? f.external_name ?? f.external_id ?? f.local ?? '—',
			href: local?.href ?? null,
			kind: issue.kind,
			tenant_id: f.tenant_id,
			tenant_name: f.tenant_name,
			issues: [issue],
		})
	}
	const rank = (group: IssueGroup): number =>
		group.kind === 'tenant' || group.kind === 'site' ? 0 : 1
	return [...groups.values()].sort(
		(a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }),
	)
}

/** Suggestions with one candidate on each side: safe to accept in bulk. */
export function clearSuggestions(issues: Issue[]): Issue[] {
	const suggestions = issues.filter((i) => issueType(i.finding.kind) === 'suggestion')
	const counts = new Map<string, number>()
	const localKey = (i: Issue): string => `${i.provider}:${i.kind}:${localObject(i)?.id}`
	const externalKey = (i: Issue): string => `${i.provider}:${i.kind}>${i.finding.external_id}`
	for (const issue of suggestions) {
		for (const key of [localKey(issue), externalKey(issue)]) {
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
	}
	return suggestions.filter(
		(i) => counts.get(localKey(i)) === 1 && counts.get(externalKey(i)) === 1,
	)
}
