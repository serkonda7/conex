import type { ExternalDeviceImport } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import { createEffect, createSignal, on, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceRow, fetch_device } from '../../api/devices'
import {
	type IntegrationProvider,
	import_external_device,
	type LinkBoardExternal,
} from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { Hint, NameField, SelectField } from '../../components/form'
import { Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { id_value } from '../../lib/form'
import { createRecord, createRows, useAction } from '../../lib/resource'
import { parseId } from '../../lib/router'
import { useDeviceTypeOptions } from '../device_types/options'
import { deviceRoleOptions } from '../device-roles/options'
import { HostField } from '../devices/vm_form'

type ImportKind = 'device' | 'vm'

export interface ImportDeviceDialogProps {
	provider: IntegrationProvider
	tenant_id: number
	row: LinkBoardExternal
	on_imported: () => void
	on_close: () => void
}

/**
 * Creates a conex device of the tenant from an external device and links the
 * two. External devices carry no conex device type or role, so both are
 * picked here: the type is preselected when one matches the external model,
 * the role follows the type's default. Serial, asset tag and status come
 * from the external device (server side). As a virtual machine it needs a
 * host device of the tenant instead of a type.
 */
export function ImportDeviceDialog(props: ImportDeviceDialogProps): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [name, setName] = createSignal(props.row.name.slice(0, 100))
	const [typeId, setTypeId] = createSignal(id_value(props.row.device_type_id))
	const [roleId, setRoleId] = createSignal('')
	const [kind, setKind] = createSignal<ImportKind>('device')
	const [hostId, setHostId] = createSignal<number | null>(null)
	const [host] = createRecord(hostId, fetch_device, setError)
	const { types, options: typeOptions, reload: reloadTypes } = useDeviceTypeOptions({}, setError)
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, setError)
	const save = useAction(setError)

	const defaultRoleOf = (id: string): string =>
		id_value((types() ?? []).find((type) => type.id === parseId(id))?.default_device_role_id)

	// The preselected type's default role, once the types have loaded.
	createEffect(
		on(types, () => {
			if (roleId() === '') {
				setRoleId(defaultRoleOf(typeId()))
			}
		}),
	)

	function handleTypeChange(value: string): void {
		const previous = defaultRoleOf(typeId())
		setTypeId(value)
		const next = defaultRoleOf(value)
		if (next && (!roleId() || roleId() === previous)) {
			setRoleId(next)
		}
	}

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const deviceTypeId = parseId(typeId())
		const deviceRoleId = parseId(roleId())
		const hostDeviceId = hostId()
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
				? hostDeviceId === null
					? null
					: { ...base, kind: 'vm', host_device_id: hostDeviceId }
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
		(kind() === 'vm' ? hostId() !== null : typeId() !== '')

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
				<Show
					when={kind() === 'vm'}
					fallback={
						<SelectField
							id="import-device-type"
							label={tp('entity.deviceType', 1)}
							required
							autofocus
							value={typeId()}
							onChange={handleTypeChange}
							options={typeOptions()}
							emptyLabel={t('common.selectPlaceholder')}
							add={{
								label: tp('entity.deviceType', 1),
								href: '/device-types/import',
							}}
							reload={reloadTypes}
						/>
					}
				>
					<HostField
						id="import-device-host"
						host={host()}
						hostId={hostId()}
						canHost={canHost}
						onChange={(device: DeviceRow | null) => setHostId(device?.id ?? null)}
						required
						tenantId={props.tenant_id}
					/>
				</Show>
				<SelectField
					id="import-device-role"
					label={tp('entity.deviceRole', 1)}
					required
					value={roleId()}
					onChange={setRoleId}
					options={deviceRoleOptions(roles() ?? [])}
					emptyLabel={t('common.selectPlaceholder')}
					add={{ label: tp('entity.deviceRole', 1), href: '/device-roles/add' }}
					reload={refetchRoles}
				/>
				<div class="modal-actions">
					<button type="submit" disabled={!ready() || save.pending()}>
						{t('integration.importToConex')}
					</button>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
