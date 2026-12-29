/**
 * What the plan view's search finds on one floor, and the geometry the room
 * popover shares with it. A hit carries the deep-link focus that shows it
 * (`floorplan_link`).
 */
import type {
	FloorplanDrawingJson,
	FloorplanDrawingPlacementJson,
	FloorplanOccupantsJson,
} from '../api/floorplan_drawings'
import { t } from '../i18n'
import type { FloorplanFocus } from '../lib/floorplan_link'
import { deskGroupDesk, deskOutline, type Point, polygonCenter } from './drawn_plan_geometry'
import { inRoom } from './drawn_plan_rooms'
import { deskSeats, locationNames, stageItems } from './drawn_plan_stage'

/** Kinds in the order a floor lists them. */
export const HIT_KINDS = ['rack', 'device', 'outlet', 'room', 'desk', 'employee'] as const

export type HitKind = (typeof HIT_KINDS)[number]

export interface SearchHit {
	key: string
	kind: HitKind
	label: string
	/** Where it is: a rack or location name. */
	detail?: string
	/** Lowercased text the query is matched against. */
	terms: string
	focus: FloorplanFocus
}

/** The focus that shows a placed rack, device or outlet. */
export function placementFocus(placement: FloorplanDrawingPlacementJson): FloorplanFocus {
	if (placement.rack_id !== null) {
		return { rack: placement.rack_id }
	}
	if (placement.device_id !== null) {
		return { device: placement.device_id }
	}
	return { interface: placement.port?.ports[0]?.id ?? 0 }
}

/** The plan's markers inside `room`, by name. */
export function placementsIn(
	drawing: FloorplanDrawingJson,
	room: { points: Point[] },
): FloorplanDrawingPlacementJson[] {
	return drawing.placements
		.filter((p: FloorplanDrawingPlacementJson) => inRoom([p.x, p.y], [room]))
		.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

/** Locations of the desks drawn inside `room`. */
export function deskLocationsIn(
	drawing: FloorplanDrawingJson,
	room: { points: Point[] },
): number[] {
	const desks = [
		...drawing.desks.map((desk) => ({
			at: polygonCenter(deskOutline(desk)),
			location: desk.location_id,
		})),
		...drawing.desk_groups.flatMap((group) =>
			group.location_ids.map((location, i) => ({
				at: polygonCenter(deskGroupDesk(group, i)),
				location,
			})),
		),
	]
	return desks.flatMap(({ at, location }) =>
		location !== undefined && location !== null && inRoom(at, [room]) ? [location] : [],
	)
}

function hit(entry: Omit<SearchHit, 'terms'>, ...extra: string[]): SearchHit {
	return { ...entry, terms: [entry.label, ...extra].join(' ').toLocaleLowerCase() }
}

/** Everything searchable on `drawing`'s floor; `occupants` adds employees and racked devices. */
export function floorHits(
	drawing: FloorplanDrawingJson,
	occupants: FloorplanOccupantsJson | null,
): SearchHit[] {
	const names = locationNames(drawing.linked_locations)
	const hits: SearchHit[] = drawing.placements.map((placement) =>
		hit(
			{
				key: `placement:${placement.id}`,
				kind: placement.port ? 'outlet' : placement.rack_id !== null ? 'rack' : 'device',
				label: placement.name,
				focus: placementFocus(placement),
			},
			...(placement.port?.ports.map((port) => port.name) ?? []),
		),
	)
	const racks = new Map(
		drawing.placements.flatMap((p) => (p.rack_id !== null ? [[p.rack_id, p.name]] : [])) as [
			number,
			string,
		][],
	)
	for (const device of occupants?.racked_devices ?? []) {
		const rack = racks.get(device.rack_id)
		if (rack !== undefined) {
			hits.push(
				hit({
					key: `racked:${device.id}`,
					kind: 'device',
					label: device.name,
					detail: t('drawnPlan.inRack', { name: rack }),
					focus: { rack: device.rack_id },
				}),
			)
		}
	}
	/** Linked locations drawn on this floor, rooms first. */
	const drawn = new Map<number, 'room' | 'desk'>()
	for (const room of drawing.rooms) {
		if (room.location_id !== undefined && names.has(room.location_id)) {
			drawn.set(room.location_id, 'room')
		}
	}
	const seats = deskSeats(
		stageItems('desk', drawing.desks),
		stageItems('group', drawing.desk_groups),
	)
	for (const seat of seats) {
		const id = seat.location_id
		if (id !== undefined && names.has(id) && !drawn.has(id)) {
			drawn.set(id, 'desk')
		}
	}
	for (const [id, kind] of drawn) {
		hits.push(
			hit({
				key: `location:${id}`,
				kind,
				label: names.get(id) ?? '',
				focus: { location: id },
			}),
		)
	}
	for (const employee of occupants?.employees ?? []) {
		// The desk if drawn, else the nearest drawn room around it.
		const at = employee.within.find((id) => drawn.has(id))
		if (at !== undefined) {
			hits.push(
				hit({
					key: `employee:${employee.id}:${employee.location_id}`,
					kind: 'employee',
					label: employee.name,
					detail: employee.location_name,
					focus: { location: at },
				}),
			)
		}
	}
	return hits
}

/** The hits containing every word of `query`, by kind, then name. */
export function matchHits(hits: SearchHit[], query: string): SearchHit[] {
	const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
	if (words.length === 0) {
		return []
	}
	return hits
		.filter((entry: SearchHit) => words.every((word) => entry.terms.includes(word)))
		.sort(
			(a, b) =>
				HIT_KINDS.indexOf(a.kind) - HIT_KINDS.indexOf(b.kind) ||
				a.label.localeCompare(b.label, undefined, { numeric: true }),
		)
}
