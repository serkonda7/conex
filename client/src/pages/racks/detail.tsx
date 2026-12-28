import { Result } from 'better-result'
import type {
	ElevationDeviceRef,
	ElevationShelfDeviceRef,
	ElevationShelfRef,
} from 'shared/src/types'
import { type Accessor, createEffect, createMemo, createSignal, type JSX, on, Show } from 'solid-js'
import { type DeviceRow, fetch_devices, swap_devices, update_device } from '../../api/devices'
import { delete_rack, fetch_elevation, fetch_rack, fetch_racks } from '../../api/racks'
import { update_shelf } from '../../api/shelves'
import {
	type DeviceTypeRow,
	fetch_device_types,
	fetch_manufacturers,
	fetch_rack_type,
} from '../../api/templates'
import { fetch_location, fetch_site, fetch_tenant } from '../../api/tenancy'
import { AttachmentsSection, createOwnerImages } from '../../components/attachments'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import {
	DetailCard,
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	ForeignKeyLink,
	RecordLink,
	useDetailDelete,
} from '../../components/detail_page'
import { useObjectExport } from '../../components/document_export_dialog'
import { InlineError, Loading } from '../../components/feedback'
import { FloorplanLinks } from '../../components/floorplan_links'
import { useSort } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { faceLabel } from '../../i18n/labels'
import { drag_inside } from '../../lib/drag'
import { useNameOf } from '../../lib/lookup'
import { createDerived, createRecord, createRows, createRowsFor } from '../../lib/resource'
import { type Crumb, navigate, path } from '../../lib/router'
import { can } from '../../lib/session'
import { siteTrail } from '../../lib/trails'
import { RackDeviceDialog } from './device_dialog'
import { RackDevicePopover, RackShelfPopover } from './device_popover'
import { createRackDrag, elevation_device, RackElevation, type RackFace } from './elevation'

// Module-level loaders: their identity keys the query cache.
const fetch_rack_devices = (rack: number): ReturnType<typeof fetch_devices> =>
	fetch_devices({ rack: [rack] })
const fetch_racks_when_open = (_: true): ReturnType<typeof fetch_racks> => fetch_racks()
const load_rack_trail = ({
	site,
	location,
}: {
	site: Parameters<typeof siteTrail>[0]
	location: number | null
}): Promise<Crumb[]> => siteTrail(site, location)

/** What the open popover shows and the `data-info-key` of its button. */
interface OpenInfo {
	kind: 'device' | 'shelf'
	id: number
	key: string
}

/**
 * /racks/:id — rack detail: header with name/description, two-column
 * layout (details left, elevation right) with a utilization strip and the
 * NetBox-like visual elevation (front/rear faces, spanning multi-U blocks,
 * click-free-U to install devices or shelves).
 */
export function RackDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	/** Failed drag and drop or shelf removal, shown right above the elevation. */
	const [placementError, setPlacementError] = createSignal<string | null>(null)
	const [pendingU, setPendingU] = createSignal<number | null>(null)
	const [face, setFace] = createSignal<RackFace>('front')
	const [selectingDevice, setSelectingDevice] = createSignal(false)
	/** Shelf the device selector places onto; null = the pending U. */
	const [targetShelf, setTargetShelf] = createSignal<ElevationShelfRef | null>(null)

	const id = (): number => props.id
	const [rack] = createRecord(id, fetch_rack, setError)
	const siteId = (): number | undefined => rack()?.site_id
	const locationId = (): number | null | undefined => rack()?.location_id
	const tenantId = (): number | null | undefined => rack()?.tenant_id
	const rackTypeId = (): number | null | undefined => rack()?.rack_type_id
	const [site] = createRecord(siteId, fetch_site, setError)
	const sheets = useObjectExport({
		kind: () => 'rack',
		id: props.id,
		tenantId: () => tenantId() ?? site()?.tenant_id,
		name: () => rack()?.name,
	})
	const [location] = createRecord(locationId, fetch_location, setError)
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [rackType] = createRecord(rackTypeId, fetch_rack_type, setError)
	const images = createOwnerImages({ rack_id: props.id }, setError)
	const trail = createDerived(
		() => ({ site: site(), location: locationId() ?? null }),
		load_rack_trail,
	)
	const [elevation] = createRecord(id, fetch_elevation, setError)
	const [rackDevices] = createRowsFor(id, fetch_rack_devices, setError)
	const unrackedDevices = (): DeviceRow[] =>
		(rackDevices() ?? []).filter((d) => d.position_u === null && d.shelf_id === null)
	const [deviceTypes] = createRows(fetch_device_types, setError)
	const [manufacturers] = createRows(fetch_manufacturers, setError)
	const manufacturerName = useNameOf(manufacturers)
	// Rack names only show in the device selector.
	const [racks] = createRowsFor(
		() => (selectingDevice() ? true : null),
		fetch_racks_when_open,
		setError,
	)
	const rackName = useNameOf(racks)
	/** Where a candidate device is already racked, shown in the device selector. */
	function placementNote(device: DeviceRow): string | undefined {
		if (device.rack_id === null) {
			return undefined
		}
		const rackLabel = rackName(device.rack_id)
		const place =
			device.shelf_id !== null
				? `${rackLabel} · ${t('elevation.onShelf')}`
				: device.position_u !== null
					? `${t('device.mountPosition', { rack: rackLabel, u: device.position_u })}${device.face ? ` (${faceLabel(device.face)})` : ''}`
					: rackLabel
		return t('device.rackedIn', { place })
	}

	const deviceTypesById = createMemo(
		() => new Map<number, DeviceTypeRow>((deviceTypes() ?? []).map((type) => [type.id, type])),
	)
	function deviceTypeOf(typeId: number): DeviceTypeRow | undefined {
		return deviceTypesById().get(typeId)
	}

	function manufacturerNameOf(deviceTypeId: number): string {
		return manufacturerName(deviceTypeOf(deviceTypeId)?.manufacturer_id)
	}
	const { sort, order, handleSort, clearSort } = useSort<'name' | 'type' | 'manufacturer'>(
		'rack-unracked-devices',
		'name',
	)
	const sortedUnrackedDevices = createMemo(() => {
		const rows = [...unrackedDevices()]
		const key = sort()
		if (!key) {
			return rows
		}
		const fieldValue = (device: DeviceRow): string => {
			switch (key) {
				case 'name':
					return device.name
				case 'type':
					return deviceTypeOf(device.device_type_id)?.model ?? ''
				case 'manufacturer':
					return manufacturerNameOf(device.device_type_id)
			}
		}
		return rows.sort((a, b) => {
			const comparison = fieldValue(a).localeCompare(fieldValue(b), undefined, {
				sensitivity: 'base',
			})
			return order() === 'asc' ? comparison : -comparison
		})
	})

	const drag = createRackDrag()

	/** Open popover: its device or shelf and the button it hangs on. */
	const [info, setInfo] = createSignal<OpenInfo | null>(null)
	const infoDevice = (): ReturnType<typeof elevation_device> => {
		const open = info()
		const data = elevation()
		return open?.kind === 'device' && data
			? elevation_device(data.units, data.shelves, open.id)
			: undefined
	}
	const infoShelf = (): ElevationShelfRef | undefined => {
		const open = info()
		return open?.kind === 'shelf'
			? elevation()?.shelves.find((shelf) => shelf.id === open.id)
			: undefined
	}
	function toggleInfo(open: OpenInfo): void {
		setInfo(info()?.key === open.key ? null : open)
	}
	// Closed by navigating, dragging and the device or shelf leaving the rack.
	createEffect(on(path, () => setInfo(null), { defer: true }))
	createEffect(() => {
		if (drag.item() || (info() && elevation() && !infoDevice() && !infoShelf())) {
			setInfo(null)
		}
	})
	let root!: HTMLDivElement

	const editable = (): boolean => can('edit')

	/** An unracked device as the elevation drags it (no U, no face yet). */
	function elevationRef(device: DeviceRow): ElevationDeviceRef {
		const type = deviceTypeOf(device.device_type_id)
		return {
			id: device.id,
			name: device.name,
			face: null,
			position_u: 0,
			u_height: type?.u_height ?? 1,
			status: device.status,
			device_type_id: device.device_type_id,
			device_type_model: type?.model ?? '',
			// Only used for dragging; list rows carry no role.
			role_name: '',
			role_key: null,
			role_icon: null,
			is_full_depth: type?.is_full_depth ?? true,
		}
	}

	function startUnrackedDrag(e: DragEvent, device: DeviceRow): void {
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move'
			e.dataTransfer.setData('text/plain', device.name)
		}
		drag.start({ kind: 'device', device: elevationRef(device), face: null, grab: 0 })
	}

	function draggingUnracked(deviceId: number): boolean {
		const item = drag.item()
		return item?.kind === 'device' && item.face === null && item.device.id === deviceId
	}

	/** Racked and shelved devices can be dropped onto the unracked list. */
	function unrackable(): boolean {
		const item = drag.item()
		return item?.kind === 'shelved' || (item?.kind === 'device' && item.face !== null)
	}

	function onUnrackedDragOver(e: DragEvent): void {
		if (!unrackable()) {
			return
		}
		e.preventDefault()
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move'
		}
		drag.over({ kind: 'unrack' })
	}

	function onUnrackedDragLeave(e: DragEvent): void {
		if (drag.target()?.kind === 'unrack' && !drag_inside(e, e.currentTarget as HTMLElement)) {
			drag.over(null)
		}
	}

	function onUnrackedDrop(e: DragEvent): void {
		const item = drag.item()
		const accepted = unrackable()
		drag.end()
		if (!item || !accepted) {
			return
		}
		e.preventDefault()
		if (item.kind === 'shelved') {
			void removeFromShelf(item.device)
		} else if (item.kind === 'device') {
			void unrackDevice(item.device)
		}
	}

	const unrackedColumns: DataTableColumn<DeviceRow>[] = [
		{
			key: 'name',
			label: t('common.name'),
			sortable: true,
			getValue: (device: DeviceRow): JSX.Element => (
				<a
					href={`/devices/${device.id}`}
					classList={{
						'rack-u-movable': editable(),
						'rack-u-dragging': draggingUnracked(device.id),
					}}
					title={editable() ? t('rack.unrackedDragHint') : undefined}
					draggable={editable()}
					onDragStart={(e: DragEvent): void => {
						if (!editable()) {
							e.preventDefault()
							return
						}
						startUnrackedDrag(e, device)
					}}
					onDragEnd={() => drag.end()}
				>
					{device.name}
				</a>
			),
		},
		{
			key: 'type',
			label: t('common.type'),
			sortable: true,
			getValue: (device: DeviceRow): string =>
				deviceTypeOf(device.device_type_id)?.model ?? String(device.device_type_id),
		},
		{
			key: 'manufacturer',
			label: tp('entity.manufacturer', 1),
			sortable: true,
			getValue: (device: DeviceRow): string => manufacturerNameOf(device.device_type_id),
		},
	]

	const occupiedU = createMemo(
		() => elevation()?.units.filter((u) => u.device !== null || u.shelf !== null).length ?? 0,
	)
	/** Rack height is owned by the rack type; the stored rack row is only a fallback. */
	const displayHeight = createMemo(
		() => elevation()?.height_u ?? rackType()?.u_height ?? rack()?.height_u ?? 0,
	)
	const totalU = displayHeight
	const utilPct = createMemo(() =>
		totalU() > 0 ? Math.round((occupiedU() / totalU()) * 100) : 0,
	)
	const handleDelete = useDetailDelete({
		noun: 'noun.rack',
		name: () => rack()?.name,
		id: props.id,
		remove: delete_rack,
		setError,
		listRoute: '/racks',
	})

	function pickU(u: number, pickedFace: RackFace): void {
		setPendingU(u)
		setFace(pickedFace)
	}

	/** Device-add deep link carrying the rack's tenant, site and location. */
	function deviceAddRoute(extra: Record<string, string>): string {
		const params = new URLSearchParams({ rack: String(props.id), ...extra })
		const currentRack = rack()
		if (currentRack?.tenant_id !== null && currentRack?.tenant_id !== undefined) {
			params.set('tenant', String(currentRack.tenant_id))
		}
		if (currentRack?.site_id !== null && currentRack?.site_id !== undefined) {
			params.set('site', String(currentRack.site_id))
		}
		if (currentRack?.location_id !== null && currentRack?.location_id !== undefined) {
			params.set('location', String(currentRack.location_id))
		}
		return `/devices/add?${params.toString()}`
	}

	function installDevice(u: number, targetFace: RackFace = face()): void {
		navigate(deviceAddRoute({ position_u: String(u), face: targetFace }))
	}

	function installShelf(u: number, targetFace: RackFace = face()): void {
		navigate(`/shelves/add?rack=${props.id}&position_u=${u}&face=${targetFace}`)
	}

	function openDeviceSelector(u: number, targetFace: RackFace): void {
		pickU(u, targetFace)
		setTargetShelf(null)
		setSelectingDevice(true)
	}

	function openShelfDeviceSelector(shelf: ElevationShelfRef): void {
		setTargetShelf(shelf)
		setSelectingDevice(true)
	}

	function addShelfDevice(shelf: ElevationShelfRef): void {
		navigate(deviceAddRoute({ shelf: String(shelf.id) }))
	}

	function refreshPlacement(result: Result<DeviceRow, Error>): void {
		if (Result.isError(result)) {
			setPlacementError(result.error.message)
		}
	}

	/** Takes a device off its shelf; it stays assigned to this rack. */
	async function removeFromShelf(device: ElevationShelfDeviceRef): Promise<void> {
		setPlacementError(null)
		refreshPlacement(await update_device(device.id, { shelf_id: null }))
	}

	/** Drag and drop out of the elevation: the device stays assigned to this rack. */
	async function unrackDevice(device: ElevationDeviceRef): Promise<void> {
		setPlacementError(null)
		refreshPlacement(await update_device(device.id, { position_u: null, face: null }))
	}

	/** Drag and drop onto a shelf. */
	async function shelveDevice(deviceId: number, shelf: ElevationShelfRef): Promise<void> {
		setPlacementError(null)
		refreshPlacement(await update_device(deviceId, { shelf_id: shelf.id }))
	}

	/** Drag and drop: moves a shelf to another U or face. */
	async function moveShelf(
		shelf: ElevationShelfRef,
		position_u: number,
		targetFace: RackFace | null,
	): Promise<void> {
		setPlacementError(null)
		const result = await update_shelf(shelf.id, { position_u, face: targetFace })
		if (Result.isError(result)) {
			setPlacementError(result.error.message)
		}
	}

	/** Drag and drop: mounts a device at a U or face of this rack. */
	async function moveDevice(
		device: ElevationDeviceRef,
		position_u: number,
		targetFace: RackFace | null,
	): Promise<void> {
		setPlacementError(null)
		refreshPlacement(await update_device(device.id, { position_u, face: targetFace }))
	}

	/** Drag and drop onto another device: the two trade places. */
	async function swapDevices(
		device: ElevationDeviceRef,
		other: ElevationDeviceRef,
	): Promise<void> {
		setPlacementError(null)
		const result = await swap_devices(device.id, other.id)
		if (Result.isError(result)) {
			setPlacementError(result.error.message)
		}
	}

	/** Places the device at the pending U or onto the target shelf. */
	function placeDevice(device: DeviceRow): Promise<Result<DeviceRow, Error>> {
		const shelf = targetShelf()
		return shelf
			? update_device(device.id, { shelf_id: shelf.id })
			: update_device(device.id, {
					rack_id: props.id,
					position_u: pendingU(),
					face: face(),
				})
	}

	return (
		<div ref={root}>
			<DetailShell
				name={rack()?.name}
				crumbs={trail()}
				record={rack}
				loadingText={t('rack.loadingOne')}
				emptyText={t('rack.notFound')}
			>
				<DetailHeader
					name={rack()?.name}
					extra={<span>{t('common.heightUnits', { count: displayHeight() })}</span>}
					testId="rack-detail-title"
					editHref={`/racks/${props.id}/edit`}
					onDelete={handleDelete}
					dropdowns={sheets.dropdowns()}
				/>
				<sheets.Dialog />
				<DetailSubtitle description={rack()?.description} />

				<div class="detail-columns">
					<div>
						<DetailCard label={t('rack.details')}>
							<dt>{tp('entity.tenant', 1)}</dt>
							<dd>
								<RecordLink id={tenantId()} record={tenant} base="/tenants" />
							</dd>
							<dt>{tp('entity.site', 1)}</dt>
							<dd>
								<RecordLink id={siteId()} record={site} base="/sites" />
							</dd>
							<dt>{tp('entity.location', 1)}</dt>
							<dd>
								<RecordLink id={locationId()} record={location} base="/locations" />
							</dd>
							<dt>{tp('entity.rackType', 1)}</dt>
							<dd>
								<ForeignKeyLink
									id={rackType()?.manufacturer_id ?? null}
									loading={manufacturers.loading}
									name={
										manufacturers()?.find(
											(m) => m.id === rackType()?.manufacturer_id,
										)?.name
									}
									href={`/manufacturers/${rackType()?.manufacturer_id ?? ''}`}
								/>
								{' / '}
								<ForeignKeyLink
									id={rackTypeId()}
									loading={rackType.loading}
									name={rackType()?.model}
									href={`/rack-types/${rackTypeId() ?? ''}`}
								/>
							</dd>
							<FloorplanLinks
								target={{ rack: props.id }}
								label="floorplan.onPlanOf"
								onError={setError}
							/>
						</DetailCard>

						<section
							class="rack-unracked"
							classList={{ 'rack-drop-unrack': drag.target()?.kind === 'unrack' }}
							aria-label={t('rack.unracked')}
							onDragOver={onUnrackedDragOver}
							onDragLeave={onUnrackedDragLeave}
							onDrop={onUnrackedDrop}
						>
							<h3>
								{t('rack.unracked')}{' '}
								<span class="badge">{unrackedDevices().length}</span>
							</h3>
							<Show
								when={
									!rackDevices.loading &&
									!deviceTypes.loading &&
									!manufacturers.loading
								}
								fallback={<Loading message={t('rack.loadingUnracked')} />}
							>
								<Show
									when={unrackedDevices().length > 0}
									fallback={
										<p class="rack-unracked-empty">{t('rack.noUnracked')}</p>
									}
								>
									<DataTable
										rows={sortedUnrackedDevices}
										getRowId={(device: DeviceRow): number => device.id}
										sortKey={sort}
										sortDirection={order}
										onSort={handleSort}
										onSortClear={clearSort}
										columns={unrackedColumns}
									/>
								</Show>
							</Show>
						</section>

						<AttachmentsSection id="rack-attachments" images={images} />
					</div>

					<div>
						<div
							class="rack-util"
							data-testid="rack-utilization"
							role="status"
							aria-label={t('rack.utilLabel', { used: occupiedU(), total: totalU() })}
						>
							<span>
								{t('rack.util', {
									used: occupiedU(),
									total: totalU(),
									pct: utilPct(),
								})}
							</span>
							<span class="rack-util-bar" aria-hidden="true">
								<span class="rack-util-fill" style={{ width: `${utilPct()}%` }} />
							</span>
						</div>
						<InlineError message={placementError()} alert />
						<Show
							when={elevation()}
							fallback={<Loading message={t('rack.loadingElevation')} />}
						>
							<RackElevation
								units={elevation()?.units ?? []}
								shelves={elevation()?.shelves ?? []}
								selected_u={pendingU()}
								selected_face={face()}
								on_select_u={pickU}
								on_select_device={openDeviceSelector}
								on_add_device={installDevice}
								on_add_shelf={installShelf}
								on_move_device={(
									device: ElevationDeviceRef,
									position_u: number,
									targetFace: RackFace | null,
								): void => void moveDevice(device, position_u, targetFace)}
								on_swap_devices={(
									device: ElevationDeviceRef,
									other: ElevationDeviceRef,
								): void => void swapDevices(device, other)}
								on_move_shelf={(
									shelf: ElevationShelfRef,
									position_u: number,
									targetFace: RackFace | null,
								): void => void moveShelf(shelf, position_u, targetFace)}
								on_shelve_device={(
									deviceId: number,
									shelf: ElevationShelfRef,
								): void => void shelveDevice(deviceId, shelf)}
								drag={drag}
								readonly={!editable()}
								device_info={{
									get open(): string | null {
										return info()?.key ?? null
									},
									toggle: (deviceId: number, key: string): void =>
										toggleInfo({ kind: 'device', id: deviceId, key }),
									toggle_shelf: (shelfId: number, key: string): void =>
										toggleInfo({ kind: 'shelf', id: shelfId, key }),
								}}
								shelf_actions={{
									on_add_shelf_device: addShelfDevice,
									on_select_shelf_device: openShelfDeviceSelector,
									on_remove_shelf_device: (
										device: ElevationShelfDeviceRef,
									): void => void removeFromShelf(device),
								}}
							/>
						</Show>
						<Show when={selectingDevice()}>
							<RackDeviceDialog
								title={
									targetShelf()
										? t('rack.selectDeviceForShelf', {
												name:
													targetShelf()?.name ||
													t('common.unitPosition', {
														u: targetShelf()?.position_u ?? '',
													}),
											})
										: t('rack.selectDeviceForU', {
												unit: t('common.unitPosition', {
													u: pendingU() ?? '',
												}),
												face: faceLabel(face()),
											})
								}
								tenant_id={rack()?.tenant_id}
								mountable={targetShelf() === null}
								get_note={placementNote}
								on_select={placeDevice}
								on_close={() => {
									setSelectingDevice(false)
									setTargetShelf(null)
								}}
							/>
						</Show>
					</div>
				</div>
			</DetailShell>

			<InlineError message={error()} />

			<Show when={info()} keyed>
				{(open: OpenInfo): JSX.Element => {
					const anchor = {
						anchor_key: open.key,
						anchor: (): HTMLElement | null =>
							root.querySelector<HTMLElement>(`[data-info-key="${open.key}"]`),
						on_close: (): void => void setInfo(null),
					}
					return (
						<>
							<Show when={infoDevice()}>
								{(
									device: Accessor<NonNullable<ReturnType<typeof infoDevice>>>,
								): JSX.Element => (
									<RackDevicePopover
										{...anchor}
										device={device()}
										revision={elevation()}
									/>
								)}
							</Show>
							<Show when={infoShelf()}>
								{(shelf: Accessor<ElevationShelfRef>): JSX.Element => (
									<RackShelfPopover
										{...anchor}
										shelf={shelf()}
										revision={elevation()}
										on_info={(device: ElevationShelfDeviceRef): void =>
											void setInfo({
												kind: 'device',
												id: device.id,
												key: open.key,
											})
										}
										on_remove={
											editable()
												? (device: ElevationShelfDeviceRef): void =>
														void removeFromShelf(device)
												: undefined
										}
									/>
								)}
							</Show>
						</>
					)
				}}
			</Show>
		</div>
	)
}
