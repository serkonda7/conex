/**
 * Deep links into a floor plan: `/floorplans/5?rack=3` opens plan 5 zoomed
 * to the rack's marker, which is highlighted. `interface` finds an outlet by
 * any of its ports (also within a jack); `location` the rooms and desks
 * linked to the location. Every plan opens in 2D, where it zooms; the plan's
 * search builds the same links.
 */
import type { FloorplanDrawingPlacementJson } from '../api/floorplan_drawings'

export const FLOORPLAN_FOCUS_KEYS = ['rack', 'device', 'interface', 'location'] as const

export type FloorplanFocusKey = (typeof FLOORPLAN_FOCUS_KEYS)[number]

/** What a link focuses on: exactly one of the keys. */
export type FloorplanFocus = { [K in FloorplanFocusKey]: { [P in K]: number } }[FloorplanFocusKey]

/** Link to the floor plan `drawingId`, focused on `focus` when given. */
export function floorplanHref(drawingId: number, focus?: FloorplanFocus): string {
	const entry = focus ? Object.entries(focus)[0] : undefined
	return entry ? `/floorplans/${drawingId}?${entry[0]}=${entry[1]}` : `/floorplans/${drawingId}`
}

/** The focus a plan's query asks for (`get` reads one query parameter); `null` without one. */
export function floorplanFocusFrom(get: (key: string) => string): FloorplanFocus | null {
	for (const key of FLOORPLAN_FOCUS_KEYS) {
		const id = Number(get(key))
		if (Number.isInteger(id) && id > 0) {
			return { [key]: id } as FloorplanFocus
		}
	}
	return null
}

/** True when `placement` is the marker `focus` points at. */
export function placementMatches(
	placement: FloorplanDrawingPlacementJson,
	focus: FloorplanFocus,
): boolean {
	if ('rack' in focus) {
		return placement.rack_id === focus.rack
	}
	if ('device' in focus) {
		return placement.device_id === focus.device
	}
	if ('interface' in focus) {
		return (
			placement.interface_id === focus.interface ||
			placement.port?.ports.some((port: { id: number }) => port.id === focus.interface) ===
				true
		)
	}
	return false
}
