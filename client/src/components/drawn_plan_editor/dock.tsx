import {
	IconArrowsMaximize,
	IconHandMove,
	IconRulerMeasure,
	IconUpload,
	type IconWall,
} from '@tabler/icons-solidjs'
import {
	MAX_DESK_DEPTH,
	MAX_DRAWING_CM,
	MAX_DRAWING_HEIGHT,
	MAX_PARTITION_THICKNESS,
	MAX_STAIR_WIDTH,
	MAX_TRAY_WIDTH,
	MAX_WALL_THICKNESS,
	MIN_DESK_DEPTH,
	MIN_PARTITION_HEIGHT,
	MIN_PARTITION_THICKNESS,
	MIN_STAIR_WIDTH,
	MIN_TRAY_WIDTH,
	MIN_WALL_HEIGHT,
	MIN_WALL_THICKNESS,
} from 'shared/src/schemas'
import { For, type JSX, Match, Show, Switch } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { AttachmentJson } from '../../api/attachments'
import type { FloorplanCandidateJson } from '../../api/floorplan_drawings'
import { t, tp } from '../../i18n'
import { LayerList } from '../drawn_plan_panels'
import { referenceOpacity, setReferenceOpacity } from '../drawn_plan_stage'
import { Palette } from '../floorplan_palette'
import { IconLabel } from '../icon_label'
import { BUILD_TILES, type CatalogTile, DOCK_MODES, DRAW_TOOLS, TileThumb } from './catalog'
import type { PlanData } from './data'
import type { PlanEdits } from './edits'
import { DeskGroupFields, NumberField, PillarFields } from './fields'
import {
	blurAfterClick,
	type DrawnPlanEditorProps,
	isOpeningKind,
	MAX_DESK_LENGTH,
	type NewDeskGroup,
	type NewPillar,
	reshaped,
	resized,
	type Tool,
} from './model'
import type { ReferenceOps } from './reference'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'
import type { PlanTools } from './tools'
import type { StageView } from './view'

export interface PlanDock {
	dock: () => JSX.Element
}

export function createDock(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	data: PlanData
	view: StageView
	edits: PlanEdits
	referenceOps: ReferenceOps
	tools: PlanTools
}): PlanDock {
	const { props } = deps
	const zoom = deps.props.zoom
	const { sheet, reference } = deps.draft
	const {
		tool,
		setTool,
		setDragged,
		setHover,
		mode,
		setMode,
		thickness,
		setThickness,
		wallHeight,
		setWallHeight,
		partitionThickness,
		setPartitionThickness,
		partitionHeight,
		setPartitionHeight,
		newPillar,
		setNewPillar,
		trayWidth,
		setTrayWidth,
		trayElevation,
		setTrayElevation,
		deskLength,
		setDeskLength,
		deskDepth,
		setDeskDepth,
		newGroup,
		setNewGroup,
		stairWidth,
		setStairWidth,
		sequence,
		search,
		setSearch,
		setSequence,
	} = deps.session
	const { freeCount, candidates, placed, images } = deps.data
	const { layerCounts } = deps.view
	const { addPlacement } = deps.edits
	const { setSheetSide, chooseReference, uploadReference, fitSheetToImage } = deps.referenceOps
	const { toolUi } = deps.tools

	const toolButton = (value: Tool, icon: typeof IconWall, label: string): JSX.Element => (
		<button
			type="button"
			class="drawn-plan-tool"
			aria-pressed={tool() === value}
			classList={{ active: tool() === value }}
			title={label}
			onClick={(): void => setTool(tool() === value && value !== 'select' ? 'select' : value)}
		>
			<IconLabel icon={icon}>{label}</IconLabel>
		</button>
	)

	/** Whether `tile` is the active tool. */
	const tileActive = (tile: CatalogTile): boolean => tool() === tile.tool

	/** Picks `tile`'s tool, or drops it when it is the active one. */
	function pickTile(tile: CatalogTile): void {
		if (tileActive(tile)) {
			setTool('select')
			return
		}
		setTool(tile.tool)
	}

	function tileButton(tile: CatalogTile): JSX.Element {
		const entry = DRAW_TOOLS[tile.tool]
		const opening = isOpeningKind(tile.tool) ? tile.tool : null
		return (
			<button
				type="button"
				class="drawn-plan-tile"
				classList={{ active: tileActive(tile) }}
				aria-pressed={tileActive(tile)}
				title={t('drawnPlan.withKey', { name: t(entry.hint), key: entry.key })}
				aria-label={t(entry.label)}
				aria-keyshortcuts={entry.key}
				draggable={opening ? 'true' : undefined}
				onDragStart={(e: DragEvent) => {
					if (!opening) {
						return
					}
					e.dataTransfer?.setData('text/plain', `opening:${opening}`)
					setTool('select')
					setDragged(`opening:${opening}`)
				}}
				onDragEnd={() => {
					if (opening) {
						setDragged(null)
						setHover(null)
					}
				}}
				onClick={(e: MouseEvent) => {
					blurAfterClick(e)
					pickTile(tile)
				}}
			>
				<TileThumb tile={tile} />
				<kbd class="drawn-plan-key drawn-plan-tile-key">{entry.key}</kbd>
				<span class="drawn-plan-tile-name">{t(entry.label)}</span>
			</button>
		)
	}

	/** The catalog right of the stage: modes, their tiles or panes, and the active tool's fields. */
	function dock(): JSX.Element {
		return (
			<section class="drawn-plan-dock" aria-label={t('drawnPlan.catalog')}>
				<div class="drawn-plan-modes">
					<For each={DOCK_MODES}>
						{(entry: (typeof DOCK_MODES)[number]): JSX.Element => {
							const Icon = entry.icon
							return (
								<button
									type="button"
									class="drawn-plan-mode"
									classList={{ active: mode() === entry.value }}
									aria-pressed={mode() === entry.value}
									onClick={() => setMode(entry.value)}
								>
									<Icon size={16} aria-hidden="true" />
									<span>{t(entry.label)}</span>
									<Show when={entry.value === 'network' && freeCount() > 0}>
										<span
											class="drawn-plan-mode-badge"
											title={tp('drawnPlan.unplacedCount', freeCount())}
										>
											{freeCount()}
										</span>
									</Show>
								</button>
							)
						}}
					</For>
				</div>
				<div class="drawn-plan-catalog">
					<Switch>
						<Match when={mode() === 'build'}>
							<div class="drawn-plan-tiles">
								<For each={BUILD_TILES}>{tileButton}</For>
							</div>
						</Match>
						<Match when={mode() === 'network'}>
							<div class="drawn-plan-network">
								<div class="floorplan-palette drawn-plan-objects">
									{objectsPane()}
								</div>
							</div>
						</Match>
						<Match when={mode() === 'plan'}>
							<div class="drawn-plan-plan-pane">{planPane()}</div>
						</Match>
					</Switch>
				</div>
				<aside class="drawn-plan-options">
					<h5 class="drawn-plan-options-title">
						<Dynamic component={toolUi().icon} size={16} aria-hidden="true" />
						{t(toolUi().label)}
					</h5>
					{toolFields()}
				</aside>
			</section>
		)
	}

	/** Fields of the active tool, in the dock's options column. */
	function toolFields(): JSX.Element {
		return (
			<>
				<Show when={tool() === 'wall'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newWallThickness')}
							step={0.5}
							value={thickness()}
							min={MIN_WALL_THICKNESS}
							max={MAX_WALL_THICKNESS}
							on_commit={setThickness}
						/>
						<NumberField
							label={t('drawnPlan.newWallHeight')}
							value={wallHeight()}
							min={MIN_WALL_HEIGHT}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setWallHeight}
						/>
					</div>
				</Show>
				<Show when={tool() === 'partition'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newPartitionThickness')}
							step={0.5}
							value={partitionThickness()}
							min={MIN_PARTITION_THICKNESS}
							max={MAX_PARTITION_THICKNESS}
							on_commit={setPartitionThickness}
						/>
						<NumberField
							label={t('drawnPlan.newPartitionHeight')}
							value={partitionHeight()}
							min={MIN_PARTITION_HEIGHT}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setPartitionHeight}
						/>
					</div>
				</Show>
				<Show when={tool() === 'pillar'}>
					<div class="drawn-plan-fields">
						<PillarFields
							pillar={newPillar()}
							on_commit={(patch: Partial<NewPillar>) =>
								setNewPillar(reshaped(newPillar(), patch))
							}
						/>
					</div>
				</Show>
				<Show when={tool() === 'tray'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.newTrayWidth')}
							value={trayWidth()}
							min={MIN_TRAY_WIDTH}
							max={MAX_TRAY_WIDTH}
							on_commit={setTrayWidth}
						/>
						<NumberField
							label={t('drawnPlan.newTrayElevation')}
							value={trayElevation()}
							min={0}
							max={MAX_DRAWING_HEIGHT}
							on_commit={setTrayElevation}
						/>
					</div>
				</Show>
				<Show when={tool() === 'desk'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.length')}
							value={deskLength()}
							min={MIN_DESK_DEPTH}
							max={MAX_DESK_LENGTH}
							on_commit={setDeskLength}
						/>
						<NumberField
							label={t('drawnPlan.depth')}
							value={deskDepth()}
							min={MIN_DESK_DEPTH}
							max={MAX_DESK_DEPTH}
							on_commit={setDeskDepth}
						/>
					</div>
				</Show>
				<Show when={tool() === 'deskGroup'}>
					<div class="drawn-plan-fields">
						<DeskGroupFields
							group={newGroup()}
							on_commit={(patch: Partial<NewDeskGroup>) =>
								setNewGroup(resized(newGroup(), patch))
							}
						/>
					</div>
				</Show>
				<Show when={tool() === 'stairs'}>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.width')}
							value={stairWidth()}
							min={MIN_STAIR_WIDTH}
							max={MAX_STAIR_WIDTH}
							on_commit={setStairWidth}
						/>
					</div>
				</Show>
			</>
		)
	}

	/** The unplaced racks, devices and outlets, in the dock's Network mode. */
	function objectsPane(): JSX.Element {
		return (
			<>
				<Show when={sequence() !== null}>
					<p class="floorplan-hint">{t('floorplan.sequenceActive')}</p>
				</Show>
				<input
					type="search"
					class="floorplan-palette-search"
					value={search()}
					placeholder={t('floorplan.paletteSearch')}
					aria-label={t('floorplan.paletteSearch')}
					onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
						setSearch(e.currentTarget.value)
					}
				/>
				<div class="drawn-plan-palette-list">
					<Palette
						search={search()}
						candidates={candidates()}
						loading={candidates.loading}
						placed={placed()}
						sequence={sequence()}
						on_sequence={(panelId: number | null) => {
							setTool('select')
							setSequence(panelId)
						}}
						on_drag={setDragged}
						on_place={(candidate: FloorplanCandidateJson) => {
							const [cx, cy] = zoom.viewCenter()
							addPlacement(candidate, [cx * sheet().width, cy * sheet().height])
						}}
					/>
				</div>
			</>
		)
	}

	/** The sheet and the reference image, in the dock's Plan mode. */
	function planPane(): JSX.Element {
		return (
			<>
				<section>
					<h5>{t('drawnPlan.layers')}</h5>
					<LayerList
						stack={props.stack}
						counts={layerCounts()}
						reference={reference() !== null}
					/>
				</section>
				<section>
					<h5>{t('drawnPlan.sheet')}</h5>
					<div class="drawn-plan-fields">
						<NumberField
							label={t('drawnPlan.sheetWidth')}
							value={sheet().width / 100}
							min={1}
							max={MAX_DRAWING_CM / 100}
							step={0.1}
							on_commit={(value: number) => setSheetSide('width', value)}
						/>
						<NumberField
							label={t('drawnPlan.sheetHeight')}
							value={sheet().height / 100}
							min={1}
							max={MAX_DRAWING_CM / 100}
							step={0.1}
							on_commit={(value: number) => setSheetSide('height', value)}
						/>
					</div>
				</section>
				<section>
					<h5>{t('drawnPlan.reference')}</h5>
					<div class="drawn-plan-reference">
						<select
							class="drawn-plan-control"
							aria-label={t('drawnPlan.referenceImage')}
							value={String(reference()?.attachment.id ?? '')}
							onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
								const id = Number(e.currentTarget.value)
								chooseReference(
									(images() ?? []).find(
										(image: AttachmentJson) => image.id === id,
									) ?? null,
								)
							}}
						>
							<option value="">{t('drawnPlan.noReference')}</option>
							<For each={images() ?? []}>
								{(image: AttachmentJson) => (
									<option value={String(image.id)}>
										{image.description || image.filename}
									</option>
								)}
							</For>
						</select>
						<label class="drawn-plan-upload" title={t('drawnPlan.uploadReference')}>
							<IconUpload size={16} aria-hidden="true" />
							<input
								type="file"
								class="drawn-plan-upload-input"
								aria-label={t('drawnPlan.uploadReference')}
								accept="image/png,image/jpeg"
								onChange={(e: Event & { currentTarget: HTMLInputElement }) => {
									const file = e.currentTarget.files?.[0]
									e.currentTarget.value = ''
									if (file) {
										void uploadReference(file)
									}
								}}
							/>
						</label>
					</div>
					<Show when={reference()}>
						<label class="drawn-plan-opacity">
							<span>{t('drawnPlan.opacity')}</span>
							<input
								type="range"
								min="0.1"
								max="1"
								step="0.05"
								value={String(referenceOpacity())}
								onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
									setReferenceOpacity(Number(e.currentTarget.value))
								}
							/>
						</label>
						<div class="drawn-plan-tools">
							{toolButton('image', IconHandMove, t('drawnPlan.moveImage'))}
							{toolButton('calibrate', IconRulerMeasure, t('drawnPlan.calibrate'))}
							<button type="button" class="drawn-plan-wide" onClick={fitSheetToImage}>
								<IconLabel icon={IconArrowsMaximize}>
									{t('drawnPlan.fitSheet')}
								</IconLabel>
							</button>
						</div>
					</Show>
				</section>
			</>
		)
	}

	return { dock }
}
