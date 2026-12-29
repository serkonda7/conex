import {
	IconCopy,
	type IconDoor,
	IconFlipHorizontal,
	IconFlipVertical,
	IconLayoutGrid,
	IconMagnet,
	IconMapPin,
	IconRotateClockwise,
	IconTrash,
} from '@tabler/icons-solidjs'
import { createEffect, For, type JSX, Match, onCleanup, Show, Switch } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { FloorplanDrawingPlacementJson } from '../../api/floorplan_drawings'
import { t, tp } from '../../i18n'
import { type Box, snapEnabled, toggleSnap } from '../drawn_plan_snap'
import type { BulkEdit } from './bulk'
import { DRAW_TOOLS, KIND_TOOLS, OPENING_UI, RAIL_TOOLS, toolLabelOf } from './catalog'
import type { PlanEdits } from './edits'
import type { PlanInspector } from './inspector'
import type { ItemOps } from './items'
import {
	blurAfterClick,
	CARD_GAP,
	CARD_MIN_HEIGHT,
	CARD_WIDTH,
	type DrawnPlanEditorProps,
	type EditOpening,
	type EditRoom,
	type EditSpanDoor,
	isOpeningKind,
	type Selected,
	SIZE_CHIP_PX,
} from './model'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'
import type { PlanTools } from './tools'
import type { StageView } from './view'

export interface PlanOverlay {
	overlay: () => JSX.Element
}

export function createOverlay(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	view: StageView
	geometry: SelectionGeometry
	edits: PlanEdits
	itemOps: ItemOps
	tools: PlanTools
	inspectorPart: PlanInspector
	bulk: BulkEdit
}): PlanOverlay {
	const zoom = deps.props.zoom
	const {
		selected,
		multiple,
		selection,
		openings,
		placements,
		rooms,
		sheet,
		dragging,
		selectedDoor,
		selectedSpanDoor,
	} = deps.draft
	const { stage, tool, setTool, marquee, calibration, chain, stairDraft, lineStart, roomDraft } =
		deps.session
	const { labelOf } = deps.view
	const { actionsBox, furnitureBox, canRotate, canFlip, flipLabel, hingeLabel } = deps.geometry
	const { flipHinge, flipSlide } = deps.edits
	const {
		rotateItems,
		rotateSelected,
		flipSelected,
		duplicateItems,
		duplicateSelected,
		deleteSelected,
	} = deps.itemOps
	const { toolUi } = deps.tools
	const { inspector } = deps.inspectorPart
	const { panel, panelView, arrangeRow, actions } = deps.bulk

	/**
	 * A press on the plan drops focus left in the selection card (e.g. the
	 * rotate button after tabbing): the stage's handlers prevent the default
	 * focus change.
	 */
	const dropCardFocus = (e: PointerEvent): void => {
		const focused = document.activeElement
		if (
			focused instanceof HTMLElement &&
			focused.closest('.drawn-plan-card') &&
			!(e.target instanceof Element && e.target.closest('.drawn-plan-card'))
		) {
			focused.blur()
		}
	}
	createEffect(() => {
		const element = stage()
		if (element) {
			element.addEventListener('pointerdown', dropCardFocus, true)
			onCleanup(() => element.removeEventListener('pointerdown', dropCardFocus, true))
		}
	})

	/** Icon and name of the selection, in the head of the selection card. */
	const selectionHead = (): { icon: typeof IconDoor; label: string } => {
		const current = selected()
		if (multiple() || !current) {
			return {
				icon: IconLayoutGrid,
				label: tp('drawnPlan.itemsSelected', selection().length),
			}
		}
		if (current.kind === 'opening') {
			const kind = openings().find((o: EditOpening) => o.id === current.id)?.kind ?? 'door'
			return { icon: OPENING_UI[kind].icon, label: t(OPENING_UI[kind].name) }
		}
		if (current.kind === 'marker') {
			const marker = placements().find(
				(p: FloorplanDrawingPlacementJson) => p.id === current.id,
			)
			return { icon: IconMapPin, label: marker?.name ?? '' }
		}
		const entry = DRAW_TOOLS[KIND_TOOLS[current.kind]]
		const room =
			current.kind === 'room' ? rooms().find((r: EditRoom) => r.id === current.id) : undefined
		return { icon: entry.icon, label: (room && labelOf(room)) || t(entry.label) }
	}

	/**
	 * Where the selection card floats in the viewport: below the selection's
	 * box, or above it when there is more room there, kept inside the
	 * viewport; in its top right corner when the box fills it. `reserve` px
	 * under the box stay free for a label there.
	 */
	const cardStyle = (box: Box, reserve: number): JSX.CSSProperties => {
		const { width, height } = zoom.size()
		const scale = zoom.scale()
		const offset = zoom.offset()
		const view = zoom.view()
		const x = (cm: number): number => offset.x + (cm / sheet().width) * width * scale
		const y = (cm: number): number => offset.y + (cm / sheet().height) * height * scale
		const roomBelow = view.height - y(box.y1) - reserve - CARD_GAP
		const roomAbove = y(box.y0) - CARD_GAP
		if (Math.max(roomBelow, roomAbove) < CARD_MIN_HEIGHT) {
			return {
				right: `${CARD_GAP}px`,
				top: `${CARD_GAP}px`,
				'max-height': `${view.height - 2 * CARD_GAP}px`,
			}
		}
		const half = Math.min(CARD_WIDTH, view.width - 2 * CARD_GAP) / 2
		const center = Math.min(
			Math.max((x(box.x0) + x(box.x1)) / 2, half + CARD_GAP),
			view.width - half - CARD_GAP,
		)
		return roomBelow >= roomAbove
			? {
					left: `${center}px`,
					top: `${Math.max(y(box.y1), 0) + reserve + CARD_GAP}px`,
					transform: 'translateX(-50%)',
					'max-height': `${roomBelow - CARD_GAP}px`,
				}
			: {
					left: `${center}px`,
					top: `${Math.min(y(box.y0), view.height) - CARD_GAP}px`,
					transform: 'translate(-50%, -100%)',
					'max-height': `${roomAbove - CARD_GAP}px`,
				}
	}

	/** Pieces floating over the stage: the tool rail, the hint bar and the selection card. */
	function overlay(): JSX.Element {
		return (
			<>
				<div class="drawn-plan-rail" role="toolbar" aria-label={t('drawnPlan.tools')}>
					<For each={RAIL_TOOLS}>
						{(entry: (typeof RAIL_TOOLS)[number]): JSX.Element => {
							const Icon = entry.icon
							const label = (): string => t(toolLabelOf(entry.tool))
							return (
								<button
									type="button"
									class="drawn-plan-rail-button"
									classList={{
										active: tool() === entry.tool,
										'drawn-plan-rail-danger': entry.tool === 'demolish',
									}}
									aria-pressed={tool() === entry.tool}
									aria-label={label()}
									aria-keyshortcuts={entry.key}
									title={t('drawnPlan.withKey', {
										name: label(),
										key: entry.key,
									})}
									onClick={(e: MouseEvent) => {
										blurAfterClick(e)
										setTool(tool() === entry.tool ? 'select' : entry.tool)
									}}
								>
									<Icon size={18} aria-hidden="true" />
									<kbd class="drawn-plan-key">{entry.key}</kbd>
								</button>
							)
						}}
					</For>
					<span class="drawn-plan-rail-separator" />
					<button
						type="button"
						class="drawn-plan-rail-button drawn-plan-rail-toggle"
						classList={{ active: snapEnabled() }}
						aria-pressed={snapEnabled()}
						aria-label={t('drawnPlan.snap')}
						title={t('drawnPlan.snapHint')}
						onClick={(e: MouseEvent) => {
							blurAfterClick(e)
							toggleSnap()
						}}
					>
						<IconMagnet size={18} aria-hidden="true" />
					</button>
				</div>
				<Show when={tool() !== 'select'}>
					<div class="drawn-plan-hintbar" aria-live="polite">
						<strong>
							<Dynamic component={toolUi().icon} size={14} aria-hidden="true" />
							{t(toolUi().label)}
						</strong>
						<span>{toolHint()}</span>
					</div>
				</Show>
				{panelView()}
				<Show when={!dragging() && !marquee() && !panel() ? actionsBox() : null}>
					{(box: () => Box) => (
						<section
							class="drawn-plan-card"
							aria-label={t('drawnPlan.selectionActions')}
							style={cardStyle(
								furnitureBox() ?? box(),
								furnitureBox() ? SIZE_CHIP_PX : 0,
							)}
							onPointerDown={(e: PointerEvent) => e.stopPropagation()}
						>
							<header class="drawn-plan-card-head">
								<span class="drawn-plan-card-icon">
									<Dynamic
										component={selectionHead().icon}
										size={16}
										aria-hidden="true"
									/>
								</span>
								<strong>{selectionHead().label}</strong>
							</header>
							<Show when={!multiple()}>
								<div class="drawn-plan-card-body">{inspector()}</div>
							</Show>
							{arrangeRow()}
							<div class="drawn-plan-card-actions" role="toolbar">
								<Show when={multiple() || canRotate(selected() as Selected)}>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={t('drawnPlan.rotate')}
										aria-keyshortcuts="R"
										title={t('drawnPlan.withKey', {
											name: t('drawnPlan.rotate'),
											key: 'R',
										})}
										onClick={() =>
											multiple() ? rotateItems() : rotateSelected()
										}
									>
										<IconRotateClockwise size={16} />
									</button>
								</Show>
								<Show when={!multiple() && canFlip(selected() as Selected)}>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={flipLabel(selected() as Selected)}
										title={flipLabel(selected() as Selected)}
										onClick={flipSelected}
									>
										<IconFlipVertical size={16} />
									</button>
								</Show>
								<Show when={selectedDoor()}>
									{(opening: () => EditOpening) => (
										<button
											type="button"
											class="drawn-plan-action"
											aria-label={hingeLabel(opening())}
											title={hingeLabel(opening())}
											onClick={() => flipHinge(opening())}
										>
											<IconFlipHorizontal size={16} />
										</button>
									)}
								</Show>
								<Show when={selectedSpanDoor()}>
									{(door: () => EditSpanDoor) => (
										<button
											type="button"
											class="drawn-plan-action"
											aria-label={t('drawnPlan.flipSlide')}
											title={t('drawnPlan.flipSlide')}
											onClick={() => flipSlide(door())}
										>
											<IconFlipHorizontal size={16} />
										</button>
									)}
								</Show>
								<Show
									when={
										multiple() ||
										(selected()?.kind !== 'room' &&
											selected()?.kind !== 'spanDoor')
									}
								>
									<button
										type="button"
										class="drawn-plan-action"
										aria-label={t('drawnPlan.duplicate')}
										title={t('drawnPlan.duplicate')}
										onClick={() =>
											multiple() ? duplicateItems() : duplicateSelected()
										}
									>
										<IconCopy size={16} />
									</button>
								</Show>
								{actions()}
								<button
									type="button"
									class="drawn-plan-action drawn-plan-action-danger"
									aria-label={t('common.delete')}
									title={t('drawnPlan.deleteHint')}
									onClick={deleteSelected}
								>
									<IconTrash size={16} />
								</button>
							</div>
						</section>
					)}
				</Show>
			</>
		)
	}

	/** What the active tool does next, in the hint bar over the stage. */
	function toolHint(): JSX.Element {
		return (
			<Switch fallback={t('drawnPlan.drawHint')}>
				<Match when={tool() === 'move'}>{t('drawnPlan.moveViewHint')}</Match>
				<Match when={tool() === 'pick'}>{t('drawnPlan.pickHint')}</Match>
				<Match when={tool() === 'demolish'}>{t('drawnPlan.demolishHint')}</Match>
				<Match when={tool() === 'image'}>{t('drawnPlan.moveImageHint')}</Match>
				<Match when={tool() === 'calibrate'}>
					{t(calibration() ? 'floorplan.scaleSecondHint' : 'drawnPlan.calibrateHint')}
				</Match>
				<Match when={tool() === 'align'}>{t('drawnPlan.alignFloorHint')}</Match>
				<Match when={tool() === 'wall'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.wallHint')}
				</Match>
				<Match when={tool() === 'partition'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.partitionHint')}
				</Match>
				<Match when={tool() === 'pillar'}>{t('drawnPlan.pillarHint')}</Match>
				<Match when={tool() === 'sliding_door'}>{t('drawnPlan.slidingDoorHint')}</Match>
				<Match when={isOpeningKind(tool())}>{t('drawnPlan.openingHint')}</Match>
				<Match when={tool() === 'stairs'}>
					{t(stairDraft() ? 'drawnPlan.stairsNextHint' : 'drawnPlan.stairsHint')}
				</Match>
				<Match when={tool() === 'tray'}>
					{t(chain() ? 'drawnPlan.wallNextHint' : 'drawnPlan.trayHint')}
				</Match>
				<Match when={tool() === 'desk'}>
					{t(lineStart() ? 'drawnPlan.deskNextHint' : 'drawnPlan.deskHint')}
				</Match>
				<Match when={tool() === 'deskGroup'}>{t('drawnPlan.deskGroupHint')}</Match>
				<Match when={tool() === 'room'}>
					{t(roomDraft() ? 'drawnPlan.roomNextHint' : 'drawnPlan.roomHint')}
				</Match>
			</Switch>
		)
	}

	return { overlay }
}
