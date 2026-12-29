import type { BulkEdit } from './bulk'
import type { PlanData } from './data'
import type { PlanDock } from './dock'
import type { PlanDrags } from './drags'
import type { PlanEdits } from './edits'
import type { PlanInspector } from './inspector'
import type { ItemOps } from './items'
import type { DrawnPlanEditorProps } from './model'
import type { PlanOverlay } from './overlay'
import type { PlanPreviews } from './previews'
import type { ReferenceOps } from './reference'
import type { PlanSave } from './save'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'
import type { PlanTools } from './tools'
import type { StageView } from './view'

/** Every part of the editor, as the stage's components take it. */
export interface PlanEditor {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	data: PlanData
	view: StageView
	snaps: Snapping
	geometry: SelectionGeometry
	edits: PlanEdits
	itemOps: ItemOps
	drags: PlanDrags
	referenceOps: ReferenceOps
	tools: PlanTools
	previews: PlanPreviews
	saving: PlanSave
	inspectorPart: PlanInspector
	dockPart: PlanDock
	overlayPart: PlanOverlay
	bulk: BulkEdit
}
