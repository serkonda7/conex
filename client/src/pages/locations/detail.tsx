import { Pill } from '@serkonda7/solid-components'
import { IconDevices, IconPlugConnected, IconStack3 } from '@tabler/icons-solidjs'
import { locationHasFloorplan } from 'shared/src/schemas'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_device_list } from '../../api/devices'
import { fetch_drawing_ref } from '../../api/floorplan_drawings'
import { fetch_outlets } from '../../api/outlets'
import { fetch_racks } from '../../api/racks'
import {
	delete_location,
	fetch_location,
	fetch_location_employees,
	fetch_locations,
	fetch_site,
	type LocationListRow,
} from '../../api/tenancy'
import { AttachmentsSection, createOwnerImages } from '../../components/attachments'
import {
	DetailHeader,
	DetailShell,
	type DetailStat,
	DetailStats,
	useDetailDelete,
} from '../../components/detail_page'
import { useObjectExport } from '../../components/document_export_dialog'
import { useCreateDrawing } from '../../components/drawn_plan_link'
import { InlineError } from '../../components/feedback'
import { LocationName } from '../../components/location_name'
import { LocationPlanPreview } from '../../components/plan_preview'
import { PlanButton, storeyTopDown, treeIndent } from '../../components/plan_tree'
import { t } from '../../i18n'
import { locationTypeLabel } from '../../i18n/labels'
import { locationTypeIcon } from '../../lib/icons'
import { createDerived, createRecord, createRowsFor, type ErrorSink } from '../../lib/resource'
import type { Crumb } from '../../lib/router'
import { can } from '../../lib/session'
import { siteTrail } from '../../lib/trails'
import { EmployeeLinks } from '../devices/employee_assignment'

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

/**
 * /locations/:id — location detail: header, the type pill and description,
 * a strip of rack/device/outlet counts linking their lists, spec sheet
 * (employees of a desk, the location tree with floor plans), the floor plan
 * preview and images. With a preview the images sit under the spec sheet.
 */
export function LocationDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [location] = createRecord(id, fetch_location, setError)
	const siteId = (): number | undefined => location()?.site_id
	const parentId = (): number | null | undefined => location()?.parent_id
	const sheets = useObjectExport({
		kind: () => (location()?.type === 'room' ? 'room' : null),
		id: props.id,
		tenantId: () => location()?.tenant_id,
		name: () => location()?.name,
	})
	const [site] = createRecord(siteId, fetch_site, setError)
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
	// Only the totals: the stats link the filtered lists.
	const [racks] = createRecord(
		id,
		(key: number) => fetch_racks({ location: [key], limit: 1 }),
		setError,
	)
	const [devices] = createRecord(
		id,
		(key: number) => fetch_device_list({ location: key, kind: 'device', limit: 1 }),
		setError,
	)
	// Outlets of this location and its descendants, wherever their panel sits.
	const [outlets] = createRecord(
		id,
		(key: number) => fetch_outlets({ location: [key], limit: 1 }),
		setError,
	)
	// Employees sitting at the location when it is a desk.
	const [employees] = createRowsFor(
		() => (location()?.type === 'desk' ? id() : null),
		fetch_location_employees,
		setError,
	)

	const images = createOwnerImages({ location_id: props.id }, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.location',
		name: () => location()?.name,
		id: props.id,
		remove: delete_location,
		setError,
		listRoute: '/locations',
	})

	const stats = (): DetailStat[] => [
		{
			key: 'racks',
			count: racks()?.total ?? 0,
			noun: 'entity.rack',
			icon: IconStack3,
			href: `/racks?location=${props.id}`,
		},
		{
			key: 'devices',
			count: devices()?.total ?? 0,
			noun: 'entity.device',
			icon: IconDevices,
			href: `/devices?location=${props.id}&kind=device`,
		},
		{
			key: 'outlets',
			count: outlets()?.total ?? 0,
			noun: 'entity.outlet',
			icon: IconPlugConnected,
			href: `/outlets?location=${props.id}`,
		},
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
					dropdowns={sheets.dropdowns()}
				/>
				<sheets.Dialog />
				<div class="detail-subheading">
					<span>
						<Pill
							variant="neutral"
							icon={locationTypeIcon(location()?.type ?? 'other')}
						>
							{locationTypeLabel(location()?.type ?? 'other')}
							<Show when={location()?.type === 'floor' && location()?.level != null}>
								{` · ${t('location.storeyNr')} ${location()?.level}`}
							</Show>
						</Pill>
					</span>
					<span class="page-subtitle">
						{location()?.description || t('common.noDescription')}
					</span>
				</div>
				<DetailStats label={t('location.related')} stats={stats()} />

				<div class="location-overview">
					<div class="detail-overview">
						<section class="spec-sheet stacked" aria-label={t('location.details')}>
							<Show when={location()?.type === 'desk'}>
								<section>
									<h4>{t('location.section.general')}</h4>
									<dl>
										<dt>{t('location.employees')}</dt>
										<dd>
											<EmployeeLinks employees={employees() ?? []} />
										</dd>
									</dl>
								</section>
							</Show>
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

						<LocationPlanPreview location={props.id} onError={setError} />
						<div class="location-images">
							<AttachmentsSection id="location-attachments" images={images} />
						</div>
					</div>
				</div>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
