/** Numbers the desks of a selection in reading order and links them to desk locations. */
import { batch } from 'solid-js'
import type { FloorplanLinkLocationJson } from '../../api/floorplan_drawings'
import {
	DESK_GROUP_DESKS,
	deskGroupDesk,
	deskOutline,
	type Point,
	polygonCenter,
} from '../drawn_plan_geometry'
import type { PlanData } from './data'
import type { EditDesk, EditDeskGroup } from './model'
import type { PlanDraft } from './state'

export type NumberOrder = 'rows' | 'columns'

export interface Pattern {
	prefix: string
	first: number
	digits: number
	order: NumberOrder
	/** Also numbers desks that already have a location. */
	relink: boolean
}

/** A desk, or one desk (0–2) of a desk group. */
export interface Seat {
	group: boolean
	id: number
	index: number
	at: Point
	location_id: number | undefined
}

export interface NumberedSeat {
	seat: Seat
	name: string
	/** `used`: another desk of the plan has it; `ambiguous`: several desks share the name. */
	status: 'link' | 'create' | 'used' | 'ambiguous'
	location_id?: number
}

/** Desks whose centers lie this close (cm) share a row or column. */
const LINE_TOLERANCE = 60

const seatKey = (seat: Seat): string => `${seat.group}:${seat.id}:${seat.index}`

/** `seats` row by row from the top, or column by column from the left. */
function ordered(seats: Seat[], order: NumberOrder): Seat[] {
	const [across, along] = order === 'rows' ? [1, 0] : [0, 1]
	const lines: Seat[][] = []
	for (const seat of [...seats].sort((a, b) => a.at[across] - b.at[across])) {
		const line = lines.at(-1)
		if (line && seat.at[across] - (line[0] as Seat).at[across] <= LINE_TOLERANCE) {
			line.push(seat)
		} else {
			lines.push([seat])
		}
	}
	return lines.flatMap((line) => line.sort((a, b) => a.at[along] - b.at[along]))
}

export interface Numbering {
	seats: () => Seat[]
	plan: (pattern: Pattern) => NumberedSeat[]
	/** Creates the missing locations and links; `false` when a creation failed. */
	apply: (pattern: Pattern) => Promise<boolean>
}

export function createNumbering(deps: { draft: PlanDraft; data: PlanData }): Numbering {
	const { selection, desks, setDesks, deskGroups, setDeskGroups, checkpoint } = deps.draft
	const { linkLocations, knownLocations, createLocations, parentAt } = deps.data

	const deskSeat = (desk: EditDesk): Seat => ({
		group: false,
		id: desk.id,
		index: 0,
		at: polygonCenter(deskOutline(desk)),
		location_id: desk.location_id,
	})
	const groupSeats = (group: EditDeskGroup): Seat[] =>
		DESK_GROUP_DESKS.map((index: number) => ({
			group: true,
			id: group.id,
			index,
			at: polygonCenter(deskGroupDesk(group, index)),
			location_id: group.location_ids[index] ?? undefined,
		}))

	/** Every desk of the plan. */
	const allSeats = (): Seat[] => [...desks().map(deskSeat), ...deskGroups().flatMap(groupSeats)]

	const seats = (): Seat[] => {
		const picked = new Set(selection().map((item) => `${item.kind === 'deskGroup'}:${item.id}`))
		const kinds = new Set(selection().map((item) => item.kind))
		return allSeats().filter(
			(seat) =>
				kinds.has(seat.group ? 'deskGroup' : 'desk') &&
				picked.has(`${seat.group}:${seat.id}`),
		)
	}

	function plan(pattern: Pattern): NumberedSeat[] {
		const nameOf = (value: number): string =>
			`${pattern.prefix}${String(value).padStart(pattern.digits, '0')}`.trim()
		const own = ordered(seats(), pattern.order)
		const numbered = new Set(
			own.filter((s) => pattern.relink || s.location_id === undefined).map(seatKey),
		)
		const used = new Set(
			allSeats()
				.filter((seat) => !numbered.has(seatKey(seat)))
				.flatMap((seat) => seat.location_id ?? []),
		)
		const candidates = (linkLocations() ?? []).filter((x) => x.type === 'desk')
		const result: NumberedSeat[] = []
		let n = pattern.first
		for (const seat of own) {
			const name = nameOf(n)
			if (!numbered.has(seatKey(seat))) {
				// A desk already carrying its number keeps it taken, so a retry goes on from there.
				if (knownLocations().get(seat.location_id as number) === name) {
					n++
				}
				continue
			}
			n++
			const same = candidates.filter(
				(x: FloorplanLinkLocationJson) =>
					x.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
			)
			const near = same.find((x) => x.parent_id === parentAt(seat.at))
			const match = near ?? (same.length === 1 ? same[0] : undefined)
			result.push(
				match
					? {
							seat,
							name,
							status: used.has(match.id) ? 'used' : 'link',
							location_id: match.id,
						}
					: { seat, name, status: same.length > 0 ? 'ambiguous' : 'create' },
			)
		}
		return result
	}

	/** Links the desks in `links` (by seat) as one undo step, none without a change. */
	function link(links: Map<string, number>): void {
		const taken = new Set(links.values())
		const next = (seat: Seat): number | undefined => {
			const id = links.get(seatKey(seat))
			// A location moved to another desk leaves its old one.
			return (
				id ??
				(seat.location_id !== undefined && taken.has(seat.location_id)
					? undefined
					: seat.location_id)
			)
		}
		if (allSeats().every((seat) => next(seat) === seat.location_id)) {
			return
		}
		checkpoint()
		batch(() => {
			setDesks((all) =>
				all.map((desk) => {
					const id = next(deskSeat(desk))
					if (id === desk.location_id) {
						return desk
					}
					const { location_id: _, ...rest } = desk
					return id === undefined ? rest : { ...rest, location_id: id }
				}),
			)
			setDeskGroups((all) =>
				all.map((group) => {
					const ids = groupSeats(group).map((seat) => next(seat) ?? null)
					return ids.every((id, i) => id === group.location_ids[i])
						? group
						: { ...group, location_ids: ids as EditDeskGroup['location_ids'] }
				}),
			)
		})
	}

	async function apply(pattern: Pattern): Promise<boolean> {
		const rows = plan(pattern)
		const missing = rows.filter((row) => row.status === 'create')
		const created = await createLocations(
			missing.map((row) => ({ name: row.name, at: row.seat.at })),
			'desk',
		)
		const links = new Map<string, number>()
		for (const row of rows) {
			const id = row.status === 'link' ? row.location_id : created[missing.indexOf(row)]
			if (id !== undefined) {
				links.set(seatKey(row.seat), id)
			}
		}
		link(links)
		return created.length === missing.length
	}

	return { seats, plan, apply }
}
