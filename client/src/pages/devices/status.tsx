import type { JSX } from 'solid-js'
import { deviceStatusLabel } from '../../i18n/labels'

/** Localized lifecycle status of a device or virtual machine. */
export function DeviceStatusBadge(props: { status: string }): JSX.Element {
	return <span class={`badge badge-${props.status}`}>{deviceStatusLabel(props.status)}</span>
}
