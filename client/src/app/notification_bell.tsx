/**
 * Bell in the top bar linking to the notification queue, with the number of
 * open notifications the user may act on. Reloaded on every navigation and
 * once a minute, as background tasks add them without the client knowing.
 */
import { IconBell } from '@tabler/icons-solidjs'
import { createEffect, type JSX, on, onCleanup, Show } from 'solid-js'
import { fetch_notification_count } from '../api/notifications'
import { tp } from '../i18n'
import { createRecord } from '../lib/resource'
import { path } from '../lib/router'

const REFRESH_MS = 60_000

export function NotificationBell(): JSX.Element {
	const [count, { refetch }] = createRecord(() => true, fetch_notification_count)
	createEffect(on(path, () => void refetch(), { defer: true }))
	const timer = setInterval(() => void refetch(), REFRESH_MS)
	onCleanup(() => clearInterval(timer))

	const open = (): number => count()?.open ?? 0
	const label = (): string =>
		open() > 0 ? tp('notifications.bellOpen', open()) : tp('entity.notification', 2)

	return (
		<a class="app-notification-bell" href="/notifications" title={label()} aria-label={label()}>
			<span aria-hidden="true" class="app-nav-icon">
				<IconBell size={20} />
			</span>
			<Show when={open() > 0}>
				<span class="app-notification-count" aria-hidden="true">
					{open() > 99 ? '99+' : open()}
				</span>
			</Show>
		</a>
	)
}
