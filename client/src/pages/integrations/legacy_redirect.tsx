/** Old bookmarks of the matching and data consistency pages, sent to /integrations. */
import { FINDING_KINDS, type FindingKind } from 'shared/src/schemas'
import { type JSX, onMount } from 'solid-js'
import { navigate, parseId, queryParam, routeAnchor } from '../../lib/router'
import { workspaceHref } from './workspace_href'

/** /integrations/matching#devices[/external] */
export function MatchingRedirect(): JSX.Element {
	const [kinds = '', section] = routeAnchor().split('/')
	onMount(() =>
		navigate(
			section === 'external'
				? `/integrations?type=missing#${kinds}`
				: `/integrations#${kinds || 'tenants'}/links`,
			{ replace: true },
		),
	)
	return null
}

/** /integrations/report?tenant=&kind=#<provider> */
export function ReportRedirect(): JSX.Element {
	const kind = queryParam('kind')
	const href = workspaceHref({
		provider: routeAnchor(),
		tenant: parseId(queryParam('tenant')),
		finding: (FINDING_KINDS as readonly string[]).includes(kind)
			? (kind as FindingKind)
			: undefined,
	})
	onMount(() => navigate(href, { replace: true }))
	return null
}
