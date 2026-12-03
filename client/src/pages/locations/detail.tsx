import { locationHasFloorplan } from 'shared/src/schemas'
import type { LocationOutletJson } from 'shared/src/types'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceListDevice, type DeviceListItem, fetch_device_list } from '../../api/devices'
import { fetch_drawing_ref } from '../../api/floorplan_drawings'
import { fetch_racks, type RackRow } from '../../api/racks'
import { fetch_device_types } from '../../api/templates'
import {
	delete_location,
	fetch_location,
	fetch_location_employees,
	fetch_location_outlets,
	fetch_locations,
	fetch_site,
	fetch_tenant,
	type LocationListRow,
} from '../../api/tenancy'
import { AttachmentsSection, createOwnerImages } from '../../components/attachments'
import { type DataTableColumn, descriptionColumn } from '../../components/data_table'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RecordLink,
	RelatedPreview,
	type RelatedTab,
	RelatedTabs,
	useDetailDelete,
} from '../../components/detail_page'
import { useCreateDrawing } from '../../components/drawn_plan_link'
import { InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { LocationName } from '../../components/location_name'
import { PlanButton, storeyTopDown, treeIndent } from '../../components/plan_tree'
import type { PluralKey } from '../../i18n'
import { t, tp } from '../../i18n'
import { deviceRoleLabel, locationTypeLabel } from '../../i18n/labels'
import { deviceRoleIcon } from '../../lib/icons'
import { useNameOf } from '../../lib/lookup'
import {
	createDerived,
	createRecord,
	createRows,
	createRowsFor,
	type ErrorSink,
} from '../../lib/resource'
import type { Crumb } from '../../lib/router'
import { can } from '../../lib/session'
import { siteTrail } from '../../lib/trails'
import { EmployeeLinks } from '../devices/employee_assignment'
import { DeviceStatusBadge } from '../devices/status'
import { rackHeightColumn } from '../racks/columns'

/**
 * The site, the location's ancestors, the location itself and its
 * children (top storey first), indented by depth, each with its floor plan
 * at the row end; the location itself offers to draw its own (`offer`).
 */
function LocationTree(props: {
	id: number
	site: Crumb | undefined
	siteId: number | undefined
	locations: LocationListRow[]
	offer: boolean
	onError: ErrorSink
}): JSX.Element {
	const byId = createMemo(() => new Map(props.locations.map((l) => [l.id, l])))
	/** Ancestors, outermost first, then the location itself. */
	const path = createMemo((): LocationListRow[] => {
		const chain: LocationListRow[] = []
		let next = byId().get(props.id)
		while (next && chain.length < 32) {
			chain.unshift(next)
			next = next.parent_id === null ? undefined : byId().get(next.parent_id)
		}
		return chain
	})
	const children = createMemo(() =>
		props.locations.filter((l) => l.parent_id === props.id).sort(storeyTopDown),
	)
	const [sitePlan] = createRecord(
		() => (props.siteId === undefined ? undefined : { site: props.siteId }),
		fetch_drawing_ref,
		props.onError,
	)
	const create = useCreateDrawing(props.onError)
	const Row = (row: { location: LocationListRow; depth: number }): JSX.Element => {
		const current = (): boolean => row.location.id === props.id
		return (
			<li style={treeIndent(row.depth)} classList={{ current: current() }}>
				<span class="plan-tree-name">
					<LocationName location={row.location} current={current()} />
				</span>
				<PlanButton
					plan={
						row.location.floorplan_id === null
							? null
							: { id: row.location.floorplan_id }
					}
					linked={row.location.linked_floorplan}
					focus={{ location: row.location.id }}
					offer={current() && props.offer}
					pending={create.pending()}
					onCreate={() => void create.run({ location: row.location.id })}
				/>
			</li>
		)
	}
	return (
		<ul class="location-tree plan-tree">
			<Show when={props.site}>
				{(site: () => Crumb) => (
					<li style={treeIndent(0)}>
						<span class="plan-tree-name">
							<a href={site().href}>{site().label}</a>
						</span>
						<PlanButton plan={sitePlan()} />
					</li>
				)}
			</Show>
			<For each={path()}>
				{(location: LocationListRow, index: () => number) => (
					<Row location={location} depth={index() + 1} />
				)}
			</For>
			<For each={children()}>
				{(child: LocationListRow) => <Row location={child} depth={path().length + 1} />}
			</For>
		</ul>
	)
}

/** One flat related-object tab listing all its rows. */
function locationTab<Row extends { id: number }>(opts: {
	key: string
	label: string
	rows: () => Row[] | undefined
	loading: () => boolean
	noun: PluralKey
	emptyText: string
	columns: DataTableColumn<Row>[]
}): RelatedTab {
	return {
		key: opts.key,
		label: opts.label,
		count: (opts.rows() ?? []).length,
		content: (): JSX.Element => (
			<RelatedPreview
				rows={opts.rows() ?? []}
				loading={opts.loading()}
				all
				columnLines
				noun={opts.noun}
				emptyText={opts.emptyText}
				columns={opts.columns}
			/>
		),
	}
}

/**
 * /locations/:id — location detail: header with the type icon, spec sheet
 * (general, the location tree with floor plans), the floor plan preview and images, and
 * tabs with the racks, devices and outlets.
 */
export function LocationDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [location] = createRecord(id, fetch_location, setError)
	const siteId = (): number | undefined => location()?.site_id
	const parentId = (): number | null | undefined => location()?.parent_id
	const tenantId = (): number | null | undefined => location()?.tenant_id
	const [site] = createRecord(siteId, fetch_site, setError)
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const trail = createDerived(
		() => ({ site: site(), parent: parentId() ?? null }),
		({ site: siteRow, parent: parentKey }): Promise<Crumb[]> => siteTrail(siteRow, parentKey),
	)
	// The whole site tree, for the hierarchy (ancestors with their types).
	const [siteLocations] = createRowsFor(
		siteId,
		(key: number) => fetch_locations({ site: [key], limit: 200 }),
		setError,
	)
	/**
	 * Own plan offered for buildings, floors and the like, unless the
	 * location is already drawn as a room on another plan.
	 */
	const ownPlanAllowed = (): boolean =>
		locationHasFloorplan(location()?.type ?? 'room') &&
		!(siteLocations() ?? []).some((l) => l.id === props.id && l.linked_floorplan !== null)
	const [racks] = createRowsFor(
		id,
		(key: number) => fetch_racks({ location: [key], limit: 200 }),
		setError,
	)
	const [deviceItems] = createRowsFor(
		id,
		(key: number) => fetch_device_list({ location: key, kind: 'device', limit: 200 }),
		setError,
	)
	const devices = (): DeviceListDevice[] | undefined =>
		deviceItems()?.filter(
			(row: DeviceListItem): row is DeviceListDevice => row.kind === 'device',
		)
	// Employees sitting at the location when it is a desk.
	const [employees] = createRowsFor(
		() => (location()?.type === 'desk' ? id() : null),
		fetch_location_employees,
		setError,
	)
	// Outlets of this location and its descendants, wherever their panel sits.
	const [outlets] = createRowsFor(id, fetch_location_outlets, setError)
	const [roles] = createRows(fetch_device_roles, setError)
	const [deviceTypes] = createRows(fetch_device_types, setError)
	const roleName = useNameOf(roles, deviceRoleLabel)
	const typeName = useNameOf(deviceTypes, (type) => type.model)
	const rackName = useNameOf(racks)
	const roleIcon = (roleId: number): ReturnType<typeof deviceRoleIcon> =>
		deviceRoleIcon(roles()?.find((role) => role.id === roleId)?.icon)

	const images = createOwnerImages({ location_id: props.id }, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.location',
		name: () => location()?.name,
		id: props.id,
		remove: delete_location,
		setError,
		listRoute: '/locations',
	})

	const rackColumns: DataTableColumn<RackRow>[] = [
		{
			key: 'name',
			label: t('common.name'),
			class: 'component-name',
			getValue: (r: RackRow): JSX.Element => <a href={`/racks/${r.id}`}>{r.name}</a>,
		},
		rackHeightColumn(),
		descriptionColumn<RackRow>(),
	]

	const deviceColumns: DataTableColumn<DeviceListDevice>[] = [
		{
			key: 'name',
			label: t('common.name'),
			class: 'component-name',
			getValue: (d: DeviceListDevice): JSX.Element => (
				<IconLabel icon={roleIcon(d.device_role_id)}>
					<a href={`/devices/${d.id}`}>{d.name}</a>
				</IconLabel>
			),
		},
		{
			key: 'status',
			label: t('common.status'),
			getValue: (d: DeviceListDevice): JSX.Element => <DeviceStatusBadge status={d.status} />,
		},
		{
			key: 'role',
			label: tp('entity.deviceRole', 1),
			getValue: (d: DeviceListDevice): string => roleName(d.device_role_id),
		},
		{
			key: 'type',
			label: t('common.type'),
			getValue: (d: DeviceListDevice): JSX.Element => (
				<a href={`/device-types/${d.device_type_id}`}>{typeName(d.device_type_id)}</a>
			),
		},
		{
			key: 'rack',
			label: tp('entity.rack', 1),
			getValue: (d: DeviceListDevice): JSX.Element => (
				<Show when={d.rack_id} fallback="—">
					{(rack: () => number) => (
						<a href={`/racks/${rack()}`}>
							{d.position_u === null
								? d.shelf_id === null
									? rackName(rack())
									: `${rackName(rack())} · ${t('elevation.onShelf')}`
								: t('device.mountPosition', {
										rack: rackName(rack()),
										u: d.position_u,
									})}
						</a>
					)}
				</Show>
			),
		},
	]

	const outletColumns: DataTableColumn<LocationOutletJson>[] = [
		{
			key: 'panel',
			label: t('location.outletPanel'),
			class: 'component-name',
			getValue: (o: LocationOutletJson): JSX.Element => (
				<a href={`/devices/${o.device_id}`}>{o.device_name}</a>
			),
		},
		{
			key: 'port',
			label: t('location.outletPort'),
			getValue: (o: LocationOutletJson): JSX.Element => <code>{o.name}</code>,
		},
		{
			key: 'location',
			label: tp('entity.location', 1),
			getValue: (o: LocationOutletJson): JSX.Element => (
				<a href={`/locations/${o.location_id}`}>{o.location_name}</a>
			),
		},
		{
			key: 'peer',
			label: t('location.outletPeer'),
			getValue: (o: LocationOutletJson): JSX.Element => (
				<Show when={o.peer} fallback="—">
					{(peer: () => NonNullable<LocationOutletJson['peer']>): JSX.Element => (
						<span>
							<a href={`/devices/${peer().device_id}`}>{peer().device_name}</a>{' '}
							<code>{peer().interface_name}</code>
						</span>
					)}
				</Show>
			),
		},
	]

	const tabs = (): RelatedTab[] => [
		locationTab({
			key: 'racks',
			label: tp('entity.rack', 2),
			rows: racks,
			loading: () => racks.loading,
			noun: 'noun.rack',
			emptyText: t('location.noRacks'),
			columns: rackColumns,
		}),
		locationTab({
			key: 'devices',
			label: tp('entity.device', 2),
			rows: devices,
			loading: () => deviceItems.loading,
			noun: 'noun.device',
			emptyText: t('location.noDevices'),
			columns: deviceColumns,
		}),
		locationTab({
			key: 'outlets',
			label: tp('entity.outlet', 2),
			rows: outlets,
			loading: () => outlets.loading,
			noun: 'noun.outlet',
			emptyText: t('location.noOutlets'),
			columns: outletColumns,
		}),
	]

	return (
		<div>
			<DetailShell
				name={location()?.name}
				crumbs={trail()}
				record={location}
				loadingText={t('location.loadingOne')}
				emptyText={t('location.notFound')}
			>
				<DetailHeader
					name={location()?.name}
					editHref={`/locations/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={location()?.description} />

				<div class="detail-overview">
					<section class="spec-sheet stacked" aria-label={t('location.details')}>
						<section>
							<h4>{t('location.section.general')}</h4>
							<dl>
								<dt>{t('common.type')}</dt>
								<dd>{locationTypeLabel(location()?.type ?? 'other')}</dd>
								<Show when={location()?.level != null}>
									<dt>{t('location.storey')}</dt>
									<dd>{location()?.level}</dd>
								</Show>
								<dt>{tp('entity.tenant', 1)}</dt>
								<dd>
									<RecordLink id={tenantId()} record={tenant} base="/tenants" />
								</dd>
								<Show when={location()?.type === 'desk'}>
									<dt>{t('location.employees')}</dt>
									<dd>
										<EmployeeLinks employees={employees() ?? []} />
									</dd>
								</Show>
							</dl>
						</section>
						<section>
							<h4>{t('location.section.locations')}</h4>
							<LocationTree
								id={props.id}
								site={trail()?.[0]}
								siteId={siteId()}
								locations={siteLocations() ?? []}
								offer={ownPlanAllowed() && can('edit')}
								onError={setError}
							/>
						</section>
					</section>

					<div>
						<AttachmentsSection id="location-attachments" images={images} />
					</div>
				</div>

				<RelatedTabs
					id="location-related"
					label={t('location.related')}
					class="flat-table"
					tabs={tabs()}
				/>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
