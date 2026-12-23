/**
 * Spec-sheet fields and breadcrumbs shared by the device and VM detail
 * pages. Field components render `dt`/`dd` pairs for a `dl`.
 */
import { type JSX, Show } from 'solid-js'
import type { DeviceDetail } from '../../api/devices'
import { ForeignKeyLink } from '../../components/detail_page'
import { IconLabel } from '../../components/icon_label'
import { ScrollLink } from '../../components/scroll_link'
import { t, tp } from '../../i18n'
import { faceLabel } from '../../i18n/labels'
import { deviceRoleIcon } from '../../lib/icons'
import { createDerived } from '../../lib/resource'
import type { Crumb } from '../../lib/router'
import { siteTrail } from '../../lib/trails'
import { DeviceStatusBadge } from './status'

/** Status badge of the record once loaded (the detail header's `extra`). */
export function StatusBadgeOf(props: { row: { status: string } | null | undefined }): JSX.Element {
	return (
		<Show when={props.row}>
			{(row: () => { status: string }): JSX.Element => (
				<DeviceStatusBadge status={row().status} />
			)}
		</Show>
	)
}

/** Device role with its icon. */
export function RoleField(props: {
	id: number | undefined
	loading: boolean
	name: string | undefined
	icon: string | null | undefined
}): JSX.Element {
	return (
		<>
			<dt>{tp('entity.deviceRole', 1)}</dt>
			<dd>
				<IconLabel icon={deviceRoleIcon(props.icon)}>
					<ForeignKeyLink
						id={props.id}
						loading={props.loading}
						name={props.name}
						href={`/device-roles/${props.id ?? ''}`}
					/>
				</IconLabel>
			</dd>
		</>
	)
}

/** Site, location and rack of a device, with its mount in the rack. */
export function PlacementFields(props: {
	device: DeviceDetail | null | undefined
	loading: boolean
}): JSX.Element {
	const siteId = (): number | null | undefined => props.device?.site_id
	const locationId = (): number | null | undefined => props.device?.location_id
	const rackId = (): number | null | undefined => props.device?.rack_id
	const shelfId = (): number | null | undefined => props.device?.shelf_id

	/** Shelf name or U; undefined when the shelf is out of scope (the link shows its id). */
	const shelfLabel = (): string | undefined => {
		const row = props.device
		if (row?.shelf_position_u == null) {
			return undefined
		}
		return t('device.onShelf', {
			name: row.shelf_name || t('common.unitPosition', { u: row.shelf_position_u }),
		})
	}

	/** Where in the rack the device sits: U and face, or its shelf (hidden when unracked). */
	function Mount(): JSX.Element {
		return (
			<Show when={props.device?.position_u != null || shelfId() != null}>
				{' ('}
				<Show
					when={props.device?.position_u != null}
					fallback={
						<ForeignKeyLink
							id={shelfId()}
							loading={props.loading}
							name={shelfLabel()}
							href={`/shelves/${shelfId() ?? ''}/edit`}
						/>
					}
				>
					{t('common.unitPosition', { u: props.device?.position_u ?? '' })}
					{' / '}
					{props.device?.face ? faceLabel(props.device.face) : '—'}
				</Show>
				{')'}
			</Show>
		)
	}

	return (
		<>
			<dt>{tp('entity.site', 1)}</dt>
			<dd>
				<ForeignKeyLink
					id={siteId()}
					loading={props.loading}
					name={props.device?.site_name}
					href={`/sites/${siteId() ?? ''}`}
				/>
			</dd>
			<dt>{tp('entity.location', 1)}</dt>
			<dd>
				<ForeignKeyLink
					id={locationId()}
					loading={props.loading}
					name={props.device?.location_name}
					href={`/locations/${locationId() ?? ''}`}
				/>
			</dd>
			<dt>{tp('entity.rack', 1)}</dt>
			<dd>
				<ForeignKeyLink
					id={rackId()}
					loading={props.loading}
					name={props.device?.rack_name}
					href={`/racks/${rackId() ?? ''}`}
				/>
				<Mount />
			</dd>
		</>
	)
}

/** Tenant of the record. */
export function TenantField(props: {
	id: number | null | undefined
	loading: boolean
	name: string | null | undefined
}): JSX.Element {
	return (
		<>
			<dt>{tp('entity.tenant', 1)}</dt>
			<dd>
				<ForeignKeyLink
					id={props.id}
					loading={props.loading}
					name={props.name}
					href={`/tenants/${props.id ?? ''}`}
				/>
			</dd>
		</>
	)
}

/** Port count, linking to the port section `target`. */
export function PortCountField(props: { target: string; count: number }): JSX.Element {
	return (
		<>
			<dt>{t('device.section.ports')}</dt>
			<dd>
				<ScrollLink target={props.target}>{props.count}</ScrollLink>
			</dd>
		</>
	)
}

/** A related row of the device, as its breadcrumbs name it. */
type TrailRow = { id: number; name: string } | null

/** A related row the device names (null when unset or out of scope). */
const named = (key: number | null, name: string | null): TrailRow =>
	key !== null && name !== null ? { id: key, name } : null

/** Breadcrumbs of a device: its site and location, then its rack. */
async function load_device_trail({
	site,
	location,
	rack,
}: {
	site: TrailRow
	location: number | null
	rack: TrailRow
}): Promise<Crumb[]> {
	return [
		...(await siteTrail(site, location)),
		...(rack ? [{ label: rack.name, href: `/racks/${rack.id}` }] : []),
	]
}

/** Breadcrumbs of the device: its site, location and rack. */
export function createDeviceTrail(
	device: () => DeviceDetail | null | undefined,
): () => Crumb[] | undefined {
	return createDerived(() => {
		const row = device()
		return row
			? {
					site: named(row.site_id, row.site_name),
					location: row.location_id,
					rack: named(row.rack_id, row.rack_name),
				}
			: null
	}, load_device_trail)
}
