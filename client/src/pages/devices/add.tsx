import { SegmentedControl } from '@serkonda7/solid-components'
import { Result } from 'better-result'
import { elevationSpans, nextFreePosition } from 'shared/src/rack_spans'
import { DEVICE_STATUSES } from 'shared/src/schemas'
import type { DeviceFace, DeviceStatus } from 'shared/src/types'
import { createEffect, createSignal, type JSX, on, Show, untrack } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { create_device, type DeviceRow, fetch_device } from '../../api/devices'
import { fetch_elevation, fetch_rack } from '../../api/racks'
import { fetch_shelf } from '../../api/shelves'
import { fetch_sites } from '../../api/tenancy'
import {
	CheckboxField,
	DescriptionField,
	Field,
	FormPage,
	FormSection,
	Hint,
	NameField,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { deviceStatusLabel } from '../../i18n/labels'
import {
	type FormValues,
	id_value,
	is_add_another_submit,
	parsePosition,
	submit_form,
	text,
	useFormState,
	validPosition,
} from '../../lib/form'
import { createRecord, createRows, createRowsFor, createSnapshot } from '../../lib/resource'
import { parseId, queryFace, queryParam } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'
import { useDeviceTypeOptions } from '../device_types/options'
import { deviceRoleOptions } from '../device-roles/options'
import { DeviceAssignmentFields } from './employee_assignment'
import { PlacementField, placementIds, placementRackId, placementValue } from './placement'
import { RackMountField } from './rack_mount'

/** Status choice (active / inactive / decommissioned) of the device and virtual machine forms. */
export function DeviceStatusField(props: {
	id: string
	status: DeviceStatus
	onChange: (status: DeviceStatus) => void
}): JSX.Element {
	return (
		<Field label={t('common.status')}>
			<SegmentedControl
				name={props.id}
				ariaLabel={t('common.status')}
				options={DEVICE_STATUSES.map((status: DeviceStatus) => ({
					value: status,
					label: deviceStatusLabel(status),
				}))}
				value={props.status}
				onChange={props.onChange}
			/>
		</Field>
	)
}

/** "Backed up" box of the device and virtual machine forms (backup billing). */
export function BackedUpField(props: {
	id: string
	checked: boolean
	onChange: (checked: boolean) => void
}): JSX.Element {
	return (
		<CheckboxField
			id={props.id}
			label={t('device.backedUp')}
			checked={props.checked}
			onChange={props.onChange}
		/>
	)
}

/**
 * /devices/add — NetBox-style device instantiate form. `?clone=<id>`
 * pre-fills it from that device, except the name, serial, device ID,
 * U position, status and employee assignment, which are chosen per device.
 *
 * Shares its layout (sections, field order, rack mount row) with the edit
 * form in `edit.tsx`, so a device looks the same while created and edited;
 * keep the two in sync.
 */
export function DeviceAddPage(): JSX.Element {
	const form = useFormState()
	const [name, setName] = createSignal('')
	const [typeId, setTypeId] = createSignal('')
	const [roleId, setRoleId] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [serial, setSerial] = createSignal('')
	const [deviceId, setDeviceId] = createSignal('')
	const [status, setStatus] = createSignal<DeviceStatus>('active')
	const [backedUp, setBackedUp] = createSignal(false)
	const [employeeIds, setEmployeeIds] = createSignal<string[]>([])
	// Deep links (`?site=`, `?location=`, `?rack=<id>&position_u=<u>&face=front`,
	// the last from the rack elevation) pre-fill the placement, the most
	// specific one winning, so the U picker flows straight into instantiation.
	const [placement, setPlacement] = createSignal(
		placementValue({
			site_id: parseId(queryParam('site')),
			location_id: parseId(queryParam('location')),
			rack_id: parseId(queryParam('rack')),
		}),
	)
	const rackId = (): string => String(placementRackId(placement()) ?? '')
	const [face, setFace] = createSignal(queryFace())
	const [positionU, setPositionU] = createSignal(queryParam('position_u'))
	// Shelf deep link (`/devices/add?rack=<id>&shelf=<id>`) places the device
	// on that shelf: the rack follows the shelf and there is no U position.
	const [shelfId, setShelfId] = createSignal(parseId(queryParam('shelf')))
	const [shelf] = createRecord(shelfId, fetch_shelf, form.setError)

	const {
		types,
		options: typeOptions,
		reload: reloadTypes,
	} = useDeviceTypeOptions({}, form.setError)
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, form.setError)
	// A deep-linked or cloned rack may be outside the first page of options.
	const [selectedRack] = createRecord(() => parseId(rackId()), fetch_rack, form.setError)
	// 0U types can be assigned to a rack but take no U: no face or position.
	const zeroHeight = (): boolean => {
		const id = parseId(typeId())
		return (types() ?? []).find((type) => type.id === id)?.u_height === 0
	}
	createEffect(() => {
		if (zeroHeight()) {
			setFace('')
			setPositionU('')
		}
	})

	// Picking a type preselects its default role, unless the user already
	// chose a role other than the previous type's default.
	function handleTypeChange(value: string): void {
		const defaultRoleOf = (id: string): string =>
			id_value(
				(types() ?? []).find((type) => type.id === parseId(id))?.default_device_role_id,
			)
		const previous = defaultRoleOf(typeId())
		setTypeId(value)
		const next = defaultRoleOf(value)
		if (next && (!roleId() || roleId() === previous)) {
			setRoleId(next)
		}
	}

	// The tenant comes from the global tenant selection, which also limits the
	// placement choices and employees.
	createEffect(() => {
		const rack = selectedRack()
		const tenant = newObjectTenantId()
		if (rack && rack.id === parseId(rackId()) && tenant !== null && rack.tenant_id !== tenant) {
			setShelfId(null)
			handlePlacementChange('')
		}
	})
	// Another tenant: its own sites, so the placement starts over (the
	// single-site default below fills it again).
	createEffect(
		on(
			newObjectTenantId,
			() => {
				setEmployeeIds([])
				setShelfId(null)
				handlePlacementChange('')
			},
			{ defer: true },
		),
	)
	// A tenant with a single site starts placed in it, unless a deep link or a
	// clone placed the device. Tracks only the sites, so clearing it sticks.
	const [tenantSites] = createRowsFor(
		() => ({ tenant: newObjectTenantId() ?? undefined }),
		fetch_sites,
		form.setError,
	)
	createEffect(
		on(tenantSites, (rows) => {
			if (rows?.length === 1 && untrack(placement) === '') {
				setPlacement(`site:${rows[0].id}`)
			}
		}),
	)

	const [source] = createSnapshot(() => parseId(queryParam('clone')), fetch_device, form.setError)
	createEffect(() => {
		const row = source()
		if (row) {
			fillFrom(row)
		}
	})

	function fillFrom(row: DeviceRow): void {
		setTypeId(id_value(row.device_type_id))
		setRoleId(id_value(row.device_role_id))
		setDescription(row.description ?? '')
		setBackedUp(row.backed_up === 1)
		setPlacement(placementValue(row))
		setShelfId(row.shelf_id)
		setFace(row.face ?? '')
	}

	function handlePlacementChange(value: string): void {
		setPlacement(value)
		if (placementRackId(value) === null) {
			setFace('')
			setPositionU('')
		}
	}

	function validate(): string | null {
		if (!typeId()) {
			return t('device.selectTypeFirst')
		}
		if (!roleId()) {
			return t('device.selectRole')
		}
		return validPosition(parsePosition(positionU())) ? null : t('device.positionInvalid')
	}

	async function handleCreate(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const onShelf = shelfId() !== null
		await submit_form({
			form,
			name: name(),
			validate,
			save: (values: FormValues) =>
				create_device({
					device_type_id: Number(typeId()),
					device_role_id: Number(roleId()),
					name: values.name,
					status: status(),
					description: text(description()),
					serial: text(serial()),
					device_id: text(deviceId()),
					backed_up: backedUp(),
					...placementIds(placement()),
					face: onShelf ? null : ((face() || null) as DeviceFace | null),
					position_u: onShelf ? null : parsePosition(positionU()),
					shelf_id: shelfId(),
					tenant_id: newObjectTenantId(),
					employee_ids: employeeIds().map(Number),
				}),
			// Elevation deep links return to the rack they came from.
			navigateTo:
				rackId() && queryParam('rack') === rackId() ? `/racks/${rackId()}` : '/devices',
			onSuccess: is_add_another_submit(e) ? resetForNext : undefined,
		})
	}

	// Create & Add Another keeps the shared fields (type, role, place) and
	// clears the ones chosen per device, as a clone does: the next device
	// cannot share the serial, device ID or U position.
	function resetForNext(saved: DeviceRow): void {
		setName('')
		setSerial('')
		setDeviceId('')
		setPositionU('')
		setEmployeeIds([])
		void prefillNextPosition(saved)
	}

	/** Rack and bottom-U of the device created before the last one. */
	let previousMount: { rack_id: number; position_u: number } | null = null

	// The next device of a rack-mounted series goes to the nearest free U
	// next to the one just created: upwards, or downwards once the series
	// has stepped down (or there is no room above).
	async function prefillNextPosition(saved: DeviceRow): Promise<void> {
		const previous = previousMount
		if (saved.rack_id === null || saved.position_u === null) {
			previousMount = null
			return
		}
		previousMount = { rack_id: saved.rack_id, position_u: saved.position_u }
		const elevation = await fetch_elevation(saved.rack_id)
		if (Result.isError(elevation)) {
			return
		}
		const spans = elevationSpans(elevation.value)
		const placed = elevation.value.units
			.flatMap((unit) => unit.devices ?? (unit.device ? [unit.device] : []))
			.find((device) => device.id === saved.id)
		if (!placed || placed.u_height === 0) {
			return
		}
		const span = {
			position_u: placed.position_u,
			height_u: placed.u_height,
			face: placed.face,
			is_full_depth: placed.is_full_depth,
		}
		const down =
			previous !== null &&
			previous.rack_id === saved.rack_id &&
			previous.position_u > saved.position_u
		const height = elevation.value.height_u
		const next =
			nextFreePosition(span, spans, height, down ? 'down' : 'up') ??
			nextFreePosition(span, spans, height, down ? 'up' : 'down')
		// The user may have moved on to another rack meanwhile.
		if (next !== null && rackId() === String(saved.rack_id) && positionU() === '') {
			setPositionU(String(next))
		}
	}

	const shelfName = (): string =>
		shelf()?.name || t('common.unitPosition', { u: shelf()?.position_u ?? '' })

	return (
		<FormPage form={form} cancelTo="/devices" tenant="required" onSubmit={handleCreate}>
			<FormSection title={tp('entity.device', 1)}>
				<DeviceStatusField id="device-status" status={status()} onChange={setStatus} />
				<NameField id="device-name" value={name()} onInput={setName} autofocus />
				<SelectField
					id="device-type"
					label={tp('entity.deviceType', 1)}
					required
					value={typeId()}
					onChange={handleTypeChange}
					options={typeOptions()}
					emptyLabel={t('common.selectPlaceholder')}
					add={{ label: tp('entity.deviceType', 1), href: '/device-types/import' }}
					reload={reloadTypes}
				/>
				<SelectField
					id="device-role"
					label={tp('entity.deviceRole', 1)}
					required
					value={roleId()}
					onChange={setRoleId}
					options={deviceRoleOptions(roles() ?? [])}
					emptyLabel={t('common.selectPlaceholder')}
					add={{ label: tp('entity.deviceRole', 1), href: '/device-roles/add' }}
					reload={refetchRoles}
				/>
				<DescriptionField
					id="device-description"
					value={description()}
					onInput={setDescription}
				/>
				<TextField
					id="device-serial"
					label={t('device.serial')}
					maxLength={100}
					value={serial()}
					onInput={setSerial}
				/>
				<TextField
					id="device-device-id"
					label={t('device.deviceId')}
					maxLength={100}
					value={deviceId()}
					onInput={setDeviceId}
				/>
				<BackedUpField id="device-backed-up" checked={backedUp()} onChange={setBackedUp} />
			</FormSection>
			<FormSection title={t('device.locationSection')}>
				<PlacementField
					id="device-placement"
					value={placement()}
					onChange={handlePlacementChange}
					tenantId={newObjectTenantId()}
					emptyLabel={t('common.selectPlaceholder')}
					disabled={shelfId() !== null}
					hint={
						<Show when={shelfId() !== null}>
							<Hint>{t('device.onShelfHint', { name: shelfName() })}</Hint>
						</Show>
					}
				/>
				<Show when={rackId() !== ''}>
					<RackMountField
						idPrefix="device"
						face={face()}
						positionU={positionU()}
						onFaceChange={setFace}
						onPositionInput={setPositionU}
						faceEmptyLabel={t('shelf.face')}
						mountDisabled={shelfId() !== null || zeroHeight()}
					/>
				</Show>
			</FormSection>
			<FormSection title={t('device.assignmentSection')}>
				<DeviceAssignmentFields
					id="device-employees"
					assignment={
						roles()?.find((role) => role.id === parseId(roleId()))?.assignment ?? null
					}
					placement={placement()}
					tenantId={newObjectTenantId()}
					values={employeeIds()}
					onChange={setEmployeeIds}
					onError={form.setError}
				/>
			</FormSection>
		</FormPage>
	)
}
