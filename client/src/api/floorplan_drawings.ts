/**
 * Floor plans over the hono RPC client: the owner's plan, create, load,
 * save (one PUT of the whole plan), move to another owner, delete, the editor's candidates, link
 * locations and the building's other floors, the paged list, and the plans
 * an object or outlet is placed on.
 */
import type { Result } from 'better-result'
import type {
	FloorplanCandidateJson,
	FloorplanDesk,
	FloorplanDeskGroup,
	FloorplanDrawingJson,
	FloorplanDrawingListJson,
	FloorplanDrawingPlacementJson,
	FloorplanDrawingPut,
	FloorplanDrawingRefJson,
	FloorplanLinkJson,
	FloorplanLinkLocationJson,
	FloorplanListQuery,
	FloorplanOccupantsJson,
	FloorplanOffset,
	FloorplanOpening,
	FloorplanOutletJson,
	FloorplanPartition,
	FloorplanPillar,
	FloorplanReference,
	FloorplanRoom,
	FloorplanSpanDoor,
	FloorplanStackFloorJson,
	FloorplanStair,
	FloorplanTray,
	FloorplanWall,
	Page,
} from 'shared/src/types'
import { by_id, client, failed, getPage, to_query, to_result } from './client'

export { StaleDrawingError } from './client'

export type {
	FloorplanCandidateJson,
	FloorplanDesk,
	FloorplanDeskGroup,
	FloorplanDrawingJson,
	FloorplanDrawingListJson,
	FloorplanDrawingPlacementJson,
	FloorplanDrawingPut,
	FloorplanLinkJson,
	FloorplanLinkLocationJson,
	FloorplanOccupantsJson,
	FloorplanOffset,
	FloorplanOpening,
	FloorplanOutletJson,
	FloorplanPartition,
	FloorplanPillar,
	FloorplanReference,
	FloorplanRoom,
	FloorplanSpanDoor,
	FloorplanStackFloorJson,
	FloorplanStair,
	FloorplanTray,
	FloorplanWall,
}

/** Owner of a floor plan: a site or a location. */
export type DrawingOwner = { site: number } | { location: number }

/** The owner's floor plan, or `null` without one. */
export async function fetch_drawing_ref(
	owner: DrawingOwner,
): Promise<Result<FloorplanDrawingRefJson | null, Error>> {
	const res = await client['floorplan-drawings'].owner.$get({
		query: to_query({
			site: 'site' in owner ? owner.site : undefined,
			location: 'location' in owner ? owner.location : undefined,
		}),
	})
	return to_result<FloorplanDrawingRefJson | null>(res, failed.load('noun.floorplan'))
}

/** Creates the owner's empty floor plan with the default sheet. */
export async function create_drawing(
	owner: DrawingOwner,
): Promise<Result<FloorplanDrawingJson, Error>> {
	const res = await client['floorplan-drawings'].$post({
		json: 'site' in owner ? { site_id: owner.site } : { location_id: owner.location },
	})
	return to_result<FloorplanDrawingJson>(res, failed.create('noun.floorplan'))
}

/**
 * Placed outlets of a device: a patch panel's own placed rear ports, or the
 * placed rear ports any other device's ports are cabled to.
 */
export async function fetch_outlets(
	deviceId: number,
): Promise<Result<FloorplanOutletJson[], Error>> {
	const res = await client['floorplan-drawings'].outlets.$get({
		query: to_query({ device: deviceId }),
	})
	return to_result<FloorplanOutletJson[]>(res, failed.list('noun.floorplan'))
}

/** What a floor-plan link lookup is about: exactly one of the four ids. */
export type FloorplanLinkTarget =
	{ location: number } | { rack: number } | { device: number } | { interface: number }

/**
 * Floor plans referencing an object: the plan a rack, device or outlet port
 * is placed on (0 or 1), or the plans whose rooms or desks link to a location.
 */
export async function fetch_floorplan_links(
	target: FloorplanLinkTarget,
): Promise<Result<FloorplanLinkJson[], Error>> {
	const res = await client['floorplan-drawings'].links.$get({
		query: to_query({
			location: 'location' in target ? target.location : undefined,
			rack: 'rack' in target ? target.rack : undefined,
			device: 'device' in target ? target.device : undefined,
			interface: 'interface' in target ? target.interface : undefined,
		}),
	})
	return to_result<FloorplanLinkJson[]>(res, failed.list('noun.floorplan'))
}

export async function fetch_drawing(id: number): Promise<Result<FloorplanDrawingJson, Error>> {
	const res = await client['floorplan-drawings'][':id'].$get(by_id(id))
	return to_result<FloorplanDrawingJson>(res, failed.load('noun.floorplan'))
}

/**
 * Replaces the whole plan; answers with the saved plan. With `base_updated_at`
 * a plan changed since then is left alone (`StaleDrawingError`).
 */
export async function put_drawing(
	id: number,
	plan: FloorplanDrawingPut,
): Promise<Result<FloorplanDrawingJson, Error>> {
	const res = await client['floorplan-drawings'][':id'].$put({ ...by_id(id), json: plan })
	return to_result<FloorplanDrawingJson>(res, failed.update('noun.floorplan'))
}

/** Moves the plan to another site or location; answers with the moved plan. */
export async function move_drawing(
	id: number,
	owner: DrawingOwner,
): Promise<Result<FloorplanDrawingJson, Error>> {
	const res = await client['floorplan-drawings'][':id'].move.$post({
		...by_id(id),
		json: 'site' in owner ? { site_id: owner.site } : { location_id: owner.location },
	})
	return to_result<FloorplanDrawingJson>(res, failed.update('noun.floorplan'))
}

export async function delete_drawing(id: number): Promise<Result<unknown, Error>> {
	const res = await client['floorplan-drawings'][':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.floorplan'))
}

/** Racks, devices and outlets the editor may place (those on this plan included). */
export async function fetch_drawing_candidates(
	id: number,
): Promise<Result<FloorplanCandidateJson[], Error>> {
	const res = await client['floorplan-drawings'][':id'].candidates.$get(by_id(id))
	return to_result<FloorplanCandidateJson[]>(res, failed.load('noun.floorplan'))
}

/** Locations desks and rooms of this plan may link to. */
export async function fetch_drawing_locations(
	id: number,
): Promise<Result<FloorplanLinkLocationJson[], Error>> {
	const res = await client['floorplan-drawings'][':id'].locations.$get(by_id(id))
	return to_result<FloorplanLinkLocationJson[]>(res, failed.load('noun.floorplan'))
}

/** The other stacked floors of this plan's building, lowest first. */
export async function fetch_drawing_stack(
	id: number,
): Promise<Result<FloorplanStackFloorJson[], Error>> {
	const res = await client['floorplan-drawings'][':id'].stack.$get(by_id(id))
	return to_result<FloorplanStackFloorJson[]>(res, failed.load('noun.floorplan'))
}

/** Employees, desk outlets and racked devices of the plan and its building's floors. */
export async function fetch_drawing_occupants(
	id: number,
): Promise<Result<FloorplanOccupantsJson, Error>> {
	const res = await client['floorplan-drawings'][':id'].occupants.$get(by_id(id))
	return to_result<FloorplanOccupantsJson>(res, failed.load('noun.floorplan'))
}

/** One page of the floor plans, narrowed by search, site and tenant filters. */
export async function fetch_drawings(
	filters: Partial<FloorplanListQuery>,
): Promise<Result<Page<FloorplanDrawingListJson>, Error>> {
	return getPage<FloorplanDrawingListJson>(
		filters,
		(paged) =>
			client['floorplan-drawings'].$get({
				query: to_query({
					...paged,
					site: filters.site,
					tenant: filters.tenant,
					tenant_group: filters.tenant_group,
					sort: filters.sort ?? 'site',
					order: filters.order ?? 'asc',
				}),
			}),
		failed.list('noun.floorplan'),
	)
}
