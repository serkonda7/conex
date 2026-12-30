import type { ExternalDeviceImport } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import { createSignal, Show } from 'solid-js'
import type { DeviceRow } from '../../api/devices'
import {
	type IntegrationProvider,
	import_external_device,
	type LinkBoardExternal,
} from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { Hint, NameField, SelectField } from '../../components/form'
import { Modal, ModalFormActions } from '../../components/modal'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { useAction } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { HostField, type VmHost } from '../devices/vm_form'
import { createTypeRoleChoice } from './import_type_role'

type ImportKind = 'device' | 'vm'

export interface ImportDeviceDialogProps {
	provider: IntegrationProvider
	tenant_id: number
	row: LinkBoardExternal
	/** Device roles the integration matches; limits the roles and types offered. */
	scope_role_ids: readonly number[]
	on_imported: () => void
	on_close: () => void
}

/**
 * Creates a conex device of the tenant from an external device and links the
 * two. External devices carry no conex device type or role, so both are
 * picked here: the type is preselected when one matches the external model,
 * the role follows the type's default. Serial, device ID and status come
 * from the external device (server side). As a virtual machine it needs a
 * host device or cluster of the tenant instead of a type.
 */
export function ImportDeviceDialog(props: ImportDeviceDialogProps): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [name, setName] = createSignal(props.row.name.slice(0, 100))
	const { typeId, roleId, roles, TypeField, RoleField } = createTypeRoleChoice(
		() => props.row.device_type_id,
		setError,
		() => props.scope_role_ids,
	)
	const [kind, setKind] = createSignal<ImportKind>('device')
	const [host, setHost] = createSignal<VmHost | null>(null)
	const save = useAction(setError)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const deviceTypeId = parseId(typeId())
		const deviceRoleId = parseId(roleId())
		const vmHost = host()
		if (!ready() || deviceRoleId === null) {
			return
		}
		const base = {
			tenant_id: props.tenant_id,
			external_id: props.row.external_id,
			name: name().trim(),
			device_role_id: deviceRoleId,
		}
		const input: ExternalDeviceImport | null =
			kind() === 'vm'
				? vmHost === null
					? null
					: {
							...base,
							kind: 'vm',
							host_device_id: vmHost.kind === 'device' ? vmHost.id : null,
							cluster_id: vmHost.kind === 'cluster' ? vmHost.id : null,
						}
				: deviceTypeId === null
					? null
					: { ...base, kind: 'device', device_type_id: deviceTypeId }
		if (input === null) {
			return
		}
		const imported = await save.run(() => import_external_device(props.provider, input))
		if (imported) {
			props.on_imported()
		}
	}

	const ready = (): boolean =>
		roleId() !== '' &&
		name().trim() !== '' &&
		(kind() === 'vm' ? host() !== null : typeId() !== '')

	const canHost = (device: DeviceRow): boolean =>
		device.tenant_id === props.tenant_id &&
		(roles() ?? []).some((role) => role.id === device.device_role_id && role.can_host_vms === 1)

	const source = (): string =>
		[props.row.detail, props.row.serial].filter((v) => v !== null && v !== '').join(' · ')

	return (
		<Modal
			title={t('integration.importDeviceTitle', { name: props.row.name })}
			class="import-device-dialog"
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSave}>
				<SelectField
					id="import-device-kind"
					label={t('integration.importKind')}
					value={kind()}
					onChange={(value: string) => setKind(value === 'vm' ? 'vm' : 'device')}
					options={[
						{ value: 'device', label: tp('entity.device', 1) },
						{ value: 'vm', label: tp('entity.virtualMachine', 1) },
					]}
					hint={
						source() === '' ? undefined : (
							<Hint>
								{t('integration.importDeviceSource', {
									provider: providerLabel(props.provider),
									source: source(),
								})}
							</Hint>
						)
					}
				/>
				<NameField id="import-device-name" value={name()} onInput={setName} />
				<Show when={kind() === 'vm'} fallback={<TypeField />}>
					<HostField
						id="import-device-host"
						hostName={host()?.name}
						hasHost={host() !== null}
						canHost={canHost}
						onChange={setHost}
						required
						tenantId={props.tenant_id}
					/>
				</Show>
				<RoleField />
				<ModalFormActions
					disabled={!ready() || save.pending()}
					submitLabel={t('integration.importToConex')}
					on_close={props.on_close}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
