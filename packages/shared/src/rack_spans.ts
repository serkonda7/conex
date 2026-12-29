import type { ElevationResponse } from './schemas'
import { shelfBlockedRange } from './shelves'

/**
 * U-span math shared by the server's mount guards and the client's free-U
 * search. U positions are bottom-U, 1-based: a span occupies
 * `position_u..position_u+height_u-1`.
 */

export interface RackSpan {
	position_u: number
	height_u: number
	/** Rack face of the mount; `null`/absent = no face (spans both). */
	face?: 'front' | 'rear' | null
	is_full_depth?: boolean
}

/**
 * True when two spans cannot both be mounted: their U ranges overlap and
 * they share a face, or either one is full depth.
 */
export function spansConflict(a: RackSpan, b: RackSpan): boolean {
	const overlap =
		a.position_u <= b.position_u + b.height_u - 1 &&
		b.position_u <= a.position_u + a.height_u - 1
	if (!overlap) {
		return false
	}
	const sameFace = !a.face || !b.face || a.face === b.face
	return sameFace || a.is_full_depth === true || b.is_full_depth === true
}

/**
 * Where two mounted devices of one rack end up when they trade places, in
 * argument order. Each takes the other's face; the upper one drops to the
 * lower one's bottom U and the lower one's top meets the upper one's old top.
 * With equal bottom U, `a` counts as the lower one. No bounds or overlap
 * checks.
 */
export function swapTargets<S extends RackSpan>(a: S, b: S): [S, S] {
	const aIsLower = a.position_u <= b.position_u
	const [lower, upper] = aIsLower ? [a, b] : [b, a]
	const raised = {
		...lower,
		position_u: upper.position_u + upper.height_u - lower.height_u,
		face: upper.face,
	}
	const dropped = { ...upper, position_u: lower.position_u, face: lower.face }
	return aIsLower ? [raised, dropped] : [dropped, raised]
}

/** Every U-consuming span of an elevation: mounted devices and shelf blockers. */
export function elevationSpans(elevation: ElevationResponse): RackSpan[] {
	const devices = new Map<number, RackSpan>()
	const shelves = new Map<number, RackSpan>()
	for (const unit of elevation.units) {
		for (const device of unit.devices ?? (unit.device ? [unit.device] : [])) {
			devices.set(device.id, {
				position_u: device.position_u,
				height_u: device.u_height,
				face: device.face,
				is_full_depth: device.is_full_depth,
			})
		}
		for (const shelf of unit.shelves ?? (unit.shelf ? [unit.shelf] : [])) {
			const blocked = shelfBlockedRange(shelf)
			if (blocked) {
				shelves.set(shelf.id, {
					...blocked,
					face: shelf.face,
					is_full_depth: shelf.is_full_depth,
				})
			}
		}
	}
	return [...devices.values(), ...shelves.values()]
}

/**
 * Bottom-U of the nearest free position for another `placed`-sized device
 * next to `placed`: above it for `up`, below it for `down`. Null when the
 * rack has no room in that direction.
 */
export function nextFreePosition(
	placed: RackSpan,
	spans: RackSpan[],
	rackHeight: number,
	direction: 'up' | 'down',
): number | null {
	const fits = (position_u: number): boolean => {
		const candidate = { ...placed, position_u }
		return spans.every((span) => !spansConflict(candidate, span))
	}
	if (direction === 'up') {
		for (
			let u = placed.position_u + placed.height_u;
			u + placed.height_u - 1 <= rackHeight;
			u++
		) {
			if (fits(u)) {
				return u
			}
		}
		return null
	}
	for (let u = placed.position_u - placed.height_u; u >= 1; u--) {
		if (fits(u)) {
			return u
		}
	}
	return null
}
