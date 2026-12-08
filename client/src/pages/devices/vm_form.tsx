import { Result } from 'better-result'
import type { DeviceStatus } from 'shared/src/types'
import { createEffect, createSignal, type JSX, on, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceRow, fetch_device } from '../../api/devices'
import { fetch_tenants } from '../../api/tenancy'
import {
	create_virtual_machine,
	fetch_virtual_machine,
	update_virtual_machine,
	type VirtualMachineRow,
} from '../../api/virtual_machines'
import {
	DescriptionField,
	Field,
	FormPage,
	FormSection,
	Hint,
	NameField,
	SelectField,
	TenantSelectField,
} from '../../components/form'
import { ObjectSelector } from '../../components/object_selector'
import { t, tp } from '../../i18n'
import {
	type FormValues,
	id_value,
	is_add_another_submit,
	submit_form,
	text,
	useEntityForm,
} from '../../lib/form'
import { createRecord, createRows, createSnapshot } from '../../lib/resource'
import { parseId, queryParam, useFormReturnRoute } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'
import { deviceRoleOptions } from '../device-roles/options'
import { BackedUpField, DeviceStatusField } from './add'
import { useDeviceSearch } from './device_search'
import { EmployeeAssignmentField } from './employee_assignment'

/**
 * Host device of a VM: picked with the device search (limited to devices
 * whose role can host VMs, and to `tenantId` when given), cleared for a
 * cloud VM unless `required`.
 */
export function HostField(props: {
	id: string
	host: DeviceRow | null | undefined
	hostId: number | null
	canHost: (device: DeviceRow) => boolean
	onChange: (host: DeviceRow | null) => void
	required?: boolean
	tenantId?: number
}): JSX.Element {
	const [selecting, setSelecting] = createSignal(false)
	const deviceSearch = useDeviceSearch(undefined, () =>
		props.tenantId === undefined ? {} : { tenant: props.tenantId },
	)
	const loadHosts = async (search: string): ReturnType<typeof deviceSearch.load> => {
		const res = await deviceSearch.load(search)
		return Result.isError(res) ? res : Result.ok(res.value.filter(props.canHost))
	}
	return (
		<Field
			label={t('vm.host')}
			for={props.id}
			required={props.required}
			hint={
				<Show when={props.hostId === null && props.required !== true}>
					<Hint>{t('vm.hostHint')}</Hint>
				</Show>
			}
		>
			<div class="vm-host-row">
				<input
					id={props.id}
					value={
						props.hostId !== null
							? (props.host?.name ?? '')
							: props.required === true
								? ''
								: t('vm.noHost')
					}
					disabled
				/>
				<button type="button" onClick={() => setSelecting(true)}>
					{t('vm.selectHost')}
				</button>
				<Show when={props.hostId !== null && props.required !== true}>
					<button type="button" onClick={() => props.onChange(null)}>
						{t('vm.clearHost')}
					</button>
				</Show>
			</div>
			<Show when={selecting()}>
				<ObjectSelector
					label={t('vm.selectHostTitle')}
					{...deviceSearch}
					load={loadHosts}
					on_select={(device: DeviceRow) => {
						setSelecting(false)
						props.onChange(device)
					}}
					on_close={() => setSelecting(false)}
				/>
			</Show>
		</Field>
	)
}

/**
 * Virtual machine create (`id` omitted) or edit form. A hosted VM has its
 * host's tenant; a hostless one gets the global tenant selection on create,
 * while the edit form shows a tenant select for it. Create
 * takes `?host=<id>` (from the host's detail page) and `?clone=<id>`.
 */
function VirtualMachineForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [status, setStatus] = createSignal<DeviceStatus>('active')
	const [backedUp, setBackedUp] = createSignal(false)
	const [roleId, setRoleId] = createSignal('')
	const [hostId, setHostId] = createSignal<number | null>(parseId(queryParam('host')))
	const [employeeId, setEmployeeId] = createSignal('')
	// Edit only: see above.
	const [tenantId, setTenantId] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_virtual_machine,
		fill: (row: VirtualMachineRow) => {
			fillFrom(row)
			setName(row.name)
			setStatus(row.status)
			setEmployeeId(id_value(row.employee_id))
		},
	})
	const prefix = form.editing ? 'vm-edit' : 'vm'
	const [host] = createRecord(hostId, fetch_device, form.setError)
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, form.setError)
	const [tenants] = createRows(fetch_tenants, form.setError)
	const backTo = useFormReturnRoute(
		queryParam('host') ? `/devices/${queryParam('host')}` : '/devices',
		props.id,
		'/devices/vm',
	)

	const [source] = createSnapshot(
		() => (form.editing ? null : parseId(queryParam('clone'))),
		fetch_virtual_machine,
		form.setError,
	)
	createEffect(() => {
		const row = source()
		if (row) {
			fillFrom(row)
		}
	})

	function fillFrom(row: VirtualMachineRow): void {
		setRoleId(id_value(row.device_role_id))
		setDescription(row.description ?? '')
		setBackedUp(row.backed_up === 1)
		setHostId(row.host_device_id)
		if (props.id !== undefined) {
			setTenantId(id_value(row.tenant_id))
		}
	}

	/** Tenant of a hostless VM. */
	const ownTenantId = (): number | null =>
		form.editing ? parseId(tenantId()) : newObjectTenantId()

	/** Tenant the VM ends up with: the host's, else its own. */
	const effectiveTenantId = (): number | null =>
		hostId() === null ? ownTenantId() : (host()?.tenant_id ?? null)

	function handleHostChange(device: DeviceRow | null): void {
		setHostId(device?.id ?? null)
		if (device !== null && device.tenant_id !== effectiveTenantId()) {
			setEmployeeId('')
		}
	}

	function handleTenantChange(value: string): void {
		setTenantId(value)
		setEmployeeId('')
	}

	// A new top-bar tenant drops the employee of a new hostless VM.
	createEffect(
		on(
			newObjectTenantId,
			() => {
				if (!form.editing && hostId() === null) {
					setEmployeeId('')
				}
			},
			{ defer: true },
		),
	)

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const id = props.id
		const hostless = hostId() === null
		const tenant = ownTenantId()
		await submit_form({
			form,
			name: name(),
			validate: () => (roleId() ? null : t('device.selectRole')),
			save: (values: FormValues) =>
				id === undefined
					? create_virtual_machine({
							host_device_id: hostId(),
							device_role_id: Number(roleId()),
							name: values.name,
							status: status(),
							description: text(description()),
							backed_up: backedUp(),
							...(hostless ? { tenant_id: tenant } : {}),
							employee_id: parseId(employeeId()),
						})
					: update_virtual_machine(id, {
							host_device_id: hostId(),
							device_role_id: Number(roleId()),
							name: values.name,
							status: status(),
							description: text(description()) ?? null,
							backed_up: backedUp(),
							...(hostless ? { tenant_id: tenant } : {}),
							employee_id: parseId(employeeId()),
						}),
			navigateTo: backTo(),
			onSuccess: is_add_another_submit(e) ? () => setName('') : undefined,
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('vm.editTitle') : undefined}
			name={form.record()?.name}
			loadingText={t('vm.loadingOne')}
			cancelTo={backTo()}
			tenant={hostId() === null ? 'optional' : undefined}
			onSubmit={handleSubmit}
		>
			<FormSection title={tp('entity.virtualMachine', 1)}>
				<DeviceStatusField id={`${prefix}-status`} status={status()} onChange={setStatus} />
				<NameField
					id={`${prefix}-name`}
					placeholder={t('vm.namePlaceholder')}
					value={name()}
					onInput={setName}
					autofocus
				/>
				<SelectField
					id={`${prefix}-role`}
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
					id={`${prefix}-description`}
					value={description()}
					onInput={setDescription}
				/>
				<BackedUpField
					id={`${prefix}-backed-up`}
					checked={backedUp()}
					onChange={setBackedUp}
				/>
			</FormSection>
			<FormSection title={t('device.locationSection')}>
				<HostField
					id={`${prefix}-host`}
					host={host()}
					hostId={hostId()}
					canHost={(device: DeviceRow): boolean =>
						(roles() ?? []).some(
							(role) => role.id === device.device_role_id && role.can_host_vms === 1,
						)
					}
					onChange={handleHostChange}
				/>
				<Show when={form.editing && hostId() === null}>
					<TenantSelectField
						id={`${prefix}-tenant`}
						value={tenantId()}
						onChange={handleTenantChange}
						tenants={tenants()}
					/>
				</Show>
			</FormSection>
			<FormSection title={t('device.assignmentSection')}>
				<EmployeeAssignmentField
					id={`${prefix}-employee`}
					tenantId={effectiveTenantId()}
					value={employeeId()}
					onChange={setEmployeeId}
					onError={form.setError}
				/>
			</FormSection>
		</FormPage>
	)
}

/** /devices/vm/add — virtual machine create form. */
export function VirtualMachineAddPage(): JSX.Element {
	return <VirtualMachineForm />
}

/** /devices/vm/:id/edit — virtual machine edit form. Saves back to the list when opened from it. */
export function VirtualMachineEditPage(props: { id: number }): JSX.Element {
	return <VirtualMachineForm id={props.id} />
}
