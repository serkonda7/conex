import { For, type JSX, Show } from 'solid-js'
import type { FloorplanDrawingJson } from '../../api/floorplan_drawings'
import { t } from '../../i18n'
import { UnderlayLayer, UnderlaySnapToggle } from '../drawn_plan_stack'
import {
	DrawnPlanStage,
	formatLength,
	referenceOpacity,
	referenceVisible,
} from '../drawn_plan_stage'
import type { PlanEditor } from './context'
import { SelectionHandles } from './handles'
import { DEFAULT_GRID_STEP, GRID_STEPS, type GridStep, gridStep, setGridStep } from './model'
import { StageDrawing } from './stage_drawing'
import { StageItems } from './stage_items'
import { StageLayers } from './stage_layers'
import { StagePreviews } from './stage_previews'

export function PlanStage(own: { editor: PlanEditor }): JSX.Element {
	const { props } = own.editor
	const zoom = own.editor.props.zoom
	const { sheet, reference, sheetOffset, setSelected } = own.editor.draft
	const { pointer, tool, setStage, setPointer, dragged, setHover } = own.editor.session
	const { stagePoint } = own.editor.snaps
	const { startMarquee } = own.editor.drags
	const { draggedOpening, onDrop } = own.editor.tools
	const { overlay } = own.editor.overlayPart

	return (
		<DrawnPlanStage
			sheet={sheet()}
			zoom={zoom}
			reference={referenceVisible() ? reference() : null}
			reference_opacity={referenceOpacity()}
			grid={gridStep()}
			pointer={pointer()}
			overlay={overlay()}
			panAll={tool() === 'move'}
			ref={setStage}
			onPointerMove={(e: PointerEvent) => setPointer(stagePoint(e))}
			onPointerLeave={() => setPointer(null)}
			underlay={
				<>
					<Show when={props.stack.underlayDrawing()}>
						{(other: () => FloorplanDrawingJson) => (
							<UnderlayLayer drawing={other()} offset={sheetOffset()} />
						)}
					</Show>
					<Show when={props.stack.aboveDrawing()}>
						{(other: () => FloorplanDrawingJson) => (
							<UnderlayLayer drawing={other()} offset={sheetOffset()} above />
						)}
					</Show>
				</>
			}
			handlers={{
				onPointerDown: (e: PointerEvent) => {
					if (tool() !== 'select') {
						return
					}
					// Touch keeps panning the zoomed sheet; a mouse or pen draws a selection box.
					if (e.pointerType !== 'touch' && e.button === 0) {
						startMarquee(e)
					} else {
						setSelected(null)
					}
				},
				onDragOver: (e: DragEvent) => {
					if (dragged() !== null) {
						e.preventDefault()
					}
					if (draggedOpening()) {
						setHover(stagePoint(e))
					}
				},
				onDragLeave: () => {
					if (draggedOpening()) {
						setHover(null)
					}
				},
				onDrop,
			}}
			bar={
				<>
					<label class="floorplan-grid-size">
						<span>{t('floorplan.gridSize')}</span>
						<select
							value={String(gridStep())}
							onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
								const value = Number(e.currentTarget.value)
								setGridStep(
									GRID_STEPS.find((step) => step === value) ?? DEFAULT_GRID_STEP,
								)
								// Hand the keys back to the plan's shortcuts.
								e.currentTarget.blur()
							}}
						>
							<For each={GRID_STEPS}>
								{(step: GridStep) => (
									<option value={String(step)}>{formatLength(step)}</option>
								)}
							</For>
						</select>
					</label>
					<UnderlaySnapToggle stack={props.stack} />
				</>
			}
			walls={<StageLayers editor={own.editor} />}
			svg={<StagePreviews editor={own.editor} />}
		>
			<StageItems editor={own.editor} />
			<SelectionHandles editor={own.editor} />
			<StageDrawing editor={own.editor} />
		</DrawnPlanStage>
	)
}
