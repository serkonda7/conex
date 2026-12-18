import type { Result } from 'better-result'
import type { JSX } from 'solid-js'
import { createSignal } from 'solid-js'
import type { DeviceListDevice } from '../../api/devices'
import { InlineError } from '../../components/feedback'
import { Modal } from '../../components/modal'
import { useAction } from '../../lib/resource'
import { DeviceAssignmentSearch } from '../devices/availability'

export interface RackDeviceDialogProps {
	title: string
	/** Rack tenant: only its devices are candidates. */
	tenant_id: number | null | undefined
	/** Start U mounting with the rack-mountable filter selected. */
	mountable: boolean
	/** Where a candidate already sits (e.g. its rack placement), shown as a note. */
	get_note: (device: DeviceListDevice) => string | undefined
	/** Places the device; the dialog stays open on error. */
	on_select: (device: DeviceListDevice) => Promise<Result<unknown, Error>>
	on_close: () => void
}

/** Picks an existing device to place at a free U or onto a shelf of the rack. */
export function RackDeviceDialog(props: RackDeviceDialogProps): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)

	async function select(device: DeviceListDevice): Promise<void> {
		if (save.pending()) {
			return
		}
		if (await save.run(() => props.on_select(device))) {
			props.on_close()
		}
	}

	return (
		<Modal title={props.title} class="object-selector" resizable on_close={props.on_close}>
			<DeviceAssignmentSearch
				tenant={props.tenant_id}
				initialFilters={{ mountable: props.mountable || undefined }}
				exclude={() => false}
				get_note={props.get_note}
				on_select={(device: DeviceListDevice) => void select(device)}
			/>
			<InlineError message={error()} alert />
		</Modal>
	)
}
