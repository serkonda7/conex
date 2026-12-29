import { IconTopologyRing3 } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { DeviceStatus } from 'shared/src/types'
import { createEffect, createSignal, type JSX, on, Show } from 'solid-js'
import { type ClusterListRow, fetch_cluster, fetch_clusters } from '../../api/clusters'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceListDevice, type DeviceRow, fetch_device } from '../../api/devices'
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
import { IconLabel } from '../../components/icon_label'
import { type ObjectSearchProps, ObjectSelector } from '../../components/object_selector'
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
import { DeviceStatusField } from './add'
import { deviceLabel, deviceLoader } from './device_search'
import { EmployeeAssignmentField } from './employee_assignment'

/** Where a VM runs: a device or a cluster. */
export interface VmHost {
	kind: 'device' | 'cluster'
	id: number
	name: string
	tenant_id: number | null
}

/** A result of the host search. */
type HostOption = DeviceListDevice | ({ kind: 'cluster' } & ClusterListRow)

/** Clusters first, then the devices that can host VMs themselves (no nodes). */
function hostLoader(
	tenant: number | undefined,
	canHost: (device: DeviceRow) => boolean,
): ObjectSearchProps<HostOption>['load'] {
	const loadDevices = deviceLoader(
		{ tenant },
		(device) => device.cluster_id === null && canHost(device),
	)
	return async (search: string, page: number) => {
		const [clusters, devices] = await Promise.all([
			page === 1 ? fetch_clusters({ search, tenant }) : null,
			loadDevices(search, page),
		])
		if (clusters !== null && Result.isError(clusters)) {
			return Result.err(clusters.error)
		}
		return devices.map(({ items, next }) => ({
			items: [
				...(clusters?.value.items ?? []).map((row): HostOption => ({
					kind: 'cluster',
					...row,
				})),
				...items,
			],
			next,
		}))
	}
}

/**
 * Host of a VM: picked with a search over clusters and devices whose role can
 * host VMs (of `tenantId`; `null`: any tenant), cleared for a cloud VM unless
 * `required`. The VM takes its host's tenant.
 */
export function HostField(props: {
	id: string
	/** Name of the host; empty while it loads. */
	hostName: string | undefined
	hasHost: boolean
	canHost: (device: DeviceRow) => boolean
	onChange: (host: VmHost | null) => void
	required?: boolean
	tenantId: number | null
}): JSX.Element {
	const [selecting, setSelecting] = createSignal(false)
	return (
		<Field
			label={t('vm.host')}
			for={props.id}
			required={props.required}
			hint={
				<Show when={!props.hasHost && props.required !== true}>
					<Hint>{t('vm.hostHint')}</Hint>
				</Show>
			}
		>
			<div class="vm-host-row">
				<input
					id={props.id}
					value={
						props.hasHost
							? (props.hostName ?? '')
							: props.required === true
								? ''
								: t('vm.noHost')
					}
					disabled
				/>
				<button type="button" onClick={() => setSelecting(true)}>
					{t('vm.selectHost')}
				</button>
				<Show when={props.hasHost && props.required !== true}>
					<button type="button" onClick={() => props.onChange(null)}>
						{t('vm.clearHost')}
					</button>
				</Show>
			</div>
			<Show when={selecting()}>
				<ObjectSelector
					label={t('vm.selectHostTitle')}
					placeholder={t('common.search')}
					load={hostLoader(props.tenantId ?? undefined, props.canHost)}
					get_label={(host: HostOption) =>
						host.kind === 'cluster' ? (
							<IconLabel icon={IconTopologyRing3}>{host.name}</IconLabel>
						) : (
							deviceLabel(host)
						)
					}
					get_detail={(host: HostOption) =>
						host.kind === 'cluster' ? tp('entity.cluster', 1) : host.device_type_model
					}
					on_select={({ kind, id, name, tenant_id }: HostOption) => {
						setSelecting(false)
						props.onChange({ kind, id, name, tenant_id })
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
 * takes `?host=<id>` or `?cluster=<id>` (from their detail pages) and `?clone=<id>`.
 */
function VirtualMachineForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [status, setStatus] = createSignal<DeviceStatus>('active')
	const [roleId, setRoleId] = createSignal('')
	const [hostId, setHostId] = createSignal<number | null>(parseId(queryParam('host')))
	const [clusterId, setClusterId] = createSignal<number | null>(parseId(queryParam('cluster')))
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
	const [cluster] = createRecord(clusterId, fetch_cluster, form.setError)
	const hostless = (): boolean => hostId() === null && clusterId() === null
	const [roles, { refetch: refetchRoles }] = createRows(fetch_device_roles, form.setError)
	const [tenants] = createRows(fetch_tenants, form.setError)
	const backTo = useFormReturnRoute(
		queryParam('host')
			? `/devices/${queryParam('host')}`
			: queryParam('cluster')
				? `/clusters/${queryParam('cluster')}`
				: '/devices',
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
		setHostId(row.host_device_id)
		setClusterId(row.cluster_id)
		if (props.id !== undefined) {
			setTenantId(id_value(row.tenant_id))
		}
	}

	/** Tenant of a hostless VM. */
	const ownTenantId = (): number | null =>
		form.editing ? parseId(tenantId()) : newObjectTenantId()

	/** Tenant the VM ends up with: the host's, else its own. */
	const effectiveTenantId = (): number | null =>
		hostless() ? ownTenantId() : ((host() ?? cluster())?.tenant_id ?? null)

	function handleHostChange(next: VmHost | null): void {
		if (next !== null && next.tenant_id !== effectiveTenantId()) {
			setEmployeeId('')
		}
		setHostId(next?.kind === 'device' ? next.id : null)
		setClusterId(next?.kind === 'cluster' ? next.id : null)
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
				if (!form.editing && hostless()) {
					setEmployeeId('')
				}
			},
			{ defer: true },
		),
	)

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const id = props.id
		const tenant = ownTenantId()
		await submit_form({
			form,
			name: name(),
			validate: () => (roleId() ? null : t('device.selectRole')),
			save: (values: FormValues) =>
				id === undefined
					? create_virtual_machine({
							host_device_id: hostId(),
							cluster_id: clusterId(),
							device_role_id: Number(roleId()),
							name: values.name,
							status: status(),
							description: text(description()),
							...(hostless() ? { tenant_id: tenant } : {}),
							employee_id: parseId(employeeId()),
						})
					: update_virtual_machine(id, {
							host_device_id: hostId(),
							cluster_id: clusterId(),
							device_role_id: Number(roleId()),
							name: values.name,
							status: status(),
							description: text(description()) ?? null,
							...(hostless() ? { tenant_id: tenant } : {}),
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
			tenant={hostless() ? 'optional' : undefined}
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
			</FormSection>
			<FormSection title={t('device.locationSection')}>
				<HostField
					id={`${prefix}-host`}
					hostName={(host() ?? cluster())?.name}
					hasHost={!hostless()}
					canHost={(device: DeviceRow): boolean =>
						(roles() ?? []).some(
							(role) => role.id === device.device_role_id && role.can_host_vms === 1,
						)
					}
					onChange={handleHostChange}
					// The VM's own tenant (the global selection for a new one).
					tenantId={
						form.editing ? (form.record()?.tenant_id ?? null) : newObjectTenantId()
					}
				/>
				<Show when={form.editing && hostless()}>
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
