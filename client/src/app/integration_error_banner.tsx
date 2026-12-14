/**
 * Banner above every page for users with `integrations.manage` while an
 * enabled integration (or the calendar sync) failed to sign in or sync,
 * linking each failing one to its detail page. Reloaded on every navigation
 * and once a minute, so a fixed integration drops out soon.
 */
import { IconAlertTriangle } from '@tabler/icons-solidjs'
import { createEffect, For, type JSX, on, onCleanup, Show } from 'solid-js'
import { type CalendarSyncConfigJson, fetch_calendar_sync_config } from '../api/calendar_sync'
import { fetch_integrations, type IntegrationJson } from '../api/integrations'
import { t } from '../i18n'
import { providerLabel } from '../i18n/labels'
import { createRecord, createRowsFor } from '../lib/resource'
import { path } from '../lib/router'
import { can, canGlobal } from '../lib/session'

const REFRESH_MS = 60_000

/** Enabled, but the login or the latest sync failed (as on /integrations). */
function failing(integration: IntegrationJson): boolean {
	return (
		integration.enabled &&
		(integration.last_error !== null || integration.last_sync?.state === 'error')
	)
}

/** Same check as the calendar sync card (kept here: pages load lazily). */
function calendarFailing(config: CalendarSyncConfigJson): boolean {
	return (
		config.configured &&
		config.enabled &&
		(config.last_error !== null || config.last_run?.state === 'error')
	)
}

interface FailingItem {
	label: string
	href: string
	error: string | null
}

/** "Integration error: …" with a link per failing integration. */
export function IntegrationErrorBanner(): JSX.Element {
	const [integrations, { refetch: refetchIntegrations }] = createRowsFor(
		() => can('integrations.manage'),
		fetch_integrations,
	)
	// The calendar sync builds on the TANSS credentials (as on /integrations).
	const [calendar, { refetch: refetchCalendar }] = createRecord(
		() =>
			canGlobal('integrations.manage') &&
			(integrations() ?? []).some((i) => i.provider === 'tanss'),
		fetch_calendar_sync_config,
	)

	function refresh(): void {
		if (can('integrations.manage')) {
			void refetchIntegrations()
			void refetchCalendar()
		}
	}

	createEffect(on(path, refresh, { defer: true }))
	const timer = setInterval(refresh, REFRESH_MS)
	onCleanup(() => clearInterval(timer))

	const items = (): FailingItem[] => {
		const list: FailingItem[] = (integrations() ?? []).filter(failing).map((i) => ({
			label: providerLabel(i.provider),
			href: `/integrations/${i.id}`,
			error: i.last_error ?? i.last_sync?.error ?? null,
		}))
		const config = calendar()
		if (config && calendarFailing(config)) {
			list.push({
				label: t('calendarSync.title'),
				href: '/integrations/calendar-sync',
				error: config.last_error ?? config.last_run?.error ?? null,
			})
		}
		return list
	}

	return (
		<Show when={can('integrations.manage') && items().length > 0}>
			<div class="integration-error-banner" role="alert">
				<IconAlertTriangle size={18} aria-hidden="true" />
				<span class="integration-error-banner-text">
					{t('integrationErrors.banner')}{' '}
					<For each={items()}>
						{(item: FailingItem, index: () => number): JSX.Element => (
							<>
								{index() > 0 ? ', ' : ''}
								<a href={item.href} title={item.error ?? undefined}>
									{item.label}
								</a>
							</>
						)}
					</For>
				</span>
			</div>
		</Show>
	)
}
