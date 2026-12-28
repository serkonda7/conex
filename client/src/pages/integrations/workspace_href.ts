import type { FindingKind } from 'shared/src/schemas'
import { issueType } from './findings'

/** Open issues on /integrations, narrowed to an integration, tenant and kind of finding. */
export function workspaceHref(opts: {
	provider: string
	tenant: number | null
	finding?: FindingKind
}): string {
	const query = new URLSearchParams()
	if (opts.tenant !== null) {
		query.set('tenant', String(opts.tenant))
	}
	if (opts.provider !== '') {
		query.set('provider', opts.provider)
	}
	if (opts.finding !== undefined) {
		query.set('type', issueType(opts.finding))
	}
	const kind = ['device', 'employee', 'site'].find((k) => opts.finding?.startsWith(`${k}_`))
	const search = query.toString()
	return `/integrations${search === '' ? '' : `?${search}`}${kind ? `#${kind}s` : ''}`
}
