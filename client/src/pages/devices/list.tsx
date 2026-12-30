import { type DropdownMenuItem, parseFilterTableSelect } from '@serkonda7/solid-components'
import { IconArrowsExchange, IconCloudPlus } from '@tabler/icons-solidjs'
import {
	DEVICE_STATUSES,
	DEVICE_WARRANTY_FILTERS,
	formatDeviceId,
	LIST_FIELD_REFS,
	MODULE_KEYS,
	MODULES,
	type ModuleField,
	parseFieldRef,
	WARRANTY_MAX_DAYS,
} from 'shared/src/schemas'
import type { DeviceListKind, DeviceStatus, ModuleKey } from 'shared/src/types'
import { createMemo, createSignal, type JSX, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import {
	type DeviceListItem,
	type DeviceSort,
	delete_device,
	fetch_device_list,
} from '../../api/devices'
import { fetch_all_employees } from '../../api/employees'
import { fetch_racks } from '../../api/racks'
import { fetch_manufacturers } from '../../api/templates'
import { delete_virtual_machine } from '../../api/virtual_machines'
import { type DataTableColumn, descriptionColumn } from '../../components/data_table'
import { IconLabel } from '../../components/icon_label'
import {
	EntityListPage,
	idOptions,
	idsOf,
	selectedValues,
	useEntityList,
	useQueryFilter,
	useQueryFilterList,
} from '../../components/list_page'
import { t, tp } from '../../i18n'
import {
	deviceRoleLabel,
	deviceStatusLabel,
	deviceWarrantyOptions,
	moduleColumnLabel,
	moduleLabel,
} from '../../i18n/labels'
import { floorplanHref } from '../../lib/floorplan_link'
import { deviceRoleIcon } from '../../lib/icons'
import { createRows, createRowsFor } from '../../lib/resource'
import { navigate, parseId } from '../../lib/router'
import { can, canGlobal } from '../../lib/session'
import { tenantContext, tenantContextFilters } from '../../lib/tenant_context'
import { deviceRoleOptions } from '../device-roles/options'
import { EmployeeLinks } from './employee_assignment'
import { deviceListHref } from './links'
import { displayValue, softwareSummary } from './modules'
import { MoveTenantDialog } from './move_tenant_dialog'
import { DeviceStatusBadge } from './status'
import { WarrantyEnd } from './warranty'

/**
 * /devices — NetBox-style device list of devices and virtual machines:
 * search, sortable columns, kind / status / rack / role / manufacturer / EOL / warranty / tenant filters (kept in the
 * query, e.g. `?role=<id>,!<id>` where `!` excludes; `?tenant=<id>`, `?device_type=<id>`,
 * `?site=<id>` and `?location=<id>` narrow the list beyond them), and icon actions with clone, move to another tenant
 * and delete in a row menu. Ids collide across the two kinds, so rows are
 * keyed `device-<id>` / `vm-<id>`.
 */
export function DevicesPage(): JSX.Element {
	const [filterRack, setFilterRack] = useQueryFilterList('rack')
	const [filterRole, setFilterRole] = useQueryFilterList('role')
	const [filterTenant] = useQueryFilter('tenant')
	const [filterType] = useQueryFilter('device_type')
	const [filterManufacturer, setFilterManufacturer] = useQueryFilterList('manufacturer')
	const [filterSite] = useQueryFilter('site')
	const [filterLocation] = useQueryFilter('location')
	const [filterDesk] = useQueryFilter('desk')
	const [filterEmployee, setFilterEmployee] = useQueryFilterList('employee')
	const [filterKind, setFilterKind] = useQueryFilterList('kind')
	const [filterPastEol, setFilterPastEol] = useQueryFilterList('past_eol')
	const [filterWarranty, setFilterWarranty] = useQueryFilterList('warranty')
	const [filterWarrantyDays, setFilterWarrantyDays] = useQueryFilter('warranty_days')
	const [filterStatus, setFilterStatus] = useQueryFilterList('status')
	const [filterModule, setFilterModule] = useQueryFilterList('module')
	const [movingRow, setMovingRow] = createSignal<DeviceListItem | null>(null)
	const roleSelect = (): ReturnType<typeof parseFilterTableSelect> =>
		parseFilterTableSelect(filterRole())
	/** Window of the `expiring` warranty filter, set by deep links only. */
	const warrantyDays = (): number | undefined => {
		const days = parseId(filterWarrantyDays())
		return days !== null && days <= WARRANTY_MAX_DAYS ? days : undefined
	}
	const tenantFilters = (): ReturnType<typeof tenantContextFilters> =>
		tenantContextFilters(parseId(filterTenant()) ?? undefined)
	const list = useEntityList({
		noun: 'noun.device',
		sort: 'name' as DeviceSort,
		filters: () => ({
			// Both kinds chosen is the same as no filter.
			kind: (filterKind().length === 1 ? filterKind()[0] : undefined) as
				DeviceListKind | undefined,
			rack: idsOf(filterRack()),
			role: idsOf(roleSelect().include),
			role_not: idsOf(roleSelect().exclude),
			device_type: parseId(filterType()) ?? undefined,
			manufacturer: idsOf(filterManufacturer()),
			site: parseId(filterSite()) ?? undefined,
			location: parseId(filterLocation()) ?? undefined,
			desk: parseId(filterDesk()) ?? undefined,
			employee: idsOf(filterEmployee()),
			// Both values chosen is the same as no filter.
			past_eol: filterPastEol().length === 1 ? filterPastEol()[0] === 'true' : undefined,
			warranty: selectedValues(DEVICE_WARRANTY_FILTERS, filterWarranty()),
			warranty_days: warrantyDays(),
			status: selectedValues(DEVICE_STATUSES, filterStatus()),
			module: selectedValues(MODULE_KEYS, filterModule()),
			...tenantFilters(),
		}),
		fetch: fetch_device_list,
		remove: delete_device,
		removeOf: (row: DeviceListItem) =>
			row.kind === 'vm' ? delete_virtual_machine : delete_device,
	})
	// Rows carry their related names; these lookups feed the filters (and
	// the role's `can_host_vms` for the row menu). Rack and employee options
	// follow the tenant.
	const [roles] = createRows(fetch_device_roles, list.setError)
	const [manufacturers] = createRows(fetch_manufacturers, list.setError)
	const [racks] = createRowsFor(tenantFilters, fetch_racks, list.setError)
	const [employees] = createRowsFor(tenantFilters, fetch_all_employees, list.setError)
	const roleById = createMemo(() => new Map((roles() ?? []).map((r) => [r.id, r])))
	const roleFilterOptions = createMemo(() =>
		deviceRoleOptions(roles() ?? []).map((o) => ({ ...o, value: String(o.value) })),
	)
	// Only manufacturers with device types, plus chosen ones (deep link).
	const manufacturerOptions = createMemo(() =>
		idOptions(
			(manufacturers() ?? []).filter(
				(m) => m.device_type_count > 0 || filterManufacturer().includes(String(m.id)),
			),
		),
	)
	// A name outside the requester's tenant scope comes back null: show the id.
	const nameOr = (name: string | null, id: number | null): string =>
		name ?? (id === null ? '—' : String(id))

	const columns: DataTableColumn<DeviceListItem>[] = [
		{
			key: 'name',
			label: tp('entity.device', 1),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element => <a href={deviceListHref(d)}>{d.name}</a>,
		},
		{
			key: 'status',
			label: t('common.status'),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element => <DeviceStatusBadge status={d.status} />,
		},
		{
			key: 'device_id',
			label: t('device.deviceId'),
			sortable: true,
			getValue: (d: DeviceListItem): string =>
				(d.kind === 'device' && d.device_id && formatDeviceId(d.device_id)) || '—',
		},
		{
			key: 'role',
			label: tp('entity.deviceRole', 1),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element => (
				<a href={`/device-roles/${d.device_role_id}`}>
					<IconLabel icon={deviceRoleIcon(d.device_role_icon)}>
						{deviceRoleLabel({ name: d.device_role_name, key: d.device_role_key })}
					</IconLabel>
				</a>
			),
		},
		{
			key: 'type',
			label: t('common.type'),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element =>
				d.kind === 'vm' ? (
					<span>{t('entity.virtualMachine.one')}</span>
				) : (
					<a href={`/device-types/${d.device_type_id}`}>{d.device_type_model}</a>
				),
		},
		{
			key: 'employee',
			label: t('device.assignedEmployees'),
			sortable: true,
			getValue: (device: DeviceListItem): JSX.Element => (
				<span>
					<EmployeeLinks employees={device.employees} />
				</span>
			),
		},
		{
			key: 'mount',
			label: t('device.mount'),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element => {
				if (d.kind === 'vm') {
					if (d.cluster_id !== null) {
						return <a href={`/clusters/${d.cluster_id}`}>{d.host_name}</a>
					}
					return d.host_device_id === null ? (
						<span>{t('deviceRoleIcon.cloud')}</span>
					) : (
						<a href={`/devices/${d.host_device_id}`}>{d.host_name}</a>
					)
				}
				if (d.shelf_id !== null) {
					const shelfLabel = t('device.onShelf', {
						name:
							d.shelf_name ||
							t('common.unitPosition', { u: d.shelf_position_u ?? '' }),
					})
					return (
						<span>
							<Show when={d.rack_id !== null}>
								<a href={`/racks/${d.rack_id}`}>{nameOr(d.rack_name, d.rack_id)}</a>
								{' · '}
							</Show>
							<Show when={d.rack_id !== null} fallback={shelfLabel}>
								<a href={`/racks/${d.rack_id}`}>{shelfLabel}</a>
							</Show>
						</span>
					)
				}
				if (d.position_u === null) {
					return <span>—</span>
				}
				const label = t('device.mountPosition', {
					rack: d.rack_id === null ? tp('noun.rack', 1) : nameOr(d.rack_name, d.rack_id),
					u: d.position_u,
				})
				return d.rack_id === null ? (
					<span>{label}</span>
				) : (
					<a href={`/racks/${d.rack_id}`}>{label}</a>
				)
			},
		},
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			sortable: true,
			getValue: (d: DeviceListItem): string => nameOr(d.tenant_name, d.tenant_id),
		},
		{
			key: 'site',
			label: tp('entity.site', 1),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element =>
				d.kind === 'device' && d.site_id !== null ? (
					<a href={`/sites/${d.site_id}`}>{nameOr(d.site_name, d.site_id)}</a>
				) : (
					<span>—</span>
				),
		},
		{
			key: 'location',
			label: tp('entity.location', 1),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element =>
				d.kind === 'device' && d.location_id !== null ? (
					<a href={`/locations/${d.location_id}`}>
						{nameOr(d.location_name, d.location_id)}
					</a>
				) : (
					<span>—</span>
				),
		},
		{
			key: 'floorplan',
			label: tp('entity.floorplan', 1),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element =>
				d.kind === 'device' && d.floorplan_id !== null ? (
					<a href={floorplanHref(d.floorplan_id, { device: d.id })}>{d.floorplan_name}</a>
				) : (
					<span>—</span>
				),
		},
		{
			key: 'serial',
			label: t('device.serial'),
			sortable: true,
			getValue: (d: DeviceListItem): string => (d.kind === 'device' && d.serial) || '—',
		},
		{
			key: 'warranty_end',
			label: t('device.warrantyEnd'),
			sortable: true,
			getValue: (d: DeviceListItem): JSX.Element => (
				<WarrantyEnd date={d.kind === 'device' ? d.warranty_end : null} />
			),
		},
		{
			key: 'software',
			label: t('module.software'),
			getValue: (d: DeviceListItem): string =>
				softwareSummary(d.modules.software?.applications),
		},
		// A column per listed module field (`backup.size_gb`, `rental.end_date`).
		...LIST_FIELD_REFS.flatMap((ref: string): DataTableColumn<DeviceListItem>[] => {
			const parsed = parseFieldRef(ref)
			const field = parsed
				? MODULES[parsed.module].fields.find((f: ModuleField) => f.key === parsed.field)
				: undefined
			if (!parsed || !field) {
				return []
			}
			return [
				{
					key: ref,
					label: moduleColumnLabel(ref),
					sortable: true,
					getValue: (d: DeviceListItem): string =>
						displayValue(field, d.modules[parsed.module]?.[field.key]),
				},
			]
		}),
		descriptionColumn({ sortable: true }),
	]

	return (
		<>
			<EntityListPage
				list={list}
				title={tp('entity.device', 2)}
				addHref="/devices/add"
				filters={[
					{
						key: 'kind',
						label: t('vm.kind'),
						options: [
							{ value: 'device', label: t('entity.device.other') },
							{ value: 'vm', label: t('entity.virtualMachine.other') },
						],
						value: filterKind,
						onChange: setFilterKind,
					},
					{
						key: 'status',
						label: t('common.status'),
						options: DEVICE_STATUSES.map((value: DeviceStatus) => ({
							value,
							label: deviceStatusLabel(value),
						})),
						value: filterStatus,
						onChange: setFilterStatus,
					},
					{
						key: 'employee',
						label: t('device.assignedEmployee'),
						options: idOptions(employees()),
						value: filterEmployee,
						onChange: setFilterEmployee,
					},
					{
						key: 'rack',
						label: tp('entity.rack', 1),
						options: idOptions(racks()),
						value: filterRack,
						onChange: setFilterRack,
					},
					{
						key: 'role',
						label: tp('entity.deviceRole', 1),
						options: roleFilterOptions(),
						value: filterRole,
						onChange: setFilterRole,
						exclude: true,
					},
					{
						key: 'manufacturer',
						label: tp('entity.manufacturer', 1),
						options: manufacturerOptions(),
						value: filterManufacturer,
						onChange: setFilterManufacturer,
					},
					{
						key: 'past_eol',
						label: t('manufacturer.pastEol'),
						options: [
							{ value: 'true', label: t('common.yes') },
							{ value: 'false', label: t('common.no') },
						],
						value: filterPastEol,
						onChange: setFilterPastEol,
					},
					{
						key: 'warranty',
						label: t('device.warranty'),
						options: deviceWarrantyOptions(warrantyDays()),
						value: filterWarranty,
						onChange: (value: string[]): void => {
							setFilterWarranty(value)
							if (!value.includes('expiring')) {
								setFilterWarrantyDays('')
							}
						},
					},
					{
						key: 'module',
						label: t('module.filter'),
						options: MODULE_KEYS.map((key: ModuleKey) => ({
							value: key,
							label: moduleLabel(key),
						})),
						value: filterModule,
						onChange: setFilterModule,
					},
				]}
				filtered={
					filterTenant() !== '' ||
					filterType() !== '' ||
					filterSite() !== '' ||
					filterLocation() !== '' ||
					filterDesk() !== '' ||
					tenantContext().kind !== 'all'
				}
				columns={columns}
				columnsKey="devices"
				defaultColumns={[
					'name',
					'status',
					'device_id',
					'role',
					'type',
					'employee',
					'mount',
					'location',
				]}
				rowName={(d: DeviceListItem): string => d.name}
				rowKey={(d: DeviceListItem): string => `${d.kind}-${d.id}`}
				editHref={(d: DeviceListItem): string => `${deviceListHref(d)}/edit`}
				cloneHref={(d: DeviceListItem): string =>
					d.kind === 'vm' ? `/devices/vm/add?clone=${d.id}` : `/devices/add?clone=${d.id}`
				}
				menuActions={(d: DeviceListItem): DropdownMenuItem[] => {
					const actions: DropdownMenuItem[] = []
					if (
						can('edit') &&
						d.kind === 'device' &&
						roleById().get(d.device_role_id)?.can_host_vms === 1
					) {
						actions.push({
							label: t('vm.addVm'),
							icon: IconCloudPlus,
							onSelect: (): void => {
								navigate(
									d.cluster_id === null
										? `/devices/vm/add?host=${d.id}`
										: `/devices/vm/add?cluster=${d.cluster_id}`,
								)
							},
						})
					}
					// A hosted VM follows its host's tenant.
					const hosted =
						d.kind === 'vm' && (d.host_device_id !== null || d.cluster_id !== null)
					if (canGlobal('edit') && !hosted) {
						actions.push({
							label: t('device.moveTenant'),
							icon: IconArrowsExchange,
							onSelect: (): void => {
								setMovingRow(d)
							},
						})
					}
					return actions
				}}
				emptyText={t('device.empty')}
			/>
			<Show when={movingRow()}>
				{(row: () => DeviceListItem): JSX.Element => (
					<MoveTenantDialog
						row={row()}
						on_moved={() => setMovingRow(null)}
						on_close={() => setMovingRow(null)}
					/>
				)}
			</Show>
		</>
	)
}
