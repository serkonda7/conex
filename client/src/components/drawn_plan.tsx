/**
 * Floor plan of a site or location, the body of
 * `/floorplans/:id`: the sheet with its walls, doors, windows, pillars,
 * room dividers, stairs, cable trays, desks, desk groups and rooms over the optional reference
 * image, and the rack, device and outlet markers. Rooms and desks linked to
 * a location carry a label. A click on a marker or label opens its popover
 * (`floorplan_details`; an outlet's traces and connects its ports), a
 * modified click its page. Every plan opens in 2D; a 3D view of the open
 * plan is one toggle away (three.js loads on first use). In 2D, another floor
 * of the building may show beneath the drawing (`drawn_plan_stack`). Edit
 * swaps the view for the editor on the same zoom, always in 2D. A deep link
 * (`floorplan_link`) and a search hit (`drawn_plan_search`) zoom the 2D view
 * to their marker or the rooms and desks of their location and highlight them.
 */
import { IconInfoCircle, IconKeyboard, IconPencil } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	type JSX,
	lazy,
	onCleanup,
	onMount,
	Show,
	Suspense,
	untrack,
} from 'solid-js'
import {
	delete_drawing,
	type FloorplanDrawingJson,
	type FloorplanDrawingPlacementJson,
	type FloorplanRoom,
} from '../api/floorplan_drawings'
import { t } from '../i18n'
import { removeDraft } from '../lib/floorplan_draft'
import { type FloorplanFocus, floorplanFocusFrom, placementMatches } from '../lib/floorplan_link'
import { forgetDeleted, queryParam } from '../lib/router'
import { can } from '../lib/session'
import { useDetailDelete } from './detail_page'
import type { Open3dPopover } from './drawn_plan_3d'
import { type Point, polygonCenter } from './drawn_plan_geometry'
import { MovePlanDialog, movePlanAction } from './drawn_plan_move'
import {
	FloorsPanel,
	type LayerCounts,
	layerVisible,
	showLayer,
	ViewPanel,
} from './drawn_plan_panels'
import { PlanSearch } from './drawn_plan_search'
import {
	PLAN_SHORTCUTS,
	ShortcutsDialog,
	VIEW_3D_SHORTCUTS,
	WALK_SHORTCUTS,
} from './drawn_plan_shortcuts'
import { createFloorStack, type FloorStack, UnderlayLayer } from './drawn_plan_stack'
import {
	DeskGroupLayer,
	DeskLayer,
	type DeskSeat,
	DrawnPlanStage,
	deskSeats,
	drawingSpanDoors,
	drawingWalls,
	locationNames,
	PartitionLayer,
	PillarLayer,
	percentOf,
	RoomLayer,
	referenceOpacity,
	referenceVisible,
	SpanDoorLayer,
	StairLayer,
	stageItems,
	TrayLayer,
	WallLayer,
} from './drawn_plan_stage'
import { InlineError, Loading } from './feedback'
import {
	isPlainClick,
	labelTarget,
	PlanPopover,
	type PlanTarget,
	placementTarget,
} from './floorplan_details'
import { IconLabel } from './icon_label'
import { RowMenu, useRowMenu } from './list_page'
import { MoreActionsButton } from './more_actions_button'
import { PlanFullscreenTitle } from './plan_fullscreen'
import { MarkerGlyph, MarkerName, markerClasses, markerHref, markerTitle } from './plan_markers'
import { createStageZoom, type StageZoom, typingIn } from './zoom_viewport'

/** The 3D view, in its own chunk with three.js. */
const DrawnPlan3D = lazy(() => import('./drawn_plan_3d'))

/** The editor, in its own chunk: viewing a plan does not load it. */
const DrawnPlanEditor = lazy(() =>
	import('./drawn_plan_editor').then((m) => ({ default: m.DrawnPlanEditor })),
)

/** The open popover of the 2D stage: its item, at a sheet point. */
interface OpenPopover {
	target: PlanTarget
	at: Point
	trigger: HTMLElement
}

/** A room's or desk's label: on the stage at `at`, linking to its location when visible. */
export interface PlanLabel {
	key: string
	at: Point
	/** Height above the floor in 3D, cm: a desk's top, a room's floor. */
	height: number
	text: string
	location_id: number | null
	kind: 'room' | 'desk'
}

/**
 * Labels of the linked rooms and desks, also those of desk groups (the
 * location's name). `names` holds the locations the requester may see; a link
 * to another stays unlabelled.
 */
export function planLabels(
	rooms: { key: string; room: FloorplanRoom }[],
	desks: DeskSeat[],
	names: Map<number, string>,
): PlanLabel[] {
	const name = (id: number | undefined): string | undefined =>
		id === undefined ? undefined : names.get(id)
	return [
		...rooms.flatMap(({ key, room }) => {
			const text = name(room.location_id)
			return text
				? [
						{
							key,
							at: polygonCenter(room.points),
							height: 0,
							text,
							location_id:
								name(room.location_id) === undefined
									? null
									: (room.location_id ?? null),
							kind: 'room' as const,
						},
					]
				: []
		}),
		...desks.flatMap((seat: DeskSeat) => {
			const text = name(seat.location_id)
			return text
				? [
						{
							key: seat.key,
							at: seat.at,
							height: seat.height,
							text,
							location_id: seat.location_id ?? null,
							kind: 'desk' as const,
						},
					]
				: []
		}),
	]
}

/** Margin around the focused points, as a share of the sheet: one marker zooms to about 3x. */
const FOCUS_MARGIN = 0.1

/**
 * The plan as viewed, in 2D or 3D: inert walls, markers, the search, floors
 * and view panels beside it (mode and layers, the reference image among
 * them) and the underlay picker below. The markers and labels `focus` points
 * at are highlighted; once the 2D stage is measured it zooms to them, showing
 * their layers, when `take_zoom` says so (once per focus, not again after
 * editing).
 */
function DrawnPlanViewer(props: {
	drawing: FloorplanDrawingJson
	zoom: StageZoom
	stack: FloorStack
	focus: FloorplanFocus | null
	/** Replaces the focus and asks for a zoom to it. */
	on_focus: (focus: FloorplanFocus) => void
	take_zoom: () => boolean
	/** Whether the shortcut overview is open; the page header has its button. */
	shortcuts: boolean
	on_shortcuts: (open: boolean) => void
}): JSX.Element {
	const [shown3d, setShown3d] = createSignal(false)
	const [popover, setPopover] = createSignal<OpenPopover | null>(null)
	/** A sheet point in fractions (0..1) of the viewport, following zoom and pan. */
	const inViewport = (point: Point): { x: number; y: number } => {
		const { scale, offset, size, view } = props.zoom
		const shown = view()
		return {
			x:
				(offset().x + (point[0] / props.drawing.width) * size().width * scale()) /
				shown.width,
			y:
				(offset().y + (point[1] / props.drawing.height) * size().height * scale()) /
				shown.height,
		}
	}
	/** Click handler of a marker or label: its popover instead of its page. */
	const openPopover =
		(target: PlanTarget, anchor: Point) =>
		(e: MouseEvent & { currentTarget: HTMLElement }): void => {
			if (isPlainClick(e)) {
				e.preventDefault()
				setPopover({ target, at: anchor, trigger: e.currentTarget })
			}
		}
	const [pointer, setPointer] = createSignal<Point | null>(null)
	let stage: HTMLDivElement | undefined
	let main: HTMLDivElement | undefined
	/** Key of the room whose label the pointer is over. */
	const [hoveredRoom, setHoveredRoom] = createSignal<string | null>(null)
	/** Hover handlers of a room's label, which highlight the room. */
	const hoverLabel = (
		label: PlanLabel,
	): { onPointerEnter?: () => void; onPointerLeave?: () => void } =>
		label.kind === 'room'
			? {
					onPointerEnter: (): void => {
						setHoveredRoom(label.key)
					},
					onPointerLeave: (): void => {
						setHoveredRoom(null)
					},
				}
			: {}
	/** Focus leaves the mode radios for the view, so its keys work right away. */
	const switchMode = (next: boolean): void => {
		setPopover(null)
		setShown3d(next)
		main?.focus({ preventScroll: true })
	}
	/** Shows what a search hit or a room's entry points at, on the 2D stage. */
	const select = (focus: FloorplanFocus): void => {
		switchMode(false)
		props.on_focus(focus)
		main?.scrollIntoView({ block: 'nearest' })
	}
	onMount(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !typingIn(e.target)) {
				e.preventDefault()
				props.on_shortcuts(true)
			}
		}
		window.addEventListener('keydown', onKeyDown)
		onCleanup(() => window.removeEventListener('keydown', onKeyDown))
	})
	const at = (placement: { x: number; y: number }): { left: string; top: string } => ({
		left: percentOf(placement.x, props.drawing.width),
		top: percentOf(placement.y, props.drawing.height),
	})
	const trackPointer = (e: PointerEvent): void => {
		const box = stage?.getBoundingClientRect()
		if (!box || box.width === 0) {
			return
		}
		const x = ((e.clientX - box.left) / box.width) * props.drawing.width
		const y = ((e.clientY - box.top) / box.height) * props.drawing.height
		setPointer(
			x < 0 || y < 0 || x > props.drawing.width || y > props.drawing.height ? null : [x, y],
		)
	}
	// The 2D layers' items.
	const rooms = createMemo(() => stageItems('room', props.drawing.rooms))
	const stairs = createMemo(() =>
		props.drawing.stairs.map((stair, i: number) => ({ key: `stair:${i}`, stair })),
	)
	const desks = createMemo(() => stageItems('desk', props.drawing.desks))
	const deskGroups = createMemo(() => stageItems('group', props.drawing.desk_groups))
	const trays = createMemo(() => stageItems('tray', props.drawing.trays))
	const partitions = createMemo(() => stageItems('partition', props.drawing.partitions))
	const walls = createMemo(() => drawingWalls(props.drawing))
	const spanDoors = createMemo(() => drawingSpanDoors(props.drawing))
	const pillars = createMemo(() => stageItems('pillar', props.drawing.pillars))
	const labels = createMemo((): PlanLabel[] =>
		planLabels(
			props.drawing.rooms.map((room, i: number) => ({ key: `room:${i}`, room })),
			deskSeats(desks(), deskGroups()),
			locationNames(props.drawing.linked_locations),
		),
	)
	/** Labels of the shown layers. */
	const shownLabels = createMemo((): PlanLabel[] =>
		labels().filter((label: PlanLabel) =>
			label.kind === 'room'
				? layerVisible('rooms')
				: layerVisible('desks') && layerVisible('labels'),
		),
	)
	const layerCounts = (): LayerCounts => ({
		rooms: props.drawing.rooms.length,
		desks: props.drawing.desks.length + props.drawing.desk_groups.length,
		network: props.drawing.placements.length,
		labels:
			labels().filter((label: PlanLabel) => label.kind === 'desk').length +
			props.drawing.placements.length,
	})
	/** The drawing without the hidden layers, for the 3D view. */
	const shownDrawing = createMemo((): FloorplanDrawingJson => ({
		...props.drawing,
		rooms: layerVisible('rooms') ? props.drawing.rooms : [],
		desks: layerVisible('desks') ? props.drawing.desks : [],
		desk_groups: layerVisible('desks') ? props.drawing.desk_groups : [],
		placements: layerVisible('network') ? props.drawing.placements : [],
	}))
	const focusedPlacements = createMemo((): Set<number> => {
		const focus = props.focus
		return new Set(
			focus
				? props.drawing.placements
						.filter((p: FloorplanDrawingPlacementJson) => placementMatches(p, focus))
						.map((p: FloorplanDrawingPlacementJson) => p.id)
				: [],
		)
	})
	const labelFocused = (label: PlanLabel): boolean => {
		const focus = props.focus
		return focus !== null && 'location' in focus && label.location_id === focus.location
	}
	/** Sheet points (cm) of the focused markers and labels. */
	const focusPoints = (): Point[] => [
		...props.drawing.placements
			.filter((p: FloorplanDrawingPlacementJson) => focusedPlacements().has(p.id))
			.map((p: FloorplanDrawingPlacementJson): Point => [p.x, p.y]),
		...labels()
			.filter(labelFocused)
			.map((label: PlanLabel) => label.at),
	]
	/** Shows the hidden layers of what is focused. */
	const revealFocused = (): void => {
		if (focusedPlacements().size > 0) {
			showLayer('network')
		}
		for (const label of labels().filter(labelFocused)) {
			if (label.kind === 'room') {
				showLayer('rooms')
			} else {
				showLayer('desks')
				showLayer('labels')
			}
		}
	}
	const zoomToFocus = (): void => {
		const points = focusPoints()
		if (points.length === 0 || !props.take_zoom()) {
			return
		}
		revealFocused()
		const xs = points.map((point: Point) => point[0] / props.drawing.width)
		const ys = points.map((point: Point) => point[1] / props.drawing.height)
		props.zoom.focus({
			x0: Math.min(...xs) - FOCUS_MARGIN,
			y0: Math.min(...ys) - FOCUS_MARGIN,
			x1: Math.max(...xs) + FOCUS_MARGIN,
			y1: Math.max(...ys) + FOCUS_MARGIN,
		})
	}
	createEffect(() => {
		if (props.focus && !shown3d() && props.zoom.size().width > 0) {
			untrack(zoomToFocus)
		}
	})
	return (
		<div class="drawn-plan-view">
			<div class="drawn-plan-layout">
				<aside class="drawn-plan-side">
					<PlanSearch drawing={props.drawing} on_pick={select} />
					<FloorsPanel drawing={props.drawing} stack={props.stack} />
					<ViewPanel
						stack={props.stack}
						shown3d={shown3d()}
						on_mode={switchMode}
						counts={layerCounts()}
						reference={props.drawing.reference !== null}
					/>
				</aside>
				<div class="drawn-plan-main" tabIndex={-1} ref={main}>
					<Show
						when={!shown3d()}
						fallback={
							<Suspense fallback={<Loading message={t('common.loading')} />}>
								<DrawnPlan3D
									drawing={shownDrawing()}
									labels={shownLabels()}
									reference_opacity={
										referenceVisible() ? referenceOpacity() : null
									}
									popover={(open: Open3dPopover, on_close: () => void) => (
										<PlanPopover
											drawing={props.drawing}
											target={open.target}
											x={open.x}
											y={open.y}
											trigger={open.trigger}
											on_close={on_close}
											on_select={select}
										/>
									)}
								/>
							</Suspense>
						}
					>
						<DrawnPlanStage
							sheet={{ width: props.drawing.width, height: props.drawing.height }}
							zoom={props.zoom}
							reference={referenceVisible() ? props.drawing.reference : null}
							reference_opacity={referenceOpacity()}
							grid={null}
							pointer={pointer()}
							ref={(el: HTMLDivElement) => {
								stage = el
							}}
							onPointerMove={trackPointer}
							onPointerLeave={() => setPointer(null)}
							overlay={
								// At screen size over the plan, so it is not clipped by or hidden under the stage.
								<Show when={popover()} keyed>
									{(open: OpenPopover) => (
										<PlanPopover
											drawing={props.drawing}
											target={open.target}
											x={inViewport(open.at).x}
											y={inViewport(open.at).y}
											trigger={open.trigger}
											on_close={() => setPopover(null)}
											on_select={select}
										/>
									)}
								</Show>
							}
							underlay={
								<>
									<Show when={props.stack.underlayDrawing()}>
										{(below: () => FloorplanDrawingJson) => (
											<UnderlayLayer
												drawing={below()}
												offset={props.drawing.offset}
											/>
										)}
									</Show>
									<Show when={props.stack.aboveDrawing()}>
										{(above: () => FloorplanDrawingJson) => (
											<UnderlayLayer
												drawing={above()}
												offset={props.drawing.offset}
												above
											/>
										)}
									</Show>
								</>
							}
							walls={
								<>
									<Show when={layerVisible('rooms')}>
										<RoomLayer rooms={rooms()} hovered={hoveredRoom()} />
									</Show>
									<StairLayer stairs={stairs()} />
									<Show when={layerVisible('desks')}>
										<DeskLayer desks={desks()} />
										<DeskGroupLayer groups={deskGroups()} />
									</Show>
									<TrayLayer trays={trays()} />
									<PartitionLayer partitions={partitions()} />
									<SpanDoorLayer doors={spanDoors()} />
									<WallLayer walls={walls()} />
									<PillarLayer pillars={pillars()} />
								</>
							}
						>
							<For each={shownLabels()}>
								{(label: PlanLabel) => (
									<Show
										when={label.location_id}
										fallback={
											<span
												class="drawn-plan-name"
												classList={{
													'drawn-plan-name-desk': label.kind === 'desk',
													selected: labelFocused(label),
												}}
												style={at({ x: label.at[0], y: label.at[1] })}
												{...hoverLabel(label)}
											>
												{label.text}
											</span>
										}
									>
										{(id: () => number) => (
											<a
												href={`/locations/${id()}`}
												aria-haspopup="dialog"
												on:click={(
													e: MouseEvent & { currentTarget: HTMLElement },
												) => {
													const target = labelTarget(label)
													if (target) {
														openPopover(target, label.at)(e)
													}
												}}
												class="drawn-plan-name"
												classList={{
													'drawn-plan-name-desk': label.kind === 'desk',
													selected: labelFocused(label),
												}}
												style={at({ x: label.at[0], y: label.at[1] })}
												title={label.text}
												draggable={false}
												{...hoverLabel(label)}
											>
												{label.text}
											</a>
										)}
									</Show>
								)}
							</For>
							<For each={layerVisible('network') ? props.drawing.placements : []}>
								{(placement: FloorplanDrawingPlacementJson) => (
									<a
										href={markerHref(placement)}
										class="floorplan-marker"
										classList={{
											...markerClasses(placement),
											selected: focusedPlacements().has(placement.id),
										}}
										style={at(placement)}
										title={markerTitle(placement)}
										aria-label={markerTitle(placement)}
										aria-haspopup="dialog"
										draggable={false}
										on:click={openPopover(placementTarget(placement), [
											placement.x,
											placement.y,
										])}
									>
										<MarkerGlyph placement={placement} size={16} />
										<MarkerName placement={placement} />
									</a>
								)}
							</For>
						</DrawnPlanStage>
					</Show>
				</div>
			</div>
			<Show when={props.shortcuts}>
				<ShortcutsDialog
					groups={shown3d() ? [VIEW_3D_SHORTCUTS, WALK_SHORTCUTS] : [PLAN_SHORTCUTS]}
					on_close={() => props.on_shortcuts(false)}
				/>
			</Show>
		</div>
	)
}

/** The plan has nothing drawn, placed or referenced. */
function isEmptyDrawing(d: FloorplanDrawingJson): boolean {
	return (
		d.reference === null &&
		!d.has_hidden_content &&
		[
			d.walls,
			d.openings,
			d.span_doors,
			d.pillars,
			d.partitions,
			d.stairs,
			d.trays,
			d.desks,
			d.desk_groups,
			d.rooms,
			d.placements,
		].every((items: unknown[]) => items.length === 0)
	)
}

/**
 * Page header and body of a drawn plan: `title`, a note that the drawing's
 * measurements are not reliable, Edit, and Move and Delete in the more-actions menu; then the plan or,
 * while editing, the editor. `?edit=1` opens the editor right
 * away (a plan just created).
 */
export function DrawnPlanView(props: {
	drawing: FloorplanDrawingJson
	title: string
	on_saved: (drawing: FloorplanDrawingJson) => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [editing, setEditing] = createSignal(false)
	const [actions, setActions] = createSignal<HTMLElement>()
	const [shortcuts, setShortcuts] = createSignal(false)
	const [moving, setMoving] = createSignal(false)
	// Shared by the view and the editor, so switching modes keeps zoom and pan.
	const zoom = createStageZoom()
	// Likewise the floor shown beneath.
	const stack = createFloorStack(() => props.drawing, setError)
	// A deep link or search hit zooms once; back from the editor the view keeps its zoom.
	const linked = floorplanFocusFrom((key: string) => queryParam(key))
	// Picking the same hit again notifies too.
	const [focus, setFocus] = createSignal(linked, { equals: false })
	let zoomPending = linked !== null
	const showFocus = (next: FloorplanFocus): void => {
		zoomPending = true
		setFocus(() => next)
	}
	const takeZoom = (): boolean => {
		const pending = zoomPending
		zoomPending = false
		return pending
	}
	onMount(() => {
		if (queryParam('edit') === '1' && can('edit')) {
			setEditing(true)
		}
	})
	// A function: moving the plan changes its owner.
	const ownerRoute = (): string =>
		props.drawing.site_id !== null
			? `/sites/${props.drawing.site_id}`
			: `/locations/${props.drawing.location_id}`
	const { openMenu, closeMenu, toggleMenu } = useRowMenu()
	const handleDelete = useDetailDelete({
		noun: 'noun.floorplan',
		name: () => props.title,
		id: props.drawing.id,
		remove: delete_drawing,
		setError,
		// No plan list: to the owner's page.
		get listRoute(): string {
			return ownerRoute()
		},
		detailBase: '/floorplans',
		toList: true,
	})
	/**
	 * A plan just created (`?new=1`) and still empty is deleted again unless
	 * saved: on cancel, or when the page is left.
	 */
	const [unsaved, setUnsaved] = createSignal(
		queryParam('new') === '1' && isEmptyDrawing(props.drawing),
	)
	const discard = async (): Promise<void> => {
		if (unsaved()) {
			setUnsaved(false)
			const res = await delete_drawing(props.drawing.id)
			if (Result.isOk(res)) {
				removeDraft(props.drawing.id)
			}
		}
	}
	onCleanup(() => void discard())
	// A new key opens the editor anew on the current plan.
	const [editorKey, setEditorKey] = createSignal(1)
	const onCancel = (): void => {
		if (!unsaved()) {
			setEditing(false)
			return
		}
		// Back to where "+" was clicked, even if the delete failed.
		void discard().finally(() => forgetDeleted(`/floorplans/${props.drawing.id}`, ownerRoute()))
	}

	return (
		<>
			<div class="page-header">
				<PlanFullscreenTitle>{props.title}</PlanFullscreenTitle>
				<p class="drawn-plan-disclaimer">
					<IconInfoCircle size={14} aria-hidden="true" />
					<span>{t('drawnPlan.disclaimer')}</span>
				</p>
				<div class="page-header-actions">
					<button
						type="button"
						aria-keyshortcuts="?"
						title={t('drawnPlan.withKey', { name: t('drawnPlan.shortcuts'), key: '?' })}
						onClick={() => setShortcuts(true)}
					>
						<IconLabel icon={IconKeyboard}>{t('drawnPlan.shortcuts')}</IconLabel>
					</button>
					<Show when={can('edit') || can('delete')}>
						{/* The editor puts Undo / Save / Cancel here, so the header keeps its height. */}
						<div class="form-actions" ref={setActions}>
							<Show when={!editing()}>
								<Show when={can('edit')}>
									<button type="button" onClick={() => setEditing(true)}>
										<IconLabel icon={IconPencil}>
											{t('drawnPlan.edit')}
										</IconLabel>
									</button>
								</Show>
								<Show when={can('edit') || can('delete')}>
									<MoreActionsButton
										name={props.title}
										open={openMenu() !== null}
										onToggle={(
											e: MouseEvent & { currentTarget: HTMLButtonElement },
										) => toggleMenu(e, 'drawn-plan', props.title)}
										onClose={closeMenu}
									/>
								</Show>
							</Show>
						</div>
					</Show>
				</div>
				<RowMenu
					menu={openMenu}
					onClose={closeMenu}
					cloneHref={() => undefined}
					actions={() => (can('edit') ? [movePlanAction(() => setMoving(true))] : [])}
					deletable={() => can('delete')}
					onDelete={() => void handleDelete()}
				/>
				<Show when={moving()}>
					<MovePlanDialog
						drawing={props.drawing}
						title={props.title}
						on_moved={(moved: FloorplanDrawingJson) => {
							setMoving(false)
							props.on_saved(moved)
						}}
						on_close={() => setMoving(false)}
					/>
				</Show>
			</div>
			<Show
				when={editing()}
				fallback={
					<DrawnPlanViewer
						drawing={props.drawing}
						zoom={zoom}
						stack={stack}
						focus={focus()}
						on_focus={showFocus}
						take_zoom={takeZoom}
						shortcuts={shortcuts()}
						on_shortcuts={setShortcuts}
					/>
				}
			>
				<Suspense fallback={<Loading message={t('common.loading')} />}>
					<Show when={editorKey()} keyed>
						{(_key: number) => (
							<DrawnPlanEditor
								drawing={props.drawing}
								zoom={zoom}
								stack={stack}
								is_new={unsaved()}
								on_saved={(saved: FloorplanDrawingJson, close: boolean) => {
									setUnsaved(false)
									props.on_saved(saved)
									if (close) {
										setEditing(false)
									}
								}}
								on_cancel={onCancel}
								// Someone else's work is on it now: never delete it as unsaved.
								on_conflict={() => setUnsaved(false)}
								on_reload={(fresh: FloorplanDrawingJson) => {
									setUnsaved(false)
									props.on_saved(fresh)
									setEditorKey((key: number) => key + 1)
								}}
								on_later={() => {
									setUnsaved(false)
									setEditing(false)
								}}
								actions_mount={actions()}
								shortcuts={shortcuts()}
								on_shortcuts={setShortcuts}
							/>
						)}
					</Show>
				</Suspense>
			</Show>
			<InlineError message={error()} />
		</>
	)
}
