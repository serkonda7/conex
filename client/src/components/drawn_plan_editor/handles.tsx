import { For, type JSX, Show } from 'solid-js'
import { locale, t, tp } from '../../i18n'
import {
	deskOutline,
	distance,
	type Point,
	polygonCenter,
	stairMetrics,
	stairPath,
	stairSideEdges,
	wallLength,
} from '../drawn_plan_geometry'
import type { Box } from '../drawn_plan_snap'
import { formatLength } from '../drawn_plan_stage'
import type { PlanEditor } from './context'
import {
	angleOf,
	type EditDesk,
	type EditDeskGroup,
	type EditPartition,
	type EditRoom,
	type EditSpanDoor,
	type EditStair,
	type EditTray,
	type EditWall,
	groupFrontCorners,
	midpoint,
	resizeCursor,
	spanEnds,
} from './model'

export function SelectionHandles(own: { editor: PlanEditor }): JSX.Element {
	const {
		selectedWall,
		selectedStair,
		selectedSpanDoor,
		walls,
		selectedPartition,
		selectedTray,
		selectedDesk,
		selectedGroup,
		selectedRoom,
	} = own.editor.draft
	const { toPercent } = own.editor.view
	const { furnitureBox } = own.editor.geometry
	const { removeStairTurn, removeRoomCorner } = own.editor.edits
	const {
		dragEnd,
		dragStairPoint,
		dragStairSide,
		dragSpanEnd,
		dragPartitionEnd,
		dragTrayEnd,
		dragDeskCorner,
		dragGroupCorner,
		dragRoomCorner,
	} = own.editor.drags

	/** Width × depth of the selected desk or desk group, under it and its chairs. */
	function SizeChip(chip: { width: number; depth: number }): JSX.Element {
		return (
			<Show when={furnitureBox()}>
				{(box: () => Box) => (
					<span
						class="drawn-plan-label drawn-plan-label-below"
						style={toPercent([(box().x0 + box().x1) / 2, box().y1])}
					>
						{t('drawnPlan.sizeChip', {
							width: Math.round(chip.width),
							depth: Math.round(chip.depth),
						})}
					</span>
				)}
			</Show>
		)
	}

	/** Style of a corner handle at `at` of a shape around `center`: its cursor points away from the center. */
	function cornerHandle(at: Point, center: Point): JSX.CSSProperties {
		return {
			...toPercent(at),
			cursor: resizeCursor(angleOf([at[0] - center[0], at[1] - center[1]])),
		}
	}

	/** `14 steps · 17.1 / 29 cm`: the steps, and the riser and tread they make. */
	const stairStepsLabel = (stair: EditStair): string => {
		const { riser, tread } = stairMetrics(stair)
		const number = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 })
		return t('drawnPlan.stairStepsLabel', {
			steps: tp('drawnPlan.stairStepCount', stair.steps),
			riser: number.format(riser),
			tread: number.format(tread),
		})
	}

	/** Whether the side `edge` of stairs runs more across than up and down the sheet. */
	const levelSide = ([p, q]: [Point, Point]): boolean =>
		Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1])

	/** The lines of `stair` between its foot, its turns and its head. */
	const stairEdges = (stair: EditStair): { a: Point; b: Point }[] => {
		const path = stairPath(stair)
		return path.slice(1).map((b: Point, i: number) => ({ a: path[i] as Point, b }))
	}

	return (
		<>
			<Show when={selectedWall()}>
				{(wall: () => EditWall) => (
					<>
						<For each={['a', 'b'] as const}>
							{(end: 'a' | 'b') => (
								<div
									class="floorplan-handle floorplan-handle-vertex"
									style={toPercent(wall()[end])}
									title={t('drawnPlan.wallEnd')}
									onPointerDown={(e: PointerEvent) => dragEnd(e, wall(), end)}
								/>
							)}
						</For>
						<span
							class="drawn-plan-label"
							style={toPercent(midpoint(wall().a, wall().b))}
						>
							{formatLength(wallLength(wall()))}
						</span>
					</>
				)}
			</Show>
			<Show when={selectedStair()}>
				{(stair: () => EditStair) => (
					<>
						<For each={stairPath(stair())}>
							{(point: Point, index: () => number) => (
								// Pointer-only handle like the other corner handles; the double click is a shortcut.
								<div
									class="floorplan-handle floorplan-handle-vertex"
									style={toPercent(point)}
									title={t(
										index() === 0
											? 'drawnPlan.stairFoot'
											: index() === stair().turns.length + 1
												? 'drawnPlan.stairHead'
												: 'drawnPlan.stairTurn',
									)}
									onPointerDown={(e: PointerEvent) =>
										dragStairPoint(e, stair(), index())
									}
									onDblClick={() => removeStairTurn(stair(), index())}
								/>
							)}
						</For>
						<For each={['left', 'right'] as const}>
							{(side: 'left' | 'right') => (
								<div
									class="floorplan-handle floorplan-handle-side"
									classList={{
										// The width changes across the side: up and down along a level side.
										'floorplan-handle-side-level': levelSide(
											stairSideEdges(stair())[side],
										),
									}}
									style={toPercent(midpoint(...stairSideEdges(stair())[side]))}
									title={t('drawnPlan.stairSide')}
									onPointerDown={(e: PointerEvent) =>
										dragStairSide(e, stair(), side)
									}
								/>
							)}
						</For>
						<span
							class="drawn-plan-label drawn-plan-label-steps"
							classList={{
								'drawn-plan-label-warning': !stairMetrics(stair()).comfortable,
							}}
							style={toPercent(stair().b)}
							title={t('drawnPlan.stairStepsHint')}
						>
							{stairStepsLabel(stair())}
						</span>
						<For each={stairEdges(stair())}>
							{(edge: { a: Point; b: Point }) => (
								<span
									class="drawn-plan-label"
									style={toPercent(midpoint(edge.a, edge.b))}
								>
									{formatLength(distance(edge.a, edge.b))}
								</span>
							)}
						</For>
					</>
				)}
			</Show>
			<Show when={selectedSpanDoor()}>
				{(door: () => EditSpanDoor) => (
					<Show when={spanEnds(walls(), door())}>
						{(ends: () => [Point, Point]) => (
							<>
								<For each={['a', 'b'] as const}>
									{(end: 'a' | 'b') => (
										<div
											class="floorplan-handle floorplan-handle-vertex"
											style={toPercent(ends()[end === 'a' ? 0 : 1])}
											title={t('drawnPlan.spanDoorEnd')}
											onPointerDown={(e: PointerEvent) =>
												dragSpanEnd(e, door(), end)
											}
										/>
									)}
								</For>
								<span
									class="drawn-plan-label"
									style={toPercent(midpoint(...ends()))}
								>
									{formatLength(distance(...ends()))}
								</span>
							</>
						)}
					</Show>
				)}
			</Show>
			<Show when={selectedPartition()}>
				{(partition: () => EditPartition) => (
					<>
						<For each={['a', 'b'] as const}>
							{(end: 'a' | 'b') => (
								<div
									class="floorplan-handle floorplan-handle-vertex"
									style={toPercent(partition()[end])}
									title={t('drawnPlan.partitionEnd')}
									onPointerDown={(e: PointerEvent) =>
										dragPartitionEnd(e, partition(), end)
									}
								/>
							)}
						</For>
						<span
							class="drawn-plan-label"
							style={toPercent(midpoint(partition().a, partition().b))}
						>
							{formatLength(distance(partition().a, partition().b))}
						</span>
					</>
				)}
			</Show>
			<Show when={selectedTray()}>
				{(tray: () => EditTray) => (
					<>
						<For each={['a', 'b'] as const}>
							{(end: 'a' | 'b') => (
								<div
									class="floorplan-handle floorplan-handle-vertex"
									style={toPercent(tray()[end])}
									title={t('drawnPlan.trayEnd')}
									onPointerDown={(e: PointerEvent) => dragTrayEnd(e, tray(), end)}
								/>
							)}
						</For>
						<span
							class="drawn-plan-label"
							style={toPercent(midpoint(tray().a, tray().b))}
						>
							{formatLength(distance(tray().a, tray().b))}
						</span>
					</>
				)}
			</Show>
			<Show when={selectedDesk()}>
				{(desk: () => EditDesk) => {
					const outline = (): Point[] => deskOutline(desk())
					return (
						<>
							<For each={[0, 1, 2, 3]}>
								{(index: number) => (
									<div
										class="floorplan-handle"
										style={cornerHandle(
											outline()[index] as Point,
											polygonCenter(outline()),
										)}
										title={t('drawnPlan.dragToResize')}
										onPointerDown={(e: PointerEvent) =>
											dragDeskCorner(e, desk(), index)
										}
									/>
								)}
							</For>
							<SizeChip width={distance(desk().a, desk().b)} depth={desk().depth} />
						</>
					)
				}}
			</Show>
			<Show when={selectedGroup()}>
				{(group: () => EditDeskGroup) => (
					<>
						<For each={[0, 1, 2, 3, 4, 5]}>
							{(corner: number) => (
								<div
									class="floorplan-handle"
									style={cornerHandle(
										groupFrontCorners(group())[corner] as Point,
										group().center,
									)}
									title={t('drawnPlan.groupSize')}
									onPointerDown={(e: PointerEvent) =>
										dragGroupCorner(e, group(), corner)
									}
								/>
							)}
						</For>
						<SizeChip width={group().arm} depth={group().depth} />
					</>
				)}
			</Show>
			<Show when={selectedRoom()}>
				{(room: () => EditRoom) => (
					<For each={room().points}>
						{(point: Point, index: () => number) => (
							// Pointer-only handle like the other corner handles; the double click is a shortcut, Delete removes the room.
							<div
								class="floorplan-handle floorplan-handle-vertex"
								style={toPercent(point)}
								title={t('drawnPlan.roomCorner')}
								onPointerDown={(e: PointerEvent) =>
									dragRoomCorner(e, room(), index())
								}
								onDblClick={() => removeRoomCorner(room(), index())}
							/>
						)}
					</For>
				)}
			</Show>
		</>
	)
}
