import type { NotificationState } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import { type NotificationJson, set_notification_state } from '../../api/notifications'
import { t, tp } from '../../i18n'
import { notificationStateLabel, providerLabel } from '../../i18n/labels'
import { useAction } from '../../lib/resource'
import { contextTenantRows } from '../../lib/tenant_context'

/** What happened, in one line (e.g. "TANSS linked 3 objects on its own"). */
export function notificationMessage(n: NotificationJson): string {
	const provider = n.provider === null ? t('changelog.system') : providerLabel(n.provider)
	switch (n.kind) {
		case 'auto_linked':
			return tp('notifications.autoLinked', Number(n.params.count ?? n.subjects.length), {
				provider,
			})
	}
}

/** Name of the notification's tenant; a dash for shared data. */
export function notificationTenant(n: NotificationJson): string {
	if (n.tenant_id === null) {
		return '—'
	}
	return contextTenantRows().find((row) => row.id === n.tenant_id)?.name ?? `#${n.tenant_id}`
}

const STATE_BADGES: Record<NotificationState, string> = {
	open: 'badge badge-warning',
	done: 'badge badge-active',
}

export function NotificationStateBadge(props: { state: NotificationState }): JSX.Element {
	return <span class={STATE_BADGES[props.state]}>{notificationStateLabel(props.state)}</span>
}

/** "Mark done" on an open notification, "Reopen" on a done one. */
export function NotificationStateButton(props: {
	notification: NotificationJson
	setError: (message: string | null) => void
	class?: string
}): JSX.Element {
	const action = useAction(props.setError)
	const next = (): NotificationState => (props.notification.state === 'open' ? 'done' : 'open')
	return (
		<button
			type="button"
			class={props.class ?? 'btn-small'}
			disabled={action.pending()}
			onClick={(): void => {
				void action.run(() => set_notification_state([props.notification.id], next()))
			}}
		>
			{next() === 'done' ? t('notifications.markDone') : t('notifications.reopen')}
		</button>
	)
}
