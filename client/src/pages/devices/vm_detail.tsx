import type { ModuleKey } from 'shared/src/types'
import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_cluster } from '../../api/clusters'
import { fetch_device_role } from '../../api/device_roles'
import { fetch_device } from '../../api/devices'
import { fetch_employee } from '../../api/employees'
import { fetch_tenant } from '../../api/tenancy'
import {
	delete_virtual_machine,
	fetch_virtual_machine,
	fetch_vm_interfaces,
	type VirtualMachineRow,
} from '../../api/virtual_machines'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RecordLink,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { t, tp } from '../../i18n'
import { deviceRoleLabel } from '../../i18n/labels'
import { createRecord, createRowsFor } from '../../lib/resource'
import { can, canGlobal } from '../../lib/session'
import { recordCrumb } from '../../lib/trails'
import { useVmPages } from '../integrations/cards'
import {
	createDeviceTrail,
	PlacementFields,
	PortCountField,
	RoleField,
	StatusBadgeOf,
	TenantField,
} from './detail_fields'
import { type ModuleObject, ModuleSheet, moduleDropdown } from './modules'
import { MoveTenantDialog, moveTenantAction } from './move_tenant_dialog'
import { VmNetworkPorts } from './vm_network_ports'

/**
 * /devices/vm/:id — virtual machine detail, laid out like the device page:
 * role and host (device, cluster or cloud), the host's placement, tenant, assigned employee
 * and network ports. The host's trail heads the breadcrumbs; only a hostless
 * VM can be moved to another tenant (a hosted one follows its host).
 */
export function VirtualMachineDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [movingTenant, setMovingTenant] = createSignal(false)
	const [editingModule, setEditingModule] = createSignal<ModuleKey | null>(null)
	const id = (): number => props.id
	const externalPages = useVmPages(id)

	const [vm] = createRecord(id, fetch_virtual_machine, setError)
	const [ports] = createRowsFor(id, fetch_vm_interfaces, setError)
	const roleId = (): number | undefined => vm()?.device_role_id
	const hostId = (): number | null | undefined => vm()?.host_device_id
	const clusterId = (): number | null | undefined => vm()?.cluster_id
	const tenantId = (): number | null | undefined => vm()?.tenant_id
	const employeeId = (): number | null | undefined => vm()?.employee_id
	const [role] = createRecord(roleId, fetch_device_role, setError)
	const [host] = createRecord(hostId, fetch_device, setError)
	const [cluster] = createRecord(clusterId, fetch_cluster, setError)
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [employee] = createRecord(employeeId, fetch_employee, setError)
	const hostTrail = createDeviceTrail(host)
	const moduleObject = (): ModuleObject | undefined => {
		const row = vm()
		return row ? { target: 'vm', id: row.id, name: row.name, modules: row.modules } : undefined
	}

	const handleDelete = useDetailDelete({
		noun: 'noun.virtualMachine',
		name: () => vm()?.name,
		id: props.id,
		remove: delete_virtual_machine,
		setError,
		listRoute: '/devices',
		detailBase: '/devices/vm',
	})

	return (
		<div>
			<DetailShell
				name={vm()?.name}
				crumbs={[
					...(hostTrail() ?? []),
					...recordCrumb(host(), '/devices'),
					...recordCrumb(cluster(), '/clusters'),
				]}
				record={vm}
				loadingText={t('vm.loadingOne')}
				emptyText={t('vm.notFound')}
			>
				<DetailHeader
					name={vm()?.name}
					extra={<StatusBadgeOf row={vm()} />}
					editHref={`/devices/vm/${props.id}/edit`}
					cloneHref={`/devices/vm/add?clone=${props.id}`}
					cloneInMenu
					dropdowns={[moduleDropdown(moduleObject(), setEditingModule)]}
					onDelete={handleDelete}
					menuActions={
						canGlobal('edit') && hostId() === null && clusterId() === null
							? [moveTenantAction(() => setMovingTenant(true))]
							: []
					}
				/>
				<DetailSubtitle description={vm()?.description} externalPages={externalPages()} />

				<section class="spec-sheet" aria-label={t('vm.details')}>
					<section>
						<h4>{t('vm.section.virtualization')}</h4>
						<dl>
							<RoleField
								id={roleId()}
								loading={role.loading}
								name={deviceRoleLabel(role())}
								icon={role()?.icon}
							/>
							<Show
								when={clusterId() != null}
								fallback={
									<>
										<dt>{t('vm.host')}</dt>
										<dd>
											<Show
												when={hostId() !== null}
												fallback={t('deviceRoleIcon.cloud')}
											>
												<RecordLink
													id={hostId()}
													record={host}
													base="/devices"
												/>
											</Show>
										</dd>
									</>
								}
							>
								<dt>{tp('entity.cluster', 1)}</dt>
								<dd>
									<RecordLink
										id={clusterId()}
										record={cluster}
										base="/clusters"
									/>
								</dd>
							</Show>
						</dl>
					</section>
					<Show when={hostId() != null}>
						<section>
							<h4>{t('device.locationSection')}</h4>
							<dl>
								<PlacementFields device={host()} loading={host.loading} />
							</dl>
						</section>
					</Show>
					<section>
						<h4>{t('device.assignmentSection')}</h4>
						<dl>
							<TenantField
								id={tenantId()}
								loading={tenant.loading}
								name={tenant()?.name}
							/>
							<dt>{t('device.assignedEmployee')}</dt>
							<dd>
								<RecordLink id={employeeId()} record={employee} base="/employees" />
							</dd>
							<PortCountField
								target="vm-network-ports"
								count={(ports() ?? []).length}
							/>
						</dl>
					</section>
				</section>
				<ModuleSheet
					object={moduleObject()}
					editing={editingModule()}
					onEdit={setEditingModule}
				/>
			</DetailShell>
			<Show when={vm()}>
				<div class="detail-sections">
					<VmNetworkPorts
						vm_id={props.id}
						tenant_id={tenantId() ?? null}
						site_id={host()?.site_id ?? null}
						editable={can('edit')}
					/>
				</div>
			</Show>
			<Show when={movingTenant() ? vm() : undefined}>
				{(row: () => VirtualMachineRow): JSX.Element => (
					<MoveTenantDialog
						row={{ kind: 'vm', ...row() }}
						on_moved={() => setMovingTenant(false)}
						on_close={() => setMovingTenant(false)}
					/>
				)}
			</Show>
			<InlineError message={error()} />
		</div>
	)
}
