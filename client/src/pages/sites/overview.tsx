/**
 * Site detail section beside the general data: the site's place in the
 * hierarchy and its locations as a tree, each with its floor plan.
 */
import { locationHasFloorplan } from 'shared/src/schemas'
import { createMemo, For, type JSX, Show } from 'solid-js'
import type { DrawingOwner, FloorplanDrawingListJson } from '../../api/floorplan_drawings'
import type { LocationListRow } from '../../api/tenancy'
import { useCreateDrawing } from '../../components/drawn_plan_link'
import { LocationName } from '../../components/location_name'
import { PlanButton, storeyTopDown, treeIndent } from '../../components/plan_tree'
import type { ErrorSink } from '../../lib/resource'
import type { Crumb } from '../../lib/router'
import { can } from '../../lib/session'

/** A location of the site tree with its own plan, or `offer`: a floor offered to be drawn. */
export interface SiteTreeRow {
	location: LocationListRow
	/** Depth below the site (0: top level). */
	depth: number
	plan: FloorplanDrawingListJson | null
	offer: boolean
}

/**
 * The site's top-level locations, the locations with a plan of their own
 * and, with `canEdit`, the floors offered to be drawn, plus their
 * ancestors, in tree order (siblings top storey first). A floor is offered
 * when it has no plan, is not drawn as a room on another plan, and another
 * floor of its building (or of the site's top level) has a plan or the
 * site has none: a site-wide plan covers the floors of single-storey
 * buildings. Rooms and desks are left out.
 */
export function siteTreeRows(
	plans: readonly FloorplanDrawingListJson[],
	locations: readonly LocationListRow[],
	canEdit: boolean,
): SiteTreeRow[] {
	const planOf = new Map(
		plans.flatMap((p) => (p.location_id === null ? [] : [[p.location_id, p] as const])),
	)
	const sitePlan = plans.some((p) => p.site_id !== null)
	const buildingOf = (l: LocationListRow): number => l.parent_id ?? 0
	const drawnBuildings = new Set(
		locations.filter((l) => l.type === 'floor' && planOf.has(l.id)).map(buildingOf),
	)
	const offered = (l: LocationListRow): boolean =>
		canEdit &&
		l.type === 'floor' &&
		!planOf.has(l.id) &&
		l.linked_floorplan === null &&
		(!sitePlan || drawnBuildings.has(buildingOf(l)))
	// Rooms and desks are left out: they are drawn on their floor's plan.
	const placed = locations.filter((l) => locationHasFloorplan(l.type))
	const byId = new Map(placed.map((l) => [l.id, l]))
	const shown = new Set<number>()
	for (const l of placed) {
		if (l.parent_id === null) {
			shown.add(l.id)
		} else if (planOf.has(l.id) || offered(l)) {
			// The location and its ancestors, so the tree stays connected.
			let next: LocationListRow | undefined = l
			while (next && !shown.has(next.id)) {
				shown.add(next.id)
				next = next.parent_id === null ? undefined : byId.get(next.parent_id)
			}
		}
	}
	const children = new Map<number | null, LocationListRow[]>()
	for (const l of placed) {
		children.set(l.parent_id, [...(children.get(l.parent_id) ?? []), l])
	}
	const rows: SiteTreeRow[] = []
	const visit = (parent: number | null, depth: number): void => {
		for (const location of [...(children.get(parent) ?? [])].sort(storeyTopDown)) {
			if (shown.has(location.id)) {
				rows.push({
					location,
					depth,
					plan: planOf.get(location.id) ?? null,
					offer: offered(location),
				})
				visit(location.id, depth + 1)
			}
		}
	}
	visit(null, 0)
	return rows
}

/**
 * The site's group, the site itself and its locations (see `siteTreeRows`),
 * indented by depth, each with its floor plan at the row end.
 */
export function SiteTree(props: {
	siteId: number
	name: string | undefined
	group: Crumb | undefined
	plans: FloorplanDrawingListJson[]
	locations: LocationListRow[]
	onError: ErrorSink
}): JSX.Element {
	const rows = createMemo(() => siteTreeRows(props.plans, props.locations, can('edit')))
	const sitePlan = (): FloorplanDrawingListJson | undefined =>
		props.plans.find((p) => p.site_id !== null)
	const create = useCreateDrawing(props.onError)
	const draw = (owner: DrawingOwner): void => void create.run(owner)
	const depth = (): number => (props.group ? 1 : 0)
	return (
		<ul class="location-tree plan-tree">
			<Show when={props.group}>
				{(group: () => Crumb) => (
					<li style={treeIndent(0)}>
						<a href={group().href}>{group().label}</a>
					</li>
				)}
			</Show>
			<li style={treeIndent(depth())} class="current">
				<span class="plan-tree-name">
					<strong aria-current="page">{props.name}</strong>
				</span>
				<PlanButton
					plan={sitePlan()}
					offer={can('edit')}
					pending={create.pending()}
					onCreate={() => draw({ site: props.siteId })}
				/>
			</li>
			<For each={rows()}>
				{(row: SiteTreeRow) => (
					<li style={treeIndent(depth() + 1 + row.depth)}>
						<span class="plan-tree-name">
							<LocationName location={row.location} />
						</span>
						<PlanButton
							plan={row.plan}
							linked={row.location.linked_floorplan}
							focus={{ location: row.location.id }}
							offer={row.offer}
							pending={create.pending()}
							onCreate={() => draw({ location: row.location.id })}
						/>
					</li>
				)}
			</For>
		</ul>
	)
}
