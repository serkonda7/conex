import { UNKNOWN_DEVICE_TYPE_KEY, type UnknownNeighbor } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import { createSignal } from 'solid-js'
import { import_unifi_neighbor } from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { Hint, NameField } from '../../components/form'
import { Modal, ModalFormActions } from '../../components/modal'
import { t } from '../../i18n'
import { useAction } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { createTypeRoleChoice } from './import_type_role'

export interface ImportNeighborDialogProps {
	/** Switch the neighbor is connected to, and its one-based port number. */
	device_id: number
	device_name: string
	port_number: number
	/** The switch port is cabled in conex, so no connection is created. */
	cabled: boolean
	neighbor: UnknownNeighbor
	on_close: () => void
}

/**
 * Creates the device UniFi sees on a switch port and connects it. Without a
 * type matching its UniFi model, the built-in unknown type is preselected.
 */
export function ImportNeighborDialog(props: ImportNeighborDialogProps): JSX.Element {
	const mac = (): string => (props.neighbor.mac.match(/../g) ?? []).join(':')
	const [error, setError] = createSignal<string | null>(null)
	const [name, setName] = createSignal((props.neighbor.name ?? mac()).slice(0, 100))
	const { typeId, roleId, TypeField, RoleField } = createTypeRoleChoice(
		(types) =>
			props.neighbor.device_type_id ??
			types.find((type) => type.key === UNKNOWN_DEVICE_TYPE_KEY)?.id,
		setError,
	)
	const save = useAction(setError)

	const ready = (): boolean => name().trim() !== '' && typeId() !== '' && roleId() !== ''

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const deviceTypeId = parseId(typeId())
		const deviceRoleId = parseId(roleId())
		if (!ready() || deviceTypeId === null || deviceRoleId === null) {
			return
		}
		const imported = await save.run(() =>
			import_unifi_neighbor({
				device_id: props.device_id,
				port_number: props.port_number,
				mac: props.neighbor.mac,
				name: name().trim(),
				device_type_id: deviceTypeId,
				device_role_id: deviceRoleId,
			}),
		)
		if (imported) {
			props.on_close()
		}
	}

	return (
		<Modal
			title={t('integration.importDeviceTitle', { name: props.neighbor.name ?? mac() })}
			class="import-device-dialog"
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSave}>
				<Hint>
					{t('integration.importNeighborSource', {
						device: props.device_name,
						port: props.port_number,
						mac: mac(),
					})}
				</Hint>
				{props.cabled && <Hint>{t('integration.importNeighborCabled')}</Hint>}
				<NameField id="import-device-name" value={name()} onInput={setName} />
				<TypeField />
				<RoleField />
				<ModalFormActions
					disabled={!ready() || save.pending()}
					submitLabel={t('integration.importDevice')}
					on_close={props.on_close}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
