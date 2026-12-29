/** Repeats freestanding items as a row or grid. */
import { MAX_DRAWING_ITEMS } from 'shared/src/schemas'
import { batch } from 'solid-js'
import { direction, movedStair, type Point } from '../drawn_plan_geometry'
import type { Arrange } from './arrange'
import type {
	EditDesk,
	EditDeskGroup,
	EditPartition,
	EditPillar,
	EditStair,
	Selected,
	SelectedKind,
} from './model'
import type { PlanDraft } from './state'

export interface Grid {
	columns: number
	rows: number
	/** Gaps between neighbours, cm. */
	gapX: number
	gapY: number
	left: boolean
	up: boolean
}

/** Copies carry no location link; markers stand for one object each. */
const REPEATABLE: ReadonlySet<SelectedKind> = new Set([
	'desk',
	'deskGroup',
	'pillar',
	'partition',
	'stair',
])

export interface RepeatPlan {
	/** Where each copy goes, from the originals. */
	offsets: Point[]
	/** Outlines of every copy, for the preview. */
	outlines: Point[][]
	problem: 'sheet' | 'count' | null
}

export interface Repeat {
	items: () => Selected[]
	plan: (grid: Grid) => RepeatPlan
	apply: (grid: Grid) => void
}

export function createRepeat(deps: { draft: PlanDraft; arrange: Arrange }): Repeat {
	const {
		selection,
		setSelection,
		sheet,
		desks,
		setDesks,
		deskGroups,
		setDeskGroups,
		pillars,
		setPillars,
		partitions,
		setPartitions,
		stairs,
		setStairs,
		checkpoint,
		freshId,
	} = deps.draft
	const { outlines } = deps.arrange

	const items = (): Selected[] => selection().filter((item) => REPEATABLE.has(item.kind))

	/**
	 * Direction of the columns: a single desk, desk group or pillar turns the
	 * grid with it, by up to 45° so columns still run sideways.
	 */
	function columnsAlong(): Point {
		const [only, ...more] = items()
		let degrees = 0
		if (only && more.length === 0) {
			if (only.kind === 'desk') {
				const desk = desks().find((x: EditDesk) => x.id === only.id)
				const u = desk ? direction(desk.a, desk.b) : [1, 0]
				degrees = (Math.atan2(u[1] as number, u[0] as number) * 180) / Math.PI
			} else if (only.kind === 'deskGroup') {
				degrees = deskGroups().find((x: EditDeskGroup) => x.id === only.id)?.rotation ?? 0
			} else if (only.kind === 'pillar') {
				degrees = pillars().find((x: EditPillar) => x.id === only.id)?.rotation ?? 0
			}
		}
		const turn = ((((degrees % 90) + 135) % 90) - 45) * (Math.PI / 180)
		return [Math.cos(turn), Math.sin(turn)]
	}

	/** Whether `copies` more of each selected item stay within a plan's limits. */
	function withinLimits(copies: number): boolean {
		const lists: [SelectedKind, number, number][] = [
			['desk', desks().length, MAX_DRAWING_ITEMS.desks],
			['deskGroup', deskGroups().length, MAX_DRAWING_ITEMS.desk_groups],
			['pillar', pillars().length, MAX_DRAWING_ITEMS.pillars],
			['partition', partitions().length, MAX_DRAWING_ITEMS.partitions],
			['stair', stairs().length, MAX_DRAWING_ITEMS.stairs],
		]
		return lists.every(([kind, count, max]) => {
			const picked = items().filter((item) => item.kind === kind).length
			return picked === 0 || count + picked * copies <= max
		})
	}

	function plan(grid: Grid): RepeatPlan {
		const shapes = items().flatMap(outlines)
		if (shapes.length === 0) {
			return { offsets: [], outlines: [], problem: null }
		}
		if (!withinLimits(grid.columns * grid.rows - 1)) {
			return { offsets: [], outlines: [], problem: 'count' }
		}
		const u = columnsAlong()
		const v: Point = [-u[1], u[0]]
		const extent = (axis: Point): number => {
			const at = shapes.flat().map((p) => p[0] * axis[0] + p[1] * axis[1])
			return Math.max(...at) - Math.min(...at)
		}
		const stepX = (extent(u) + grid.gapX) * (grid.left ? -1 : 1)
		const stepY = (extent(v) + grid.gapY) * (grid.up ? -1 : 1)
		const offsets: Point[] = []
		for (let row = 0; row < grid.rows; row++) {
			for (let column = 0; column < grid.columns; column++) {
				if (row > 0 || column > 0) {
					offsets.push([
						u[0] * stepX * column + v[0] * stepY * row,
						u[1] * stepX * column + v[1] * stepY * row,
					])
				}
			}
		}
		const moved = offsets.flatMap(([dx, dy]) =>
			shapes.map((shape) => shape.map(([x, y]): Point => [x + dx, y + dy])),
		)
		const { width, height } = sheet()
		const onSheet = moved.every((shape) =>
			shape.every(
				([x, y]) => x >= -0.01 && y >= -0.01 && x <= width + 0.01 && y <= height + 0.01,
			),
		)
		return { offsets, outlines: moved, problem: onSheet ? null : 'sheet' }
	}

	/** Adds the copies as one undo step and selects them. */
	function apply(grid: Grid): void {
		const { offsets, problem } = plan(grid)
		if (problem || offsets.length === 0) {
			return
		}
		const sources = items()
		const copies: Selected[] = []
		const copied = <T extends { id: number }>(
			all: T[],
			kind: SelectedKind,
			make: (source: T, shift: (p: Point) => Point) => T,
		): T[] => {
			const ids = new Set(sources.filter((x) => x.kind === kind).map((x) => x.id))
			const picked = all.filter((x) => ids.has(x.id))
			return offsets.flatMap(([dx, dy]) =>
				picked.map((source) => {
					const id = freshId()
					copies.push({ kind, id })
					return { ...make(source, (p) => [p[0] + dx, p[1] + dy]), id }
				}),
			)
		}
		const newDesks = copied(desks(), 'desk', ({ location_id: _, ...desk }: EditDesk, f) => ({
			...desk,
			a: f(desk.a),
			b: f(desk.b),
		}))
		const newGroups = copied(deskGroups(), 'deskGroup', (group: EditDeskGroup, f) => ({
			...group,
			center: f(group.center),
			location_ids: [null, null, null] as EditDeskGroup['location_ids'],
		}))
		const newPillars = copied(pillars(), 'pillar', (pillar: EditPillar, f) => ({
			...pillar,
			center: f(pillar.center),
		}))
		const newPartitions = copied(partitions(), 'partition', (run: EditPartition, f) => ({
			...run,
			a: f(run.a),
			b: f(run.b),
		}))
		const newStairs = copied(stairs(), 'stair', (stair: EditStair, f) => movedStair(stair, f))
		checkpoint()
		batch(() => {
			setDesks((all) => [...all, ...newDesks])
			setDeskGroups((all) => [...all, ...newGroups])
			setPillars((all) => [...all, ...newPillars])
			setPartitions((all) => [...all, ...newPartitions])
			setStairs((all) => [...all, ...newStairs])
			setSelection(copies)
		})
	}

	return { items, plan, apply }
}
