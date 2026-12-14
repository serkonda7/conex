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
	/** Remote desktop page of the record, if the provider offers one. */
	remote_url?: string | null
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

/** Monitor with a play triangle (remote desktop), Tabler outline style. */
function RemoteDesktopIcon(): JSX.Element {
	return (
		<svg
			viewBox="0 0 24 24"
			width="16"
			height="16"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M3 5a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z" />
			<path d="M7 20h10" />
			<path d="M10.5 7.5v5l4 -2.5z" />
		</svg>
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
					<Show when={page.remote_url}>
						{(href: () => string) => (
							<a
								class="external-system-link external-remote-link"
								href={href()}
								target="_blank"
								rel="noopener noreferrer"
								title={t('common.remoteAccessIn', {
									target: providerLabel(page.provider),
								})}
							>
								<RemoteDesktopIcon />
								{t('common.remoteAccess')}
							</a>
						)}
					</Show>
				</span>
			)}
		</For>
	)
}
