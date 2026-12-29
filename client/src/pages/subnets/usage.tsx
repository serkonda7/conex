import type { SubnetStatus, SubnetUsageJson } from 'shared/src/types'
import { type JSX, Show } from 'solid-js'
import { t, tp } from '../../i18n'
import { subnetStatusLabel } from '../../i18n/labels'

const STATUS_BADGES: Record<SubnetStatus, string> = {
	active: 'badge badge-active',
	container: 'badge',
	reserved: 'badge badge-planned',
	deprecated: 'badge badge-inactive',
}

export function SubnetStatusBadge(props: { status: SubnetStatus }): JSX.Element {
	return <span class={STATUS_BADGES[props.status]}>{subnetStatusLabel(props.status)}</span>
}

/** Occupancy bar with the free addresses; just their number in use where a share means nothing (IPv6). */
export function SubnetUsage(props: { usage: SubnetUsageJson }): JSX.Element {
	return (
		<Show
			when={props.usage.size !== null}
			fallback={tp('subnet.assignedCount', props.usage.assigned)}
		>
			<span
				class="subnet-usage"
				classList={{
					'subnet-usage-high': props.usage.percent >= 80,
					'subnet-usage-full': props.usage.percent >= 95,
				}}
			>
				<span class="subnet-usage-bar" aria-hidden="true">
					<span style={{ width: `${props.usage.percent}%` }} />
				</span>
				{t('subnet.usageText', {
					percent: Math.round(props.usage.percent),
					free: props.usage.free ?? 0,
				})}
			</span>
		</Show>
	)
}
