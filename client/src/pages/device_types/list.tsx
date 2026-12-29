import type { DeviceTypeEolFilter } from 'shared/src/schemas'
import { createMemo, type JSX } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import {
	type DeviceTypeListRow,
	type DeviceTypeSort,
	delete_device_type,
	fetch_device_types,
	fetch_manufacturers,
} from '../../api/templates'
import { BulkAiActions, BulkAiDialog, createBulkAi } from '../../components/bulk_ai'
import type { DataTableColumn } from '../../components/data_table'
import {
	EntityListPage,
	idOptions,
	idsOf,
	type ListTab,
	useEntityList,
	useQueryFilterList,
} from '../../components/list_page'
import { Markdown } from '../../components/markdown'
import { t, tp } from '../../i18n'
import { deviceTypeEolOptions, yesNo, yesNoOptions } from '../../i18n/labels'
import { useNameOf } from '../../lib/lookup'
import { createRows } from '../../lib/resource'
import { formatDate, isPastEol } from '../../lib/time'
import { deviceRoleOptions } from '../device-roles/options'
import { useDeviceRoleLink } from '../device-roles/role_link'
import { deviceTypeBulkAi } from './bulk_ai'
import {
	deviceTypeDevicesColumn,
	deviceTypeHeightColumn,
	deviceTypeManufacturerColumn,
	deviceTypeModelColumn,
	deviceTypePartNumberColumn,
} from './columns'
import { EolPill } from './eol_pill'
import { SpecLink } from './spec_link'

/** Device types ↔ rack types ↔ device roles tabs. */
export function typeTabs(active: 'device-types' | 'rack-types' | 'device-roles'): ListTab[] {
	return [
		{
			label: tp('entity.deviceType', 2),
			href: '/device-types',
			active: active === 'device-types',
		},
		{ label: tp('entity.rackType', 2), href: '/rack-types', active: active === 'rack-types' },
		{
			label: tp('entity.deviceRole', 2),
			href: '/device-roles',
			active: active === 'device-roles',
		},
	]
}

/**
 * /device-types — device-type list: search (model, part number, manufacturer,
 * description), sortable columns, manufacturer / default role / full depth /
 * EOL filters (manufacturer deep-linkable via `?manufacturer=<id>`
 * from the manufacturer page; manufacturer and role offer only values some
 * type has), and icon actions with delete in a row menu. "+ Add"
 * opens the /device-types/import page, the only way to create device types.
 * Checked rows can be updated with the AI in one run.
 */
export function DeviceTypesPage(): JSX.Element {
	const [filterManufacturer, setFilterManufacturer] = useQueryFilterList('manufacturer')
	const [filterRole, setFilterRole] = useQueryFilterList('role')
	const [filterFullDepth, setFilterFullDepth] = useQueryFilterList('full_depth')
	const [filterEol, setFilterEol] = useQueryFilterList('eol')
	const list = useEntityList({
		noun: 'noun.deviceType',
		sort: 'model' as DeviceTypeSort,
		filters: () => ({
			manufacturer: idsOf(filterManufacturer()),
			role: idsOf(filterRole()),
			// Both values chosen is the same as no filter.
			full_depth:
				filterFullDepth().length === 1 ? filterFullDepth()[0] === 'true' : undefined,
			eol: filterEol().length > 0 ? (filterEol() as DeviceTypeEolFilter[]) : undefined,
		}),
		fetch: fetch_device_types,
		remove: delete_device_type,
	})
	const bulk = createBulkAi(list.setError)
	const [manufacturers] = createRows(fetch_manufacturers, list.setError)
	const [roles] = createRows(fetch_device_roles, list.setError)
	const manufacturerName = useNameOf(manufacturers)
	const roleCell = useDeviceRoleLink(roles)
	// Only manufacturers with device types, plus a chosen one (deep link).
	const manufacturerOptions = createMemo(() =>
		idOptions(
			(manufacturers() ?? []).filter(
				(m) => m.device_type_count > 0 || filterManufacturer().includes(String(m.id)),
			),
		),
	)
	// Only roles some type defaults to, with their ancestors (a role filter
	// includes its child roles), plus chosen ones.
	const roleOptions = createMemo(() => {
		const all = roles() ?? []
		const byId = new Map(all.map((r) => [r.id, r]))
		const used = new Set<number>()
		for (const role of all) {
			if (role.device_type_count === 0 && !filterRole().includes(String(role.id))) {
				continue
			}
			let current: typeof role | undefined = role
			while (current && !used.has(current.id)) {
				used.add(current.id)
				current = current.parent_id === null ? undefined : byId.get(current.parent_id)
			}
		}
		return deviceRoleOptions(all)
			.filter((o) => used.has(o.value as number))
			.map((o) => ({ ...o, value: String(o.value) }))
	})

	const columns: DataTableColumn<DeviceTypeListRow>[] = [
		deviceTypeManufacturerColumn(manufacturerName, { sortable: true }),
		deviceTypeModelColumn({ sortable: true }),
		deviceTypePartNumberColumn({ sortable: true }),
		{
			key: 'role',
			sortable: true,
			label: t('deviceType.defaultRole'),
			getValue: (dt: DeviceTypeListRow): JSX.Element => {
				const id = dt.default_device_role_id
				return id === null ? <span>—</span> : roleCell(id)
			},
		},
		{
			key: 'description',
			sortable: true,
			label: t('common.description'),
			getValue: (dt: DeviceTypeListRow): string => dt.description ?? '—',
		},
		{
			key: 'comments',
			sortable: true,
			label: t('common.comments'),
			class: 'cell-truncate',
			getValue: (dt: DeviceTypeListRow): JSX.Element => (
				<Markdown text={dt.comments} inline />
			),
		},
		deviceTypeHeightColumn({ sortable: true }),
		{
			key: 'is_full_depth',
			sortable: true,
			label: t('common.fullDepth'),
			getValue: (dt: DeviceTypeListRow): string => yesNo(dt.is_full_depth),
		},
		{
			key: 'spec_url',
			sortable: true,
			label: t('deviceType.specUrl'),
			getValue: (dt: DeviceTypeListRow): JSX.Element =>
				dt.spec_url ? <SpecLink url={dt.spec_url} /> : <span>—</span>,
		},
		{
			key: 'eol_date',
			sortable: true,
			label: t('deviceType.eolDate'),
			getValue: (dt: DeviceTypeListRow): JSX.Element =>
				isPastEol(dt.eol_date) ? (
					<EolPill date={dt.eol_date} />
				) : dt.eol_date ? (
					formatDate(dt.eol_date)
				) : (
					'—'
				),
		},
		deviceTypeDevicesColumn({ sortable: true }),
	]

	return (
		<>
			<EntityListPage
				list={list}
				selection={bulk.selection}
				headerActions={<BulkAiActions bulk={bulk} />}
				title={tp('entity.deviceType', 2)}
				tabs={typeTabs('device-types')}
				addHref="/device-types/import"
				deletable={(dt: DeviceTypeListRow): boolean => dt.key === null}
				filters={[
					{
						key: 'manufacturer',
						label: tp('entity.manufacturer', 1),
						options: manufacturerOptions(),
						value: filterManufacturer,
						onChange: setFilterManufacturer,
					},
					{
						key: 'role',
						label: t('deviceType.defaultRole'),
						options: roleOptions(),
						value: filterRole,
						onChange: setFilterRole,
					},
					{
						key: 'full_depth',
						label: t('common.fullDepth'),
						options: yesNoOptions(),
						value: filterFullDepth,
						onChange: setFilterFullDepth,
					},
					{
						key: 'eol',
						label: t('deviceType.eolDate'),
						options: deviceTypeEolOptions(),
						value: filterEol,
						onChange: setFilterEol,
					},
				]}
				columns={columns}
				columnsKey="device-types"
				defaultColumns={['manufacturer', 'model', 'description', 'devices']}
				rowName={(dt: DeviceTypeListRow): string => dt.model}
				editHref={(dt: DeviceTypeListRow): string => `/device-types/${dt.id}/edit`}
				emptyText={t('deviceType.empty')}
			/>
			<BulkAiDialog bulk={bulk} kind={deviceTypeBulkAi} />
		</>
	)
}
