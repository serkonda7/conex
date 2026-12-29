import { Result } from 'better-result'
import { formatDeviceId } from 'shared/src/schemas'
import type { DeviceFace, DeviceStatus } from 'shared/src/types'
import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceRow, fetch_device, update_device } from '../../api/devices'
import {
	DescriptionField,
	FormPage,
	FormSection,
	NameField,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import {
	type FormValues,
	id_value,
	parsePosition,
	submit_form,
	text,
	useEntityForm,
	validPosition,
} from '../../lib/form'
import { createRows } from '../../lib/resource'
import { parseId, useFormReturnRoute } from '../../lib/router'
import { useDeviceTypeOptions } from '../device_types/options'
import { deviceRoleOptions } from '../device-roles/options'
import { DeviceStatusField } from './add'
import { DeviceIdField } from './device_id_field'
import { DeviceAssignmentFields } from './employee_assignment'
import { PlacementField, placementIds, placementRackId, placementValue } from './placement'
import { RackMountField } from './rack_mount'
import { TemplateSyncDialog } from './template_sync_dialog'

/**
 * /devices/:id/edit — device edit form. Saves back to the device list when
 * opened from it, else to the detail page.
 *
 * Picking another device type opens the template sync review, which applies
 * the switch (and the port changes) right away, apart from Save.
 *
 * Shares its layout (sections, field order, rack mount row) with the add
 * form in `add.tsx`, so a device looks the same while created and edited;
 * keep the two in sync.
 */
export function DeviceEditPage(props: { id: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [serial, setSerial] = createSignal('')
	const [warrantyEnd, setWarrantyEnd] = createSignal('')
	const [deviceId, setDeviceId] = createSignal('')
	const [status, setStatus] = createSignal<DeviceStatus>('active')
	const [typeId, setTypeId] = createSignal('')
	/** The type picked but not yet switched to; its review dialog is open. */
	const [switchingTo, setSwitchingTo] = createSignal<number | null>(null)
	const [roleId, setRoleId] = createSignal('')
	/** The stored role, so a switch only overwrites the role field if it changed it. */
	let storedRoleId = ''
	const [placement, setPlacement] = createSignal('')
	const [face, setFace] = createSignal('')
	const [positionU, setPositionU] = createSignal('')
	const [tenantId, setTenantId] = createSignal('')
	const [employeeIds, setEmployeeIds] = createSignal<string[]>([])
	const form = useEntityForm({
		id: props.id,
		load: fetch_device,
		fill: (row: DeviceRow) => {
			setName(row.name)
			setDescription(row.description ?? '')
			setSerial(row.serial ?? '')
			setWarrantyEnd(row.warranty_end ?? '')
			setDeviceId(formatDeviceId(row.device_id ?? ''))
			setStatus(row.status)
			setTypeId(id_value(row.device_type_id))
			setRoleId(id_value(row.device_role_id))
			storedRoleId = id_value(row.device_role_id)
			setPlacement(placementValue(row))
			setFace(row.face ?? '')
			setPositionU(id_value(row.position_u))
			setTenantId(id_value(row.tenant_id))
			setEmployeeIds(row.employee_ids.map(String))
		},
	})
	const [roles] = createRows(fetch_device_roles, form.setError)
	const {
		types,
		options: typeOptions,
		reload: reloadTypes,
	} = useDeviceTypeOptions({}, form.setError)
	const backTo = useFormReturnRoute('/devices', props.id)

	function handleTypeChange(value: string): void {
		const id = parseId(value)
		if (id !== null && value !== typeId()) {
			setSwitchingTo(id)
		}
	}

	/** Takes over the switched type, and the role when the switch changed it. */
	async function handleTypeSwitched(): Promise<void> {
		setSwitchingTo(null)
		const res = await fetch_device(props.id)
		if (Result.isError(res)) {
			form.setError(res.error.message)
			return
		}
		setTypeId(id_value(res.value.device_type_id))
		const role = id_value(res.value.device_role_id)
		if (role !== storedRoleId) {
			storedRoleId = role
			setRoleId(role)
		}
	}

	function handlePlacementChange(value: string): void {
		setPlacement(value)
		if (placementRackId(value) === null) {
			setFace('')
			setPositionU('')
		}
	}

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		await submit_form({
			form,
			name: name(),
			validate: () => {
				if (!roleId()) {
					return t('device.selectRole')
				}
				return validPosition(parsePosition(positionU()))
					? null
					: t('device.positionInvalid')
			},
			save: (values: FormValues) =>
				update_device(props.id, {
					name: values.name,
					status: status(),
					description: text(description()) ?? null,
					serial: text(serial()) ?? null,
					warranty_end: text(warrantyEnd()) ?? null,
					device_id: text(deviceId()) ?? null,
					device_role_id: Number(roleId()),
					...placementIds(placement()),
					face: (face() || null) as DeviceFace | null,
					position_u: parsePosition(positionU()),
					employee_ids: employeeIds().map(Number),
				}),
			navigateTo: backTo(),
		})
	}

	return (
		<>
			<FormPage
				form={form}
				title={t('device.editTitle')}
				name={form.record()?.name}
				loadingText={t('device.loadingOne')}
				cancelTo={backTo()}
				onSubmit={handleSave}
			>
				<FormSection title={tp('entity.device', 1)}>
					<DeviceStatusField
						id="device-edit-status"
						status={status()}
						onChange={setStatus}
					/>
					<NameField
						id="device-edit-name"
						placeholder={t('device.namePlaceholder')}
						value={name()}
						onInput={setName}
						autofocus
					/>
					<SelectField
						id="device-edit-type"
						label={tp('entity.deviceType', 1)}
						required
						value={typeId()}
						onChange={handleTypeChange}
						options={typeOptions()}
						reload={reloadTypes}
					/>
					<SelectField
						id="device-edit-role"
						label={tp('entity.deviceRole', 1)}
						required
						value={roleId()}
						onChange={setRoleId}
						options={deviceRoleOptions(roles() ?? [])}
						emptyLabel={t('device.rolePlaceholder')}
						add={{ label: tp('entity.deviceRole', 1), href: '/device-roles/add' }}
					/>
					<DescriptionField
						id="device-edit-description"
						value={description()}
						onInput={setDescription}
					/>
					<TextField
						id="device-edit-serial"
						label={t('device.serial')}
						placeholder={t('device.serialPlaceholder')}
						maxLength={100}
						value={serial()}
						onInput={setSerial}
					/>
					<DeviceIdField
						id="device-edit-device-id"
						value={deviceId()}
						onInput={setDeviceId}
					/>
					<TextField
						id="device-edit-warranty-end"
						label={t('device.warrantyEnd')}
						type="date"
						value={warrantyEnd()}
						onInput={setWarrantyEnd}
					/>
				</FormSection>
				<FormSection title={t('device.locationSection')}>
					<PlacementField
						id="device-edit-placement"
						value={placement()}
						onChange={handlePlacementChange}
						// Limited to the device's tenant; a device without one may use any.
						tenantId={parseId(tenantId())}
						ready={form.record() !== null}
						emptyLabel={t('device.noPlacement')}
						disabled={form.record()?.shelf_id != null}
					/>
					<Show when={placementRackId(placement()) !== null}>
						<RackMountField
							idPrefix="device-edit"
							face={face()}
							positionU={positionU()}
							onFaceChange={setFace}
							onPositionInput={setPositionU}
							faceEmptyLabel={t('device.noFace')}
						/>
					</Show>
				</FormSection>
				<FormSection title={t('device.assignmentSection')}>
					<DeviceAssignmentFields
						id="device-edit-employees"
						assignment={
							roles()?.find((role) => role.id === parseId(roleId()))?.assignment ??
							null
						}
						placement={placement()}
						tenantId={parseId(tenantId())}
						values={employeeIds()}
						onChange={setEmployeeIds}
						onError={form.setError}
					/>
				</FormSection>
			</FormPage>
			{/* Outside the page's <form>: the dialog has a form of its own. */}
			<Show when={switchingTo()} keyed>
				{(id: number) => (
					<TemplateSyncDialog
						device={{ id: props.id, name: form.record()?.name ?? '' }}
						device_type={{
							id,
							model: (types() ?? []).find((type) => type.id === id)?.model ?? '',
						}}
						has_next={false}
						on_synced={() => void handleTypeSwitched()}
						on_close={() => setSwitchingTo(null)}
					/>
				)}
			</Show>
		</>
	)
}
