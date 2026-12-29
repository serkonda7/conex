import {
	MAX_DRAWING_CM,
	MAX_DRAWING_HEIGHT,
	MAX_OPENING_WIDTH,
	MAX_PARTITION_THICKNESS,
	MAX_STAIR_STEPS,
	MAX_STAIR_WIDTH,
	MAX_TRAY_WIDTH,
	MAX_WALL_THICKNESS,
	MIN_OPENING_HEIGHT,
	MIN_OPENING_WIDTH,
	MIN_PARTITION_HEIGHT,
	MIN_PARTITION_THICKNESS,
	MIN_STAIR_RISE,
	MIN_STAIR_STEPS,
	MIN_STAIR_WIDTH,
	MIN_TRAY_WIDTH,
	MIN_WALL_HEIGHT,
	MIN_WALL_THICKNESS,
	type OpeningKind,
} from 'shared/src/schemas'
import { For, Index, type JSX, Match, Show, Switch } from 'solid-js'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import { t } from '../../i18n'
import {
	deskGroupDesk,
	deskOutline,
	distance,
	flightLengths,
	polygonCenter,
	reversedStair,
	stairWithWidth,
	wallLength,
} from '../drawn_plan_geometry'
import { OPENING_UI } from './catalog'
import type { PlanData } from './data'
import type { PlanEdits } from './edits'
import {
	DeskEmployees,
	GroupFrontField,
	isDeskLocation,
	LocationField,
	NumberField,
	PillarFields,
	RoomLocationField,
} from './fields'
import {
	type EditDesk,
	type EditDeskGroup,
	type EditOpening,
	type EditPartition,
	type EditPillar,
	type EditRoom,
	type EditSpanDoor,
	type EditStair,
	type EditTray,
	type EditWall,
	isOpeningKind,
	MIN_WALL,
	movedRunEnds,
	type NewDeskGroup,
	type NewPillar,
	runEndsAt,
	switchedHeights,
} from './model'
import type { SelectionGeometry } from './selection'
import type { PlanDraft } from './state'

export interface PlanInspector {
	inspector: () => JSX.Element
}

export function createInspector(deps: {
	draft: PlanDraft
	data: PlanData
	geometry: SelectionGeometry
	edits: PlanEdits
}): PlanInspector {
	const {
		selectedWall,
		checkpoint,
		selectedOpening,
		walls,
		selectedSpanDoor,
		selectedPillar,
		selectedPartition,
		setPartitions,
		selectedStair,
		selectedTray,
		setTrays,
		selectedDesk,
		selectedGroup,
		pickedDesk,
		deskGroups,
		setGroupDeskPick,
		selectedRoom,
		rooms,
		selectedMarker,
	} = deps.draft
	const { linkLocations, knownLocations, addLinkLocation } = deps.data
	const { hingeLabel } = deps.geometry
	const {
		setWallLength,
		patchWall,
		patchOpening,
		clampOffset,
		flipHinge,
		patchSpanDoor,
		flipSlide,
		reshapePillar,
		patchPillar,
		lengthened,
		patchPartition,
		setStairLength,
		setFlightLengths,
		stairOnSheet,
		reshapeStair,
		patchStair,
		patchTray,
		patchDesk,
		resizeDeskGroup,
		linkGroupDesk,
		patchRoom,
		patchPlacement,
	} = deps.edits

	/** Fields of the selected item, in the selection card. */
	function inspector(): JSX.Element {
		return (
			// The pickers read the selection itself: an open one still reads its props
			// when a press on another item has already ended its `Match`.
			<Switch>
				<Match when={selectedWall()}>
					{(wall: () => EditWall) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={wallLength(wall())}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => setWallLength(wall(), value)}
							/>
							<NumberField
								label={t('drawnPlan.thickness')}
								step={0.5}
								value={wall().thickness}
								min={MIN_WALL_THICKNESS}
								max={MAX_WALL_THICKNESS}
								on_commit={(value: number) => {
									checkpoint()
									patchWall(wall().id, { thickness: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={wall().height}
								min={MIN_WALL_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchWall(wall().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedOpening()}>
					{(opening: () => EditOpening) => (
						<div class="floorplan-inspector">
							<label>
								<span>{t('common.type')}</span>
								<select
									value={opening().kind}
									onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
										const kind = e.currentTarget.value
										if (isOpeningKind(kind)) {
											checkpoint()
											patchOpening(opening().id, {
												kind,
												...switchedHeights(opening(), kind),
											})
										}
									}}
								>
									<For each={['door', 'sliding_door', 'window'] as const}>
										{(kind: OpeningKind) => (
											<option value={kind}>{t(OPENING_UI[kind].name)}</option>
										)}
									</For>
								</select>
							</label>
							<NumberField
								label={t('drawnPlan.width')}
								value={opening().width}
								step={0.5}
								min={MIN_OPENING_WIDTH}
								max={MAX_OPENING_WIDTH}
								on_commit={(value: number) => {
									const wall = walls().find(
										(w: EditWall) => w.id === opening().wall_id,
									)
									const width = wall ? Math.min(value, wallLength(wall)) : value
									checkpoint()
									patchOpening(opening().id, {
										width,
										offset: wall
											? clampOffset(wall, width, opening().offset)
											: opening().offset,
									})
								}}
							/>
							<Show when={opening().kind === 'window'}>
								<NumberField
									label={t('drawnPlan.sill')}
									value={opening().sill}
									min={0}
									max={MAX_DRAWING_HEIGHT}
									on_commit={(value: number) => {
										checkpoint()
										patchOpening(opening().id, { sill: value })
									}}
								/>
							</Show>
							<NumberField
								label={t('drawnPlan.height')}
								value={opening().height}
								min={MIN_OPENING_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchOpening(opening().id, { height: value })
								}}
							/>
							<Show when={opening().kind !== 'window'}>
								<button type="button" onClick={() => flipHinge(opening())}>
									{hingeLabel(opening())}
								</button>
								<button
									type="button"
									onClick={() => {
										checkpoint()
										patchOpening(opening().id, {
											side: opening().side === 'left' ? 'right' : 'left',
										})
									}}
								>
									{t(
										opening().kind === 'sliding_door'
											? 'drawnPlan.flipSlideSide'
											: 'drawnPlan.flipSwing',
									)}
								</button>
							</Show>
						</div>
					)}
				</Match>
				<Match when={selectedSpanDoor()}>
					{(door: () => EditSpanDoor) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.height')}
								value={door().height}
								min={MIN_OPENING_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchSpanDoor(door().id, { height: value })
								}}
							/>
							<button type="button" onClick={() => flipSlide(door())}>
								{t('drawnPlan.flipSlide')}
							</button>
							<button
								type="button"
								onClick={() => {
									checkpoint()
									patchSpanDoor(door().id, {
										side: door().side === 'left' ? 'right' : 'left',
									})
								}}
							>
								{t('drawnPlan.flipSlideSide')}
							</button>
						</div>
					)}
				</Match>
				<Match when={selectedPillar()}>
					{(pillar: () => EditPillar) => (
						<div class="floorplan-inspector">
							<PillarFields
								pillar={pillar()}
								on_commit={(patch: Partial<NewPillar>) =>
									reshapePillar(pillar(), patch)
								}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={pillar().height}
								min={MIN_WALL_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPillar(pillar().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedPartition()}>
					{(partition: () => EditPartition) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={distance(partition().a, partition().b)}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => {
									const to = lengthened(partition().a, partition().b, value)
									checkpoint()
									setPartitions((all: EditPartition[]) =>
										movedRunEnds(all, runEndsAt(all, partition().b), to),
									)
								}}
							/>
							<NumberField
								label={t('drawnPlan.thickness')}
								step={0.5}
								value={partition().thickness}
								min={MIN_PARTITION_THICKNESS}
								max={MAX_PARTITION_THICKNESS}
								on_commit={(value: number) => {
									checkpoint()
									patchPartition(partition().id, { thickness: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.height')}
								value={partition().height}
								min={MIN_PARTITION_HEIGHT}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPartition(partition().id, { height: value })
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedStair()}>
					{(stair: () => EditStair) => (
						<div class="floorplan-inspector">
							<Switch>
								<Match when={stair().turns.length === 0}>
									<NumberField
										label={t('drawnPlan.length')}
										value={distance(stair().a, stair().b)}
										min={MIN_WALL}
										max={MAX_DRAWING_CM}
										on_commit={(value: number) =>
											setStairLength(stair(), value)
										}
									/>
								</Match>
								<Match when={true}>
									<Index each={flightLengths(stair())}>
										{(length: () => number, index: number) => (
											<NumberField
												label={t('drawnPlan.stairFlight', {
													number: index + 1,
												})}
												value={length()}
												min={MIN_WALL}
												max={MAX_DRAWING_CM}
												on_commit={(value: number) =>
													setFlightLengths(stair(), [index], value)
												}
											/>
										)}
									</Index>
								</Match>
							</Switch>
							<NumberField
								label={t('drawnPlan.width')}
								value={stair().width}
								min={MIN_STAIR_WIDTH}
								max={MAX_STAIR_WIDTH}
								on_commit={(value: number) => {
									const shape = stairWithWidth(stair(), value)
									if (stairOnSheet(shape)) {
										checkpoint()
										reshapeStair(stair().id, shape)
									}
								}}
							/>
							<NumberField
								label={t('drawnPlan.steps')}
								value={stair().steps}
								min={MIN_STAIR_STEPS}
								max={MAX_STAIR_STEPS}
								on_commit={(value: number) => {
									checkpoint()
									patchStair(stair().id, { steps: Math.round(value) })
								}}
							/>
							<NumberField
								label={t('drawnPlan.stairRise')}
								value={stair().rise}
								min={MIN_STAIR_RISE}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchStair(stair().id, { rise: value })
								}}
							/>
							<button
								type="button"
								onClick={() => {
									checkpoint()
									patchStair(stair().id, reversedStair(stair()))
								}}
							>
								{t('drawnPlan.flipStairs')}
							</button>
						</div>
					)}
				</Match>
				<Match when={selectedTray()}>
					{(tray: () => EditTray) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.length')}
								value={distance(tray().a, tray().b)}
								min={MIN_WALL}
								max={MAX_DRAWING_CM}
								on_commit={(value: number) => {
									const to = lengthened(tray().a, tray().b, value)
									checkpoint()
									setTrays((all: EditTray[]) =>
										movedRunEnds(all, runEndsAt(all, tray().b), to),
									)
								}}
							/>
							<NumberField
								label={t('drawnPlan.width')}
								value={tray().width}
								min={MIN_TRAY_WIDTH}
								max={MAX_TRAY_WIDTH}
								on_commit={(value: number) => {
									checkpoint()
									patchTray(tray().id, { width: value })
								}}
							/>
							<NumberField
								label={t('drawnPlan.mountingHeight')}
								value={tray().elevation}
								min={0}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchTray(tray().id, { elevation: value })
								}}
							/>
							<LocationField
								value={selectedTray()?.location_id}
								locations={linkLocations() ?? []}
								known={knownLocations()}
								on_commit={(location_id: number | undefined) => {
									checkpoint()
									patchTray(tray().id, { location_id })
								}}
								add_label={t('drawnPlan.createLocation')}
								on_add={(name: string) => {
									const id = tray().id
									void addLinkLocation(name, 'other', null, (location_id) => {
										checkpoint()
										patchTray(id, { location_id })
									})
								}}
							/>
						</div>
					)}
				</Match>
				<Match when={selectedDesk()}>
					{(desk: () => EditDesk) => (
						<div class="floorplan-inspector">
							<LocationField
								value={selectedDesk()?.location_id}
								locations={linkLocations() ?? []}
								known={knownLocations()}
								keep={isDeskLocation}
								on_commit={(location_id: number | undefined) => {
									checkpoint()
									patchDesk(desk().id, { location_id })
								}}
								add_label={t('drawnPlan.createDesk')}
								on_add={(name: string) => {
									const id = desk().id
									void addLinkLocation(
										name,
										'desk',
										polygonCenter(deskOutline(desk())),
										(location_id) => {
											checkpoint()
											patchDesk(id, { location_id })
										},
									)
								}}
							/>
							<DeskEmployees location={selectedDesk()?.location_id} />
						</div>
					)}
				</Match>
				<Match when={selectedGroup()}>
					{(group: () => EditDeskGroup) => (
						<Show
							when={pickedDesk()}
							keyed
							fallback={
								<div class="floorplan-inspector">
									<GroupFrontField
										group={group()}
										on_commit={(patch: Partial<NewDeskGroup>) =>
											resizeDeskGroup(group(), patch)
										}
									/>
									<p class="field-hint floorplan-inspector-field">
										{t('drawnPlan.groupDeskHint')}
									</p>
								</div>
							}
						>
							{({ index }: { index: number }) => (
								<div class="floorplan-inspector">
									<LocationField
										label={t('drawnPlan.deskNumber', { number: index + 1 })}
										value={selectedGroup()?.location_ids[index] ?? undefined}
										locations={linkLocations() ?? []}
										known={knownLocations()}
										keep={isDeskLocation}
										on_commit={(id: number | undefined) =>
											linkGroupDesk(group(), index, id)
										}
										add_label={t('drawnPlan.createDesk')}
										on_add={(name: string) => {
											const id = group().id
											void addLinkLocation(
												name,
												'desk',
												polygonCenter(deskGroupDesk(group(), index)),
												(location_id) => {
													const current = deskGroups().find(
														(other: EditDeskGroup) => other.id === id,
													)
													if (current) {
														linkGroupDesk(current, index, location_id)
													}
												},
											)
										}}
									/>
									<DeskEmployees
										location={selectedGroup()?.location_ids[index] ?? undefined}
									/>
									<button type="button" onClick={() => setGroupDeskPick(null)}>
										{t('drawnPlan.wholeGroup')}
									</button>
								</div>
							)}
						</Show>
					)}
				</Match>
				<Match when={selectedRoom()}>
					{(room: () => EditRoom) => (
						<div class="floorplan-inspector">
							{/* Keyed: switching rooms remounts the field, so it takes focus again. */}
							<Show when={selectedRoom()?.id} keyed>
								<RoomLocationField
									value={selectedRoom()?.location_id}
									locations={linkLocations() ?? []}
									known={knownLocations()}
									taken={
										new Set(
											rooms().flatMap((other: EditRoom) =>
												other.id === selectedRoom()?.id
													? []
													: (other.location_id ?? []),
											),
										)
									}
									on_commit={(location_id: number | undefined) => {
										checkpoint()
										patchRoom(room().id, { location_id })
									}}
									on_add={(name: string) => {
										const id = room().id
										void addLinkLocation(name, 'room', null, (location_id) => {
											checkpoint()
											patchRoom(id, { location_id })
										})
									}}
								/>
							</Show>
						</div>
					)}
				</Match>
				<Match when={selectedMarker()}>
					{(marker: () => FloorplanDrawingPlacementJson) => (
						<div class="floorplan-inspector">
							<NumberField
								label={t('drawnPlan.mountingHeight')}
								value={marker().elevation}
								min={0}
								max={MAX_DRAWING_HEIGHT}
								on_commit={(value: number) => {
									checkpoint()
									patchPlacement(marker().id, { elevation: value })
								}}
							/>
						</div>
					)}
				</Match>
			</Switch>
		)
	}

	return { inspector }
}
