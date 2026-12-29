/** Aligns and distributes the freestanding items of a multi-selection. */
import { DESK_GROUP_DESKS, deskGroupDesk, type Point, samePoint } from '../drawn_plan_geometry'
import { type Box, boxOf } from '../drawn_plan_snap'
import type { ItemOps } from './items'
import {
	type EditDeskGroup,
	type EditPartition,
	type Selected,
	type SelectedKind,
	transformed,
} from './model'
import type { SelectionGeometry } from './selection'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
export type Axis = 'x' | 'y'

/** Walls, openings, rooms and trays stay: moved one by one they would break apart. */
const ALIGNABLE: ReadonlySet<SelectedKind> = new Set([
	'desk',
	'deskGroup',
	'pillar',
	'marker',
	'partition',
	'stair',
])

export interface Arrange {
	/** The outlines of an item as drawn: one per desk of a desk group. */
	outlines: (item: Selected) => Point[][]
	/** What aligns as one: each freestanding item, joined room dividers together. */
	units: () => Selected[][]
	align: (to: AlignTo) => void
	distribute: (axis: Axis) => void
}

export function createArrange(deps: {
	draft: PlanDraft
	snaps: Snapping
	geometry: SelectionGeometry
	itemOps: ItemOps
}): Arrange {
	const { selection, deskGroups, partitions, snapshot, checkpoint } = deps.draft
	const { keepOnSheet } = deps.snaps
	const { selectionOutline } = deps.geometry
	const { setItems } = deps.itemOps

	function outlines(item: Selected): Point[][] {
		if (item.kind === 'deskGroup') {
			// The curved fronts reach beyond the corners.
			const group = deskGroups().find((x: EditDeskGroup) => x.id === item.id)
			return group ? DESK_GROUP_DESKS.map((i: number) => deskGroupDesk(group, i)) : []
		}
		const outline = selectionOutline(item)
		return outline.length > 0 ? [outline] : []
	}

	function units(): Selected[][] {
		const found: Selected[][] = []
		const dividers: { item: Selected; ends: Point[] }[][] = []
		for (const item of selection()) {
			if (!ALIGNABLE.has(item.kind)) {
				continue
			}
			if (item.kind !== 'partition') {
				found.push([item])
				continue
			}
			const run = partitions().find((x: EditPartition) => x.id === item.id)
			if (!run) {
				continue
			}
			const ends = [run.a, run.b]
			const joined = dividers.filter((group) =>
				group.some((other) => other.ends.some((p) => ends.some((q) => samePoint(p, q)))),
			)
			for (const group of joined) {
				dividers.splice(dividers.indexOf(group), 1)
			}
			dividers.push([...joined.flat(), { item, ends }])
		}
		return [...found, ...dividers.map((group) => group.map((entry) => entry.item))]
	}

	const pointsOf = (unit: Selected[]): Point[] => unit.flatMap((item) => outlines(item).flat())

	/** Moves each unit by its delta, kept on the sheet; one undo step, none without a change. */
	function move(moves: { unit: Selected[]; delta: Point }[]): void {
		const kept = moves
			.map(({ unit, delta }) => ({ unit, delta: keepOnSheet(pointsOf(unit), delta) }))
			.filter(({ delta }) => Math.hypot(delta[0], delta[1]) >= 0.01)
		if (kept.length === 0) {
			return
		}
		const before = snapshot()
		let state = before
		/** Ends of the moved dividers, as they were. */
		const ends: { at: Point; delta: Point }[] = []
		for (const { unit, delta } of kept) {
			const shift = (p: Point): Point => [p[0] + delta[0], p[1] + delta[1]]
			for (const item of unit) {
				if (item.kind === 'partition') {
					const run = before.partitions.find((x: EditPartition) => x.id === item.id)
					ends.push(...(run ? [run.a, run.b] : []).map((at) => ({ at, delta })))
				} else {
					state = transformed(state, [item], shift, 0, false)
				}
			}
		}
		// Dividers joined to a moved one follow, matched on where the ends were before.
		const follow = (p: Point): Point => {
			const end = ends.find((entry) => samePoint(entry.at, p))
			return end ? [p[0] + end.delta[0], p[1] + end.delta[1]] : p
		}
		checkpoint()
		setItems({
			...state,
			partitions: before.partitions.map((run: EditPartition) => ({
				...run,
				a: follow(run.a),
				b: follow(run.b),
			})),
		})
	}

	const boxed = (): { unit: Selected[]; box: Box }[] =>
		units().map((unit) => ({ unit, box: boxOf(pointsOf(unit)) }))

	function align(to: AlignTo): void {
		const all = boxed()
		if (all.length < 2) {
			return
		}
		const total = boxOf(all.flatMap(({ unit }) => pointsOf(unit)))
		const delta: Record<AlignTo, (box: Box) => Point> = {
			left: (box: Box) => [total.x0 - box.x0, 0],
			center: (box: Box) => [(total.x0 + total.x1 - box.x0 - box.x1) / 2, 0],
			right: (box: Box) => [total.x1 - box.x1, 0],
			top: (box: Box) => [0, total.y0 - box.y0],
			middle: (box: Box) => [0, (total.y0 + total.y1 - box.y0 - box.y1) / 2],
			bottom: (box: Box) => [0, total.y1 - box.y1],
		}
		move(all.map(({ unit, box }) => ({ unit, delta: delta[to](box) })))
	}

	/** Equal gaps between neighbours; the outermost two stay. */
	function distribute(axis: Axis): void {
		const [lo, hi] = axis === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const)
		const all = boxed().sort((a, b) => a.box[lo] + a.box[hi] - b.box[lo] - b.box[hi])
		const first = all[0]
		const last = all.at(-1)
		if (all.length < 3 || !first || !last) {
			return
		}
		const sizes = all.reduce((sum, { box }) => sum + box[hi] - box[lo], 0)
		const gap = (last.box[hi] - first.box[lo] - sizes) / (all.length - 1)
		let at = first.box[lo]
		move(
			all.map(({ unit, box }) => {
				const by = at - box[lo]
				at += box[hi] - box[lo] + gap
				return { unit, delta: axis === 'x' ? [by, 0] : [0, by] }
			}),
		)
	}

	return { outlines, units, align, distribute }
}
