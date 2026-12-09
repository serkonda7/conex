import type { IntegrationProvider } from 'shared/src/schemas'
import { For, type JSX, Show } from 'solid-js'
import octojaIcon from '../assets/providers/octoja.png?url&no-inline'
import tanssIcon from '../assets/providers/tanss.png?url&no-inline'
import unifiIcon from '../assets/providers/unifi.png?url&no-inline'
import { t } from '../i18n'
import { providerLabel } from '../i18n/labels'
import { can } from '../lib/session'

/** Favicons of the providers' web UIs, bundled to avoid requests to their hosts. */
const PROVIDER_ICONS: Partial<Record<IntegrationProvider, string>> = {
	octoja: octojaIcon,
	tanss: tanssIcon,
	unifi: unifiIcon,
}

/** Page of a linked external record in a provider's web UI. */
export interface ExternalPage {
	provider: IntegrationProvider
	url: string
}

/** Bundled favicon of the provider; null when there is none. */
export function providerIcon(provider: IntegrationProvider): string | null {
	return PROVIDER_ICONS[provider] ?? null
}

/** Whether the role shows links into external systems (`external_links.view`). */
export function canSeeExternalLinks(): boolean {
	return can('external_links.view')
}

/**
 * Link to a page in an external system (new tab), led by that system's
 * favicon; nothing without `external_links.view`.
 */
export function ExternalSystemLink(props: {
	href: string
	label: string
	iconUrl: string | null
}): JSX.Element {
	return (
		<Show when={canSeeExternalLinks()}>
			<a
				class="external-system-link"
				href={props.href}
				target="_blank"
				rel="noopener noreferrer"
				title={t('common.openInExternal', { target: props.label })}
			>
				<Show when={props.iconUrl}>
					{(src: () => string) => <img src={src()} alt="" width="16" height="16" />}
				</Show>
				{props.label}
			</a>
		</Show>
	)
}

/** One link per external page, each in its own span (subheading parts). */
export function ExternalPageLinks(props: { pages: ExternalPage[] }): JSX.Element {
	return (
		<For each={canSeeExternalLinks() ? props.pages : []}>
			{(page: ExternalPage): JSX.Element => (
				<span>
					<ExternalSystemLink
						href={page.url}
						label={providerLabel(page.provider)}
						iconUrl={providerIcon(page.provider)}
					/>
				</span>
			)}
		</For>
	)
}
