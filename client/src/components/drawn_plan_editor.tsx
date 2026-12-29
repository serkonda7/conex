/**
 * Edit mode of a drawn floor plan. Works on a draft copy and sends it with
 * one `PUT` on save; cancel discards it.
 *
 * - Select (default): click a wall, door, window, pillar, room divider,
 *   stairs, cable tray, desk, desk group, room (by its outline or label) or
 *   marker to select it, drag it to move it. A selected wall, room divider,
 *   flight of stairs, tray or desk shows
 *   handles on its ends, a room on its corners, a desk group on its divider
 *   ends (drag to rotate); walls (and dividers, trays) joined at a moved end follow
 *   it, and so do the corners of rooms lying on a changed wall's faces
 *   (`drawn_plan_rooms`). A desk, desk group or stairs shows its distances
 *   to the nearest objects on each side, a door or window to the ends of
 *   its stretch of wall. The selection card floats beside the selection
 *   (below it, or above where there is more room): its fields edit it
 *   (length, thickness, width, heights, swing, steps, depth, rotation,
 *   linked locations, label), its actions rotate 90°, flip, turn a door's
 *   hinge, duplicate and delete it.
 * - Layout: the tool rail over the stage (select, pick up, demolish, snap),
 *   a hint bar for the active tool, and the catalog dock right of the stage:
 *   Build (walls & rooms, doors & windows, stairs & pillars, desks, cable
 *   trays), Network (the unplaced racks, devices and outlets) and Plan
 *   (sheet, reference image, building), next to the active tool's fields.
 * - Pick up: a click on an element makes its tool active with its
 *   settings (thickness, height, width, size, shape). Demolish: a click
 *   deletes it.
 * - Several items: Shift + click adds an item to the selection or takes it
 *   out, a drag over the empty sheet selects what lies wholly inside (doors
 *   and windows with their wall; Shift adds to the selection). A drag on
 *   one of them moves them all, snapped like one object; the selection
 *   card turns them 90° around their box's middle, duplicates them beside
 *   it and deletes them, and the arrow keys, Ctrl + D and Delete work on
 *   them too. Walls, dividers and trays joined to them stretch along.
 * - Drawing tools stay picked after each element, until Escape or another
 *   tool; the element just put down is selected.
 * - Wall / room divider / cable tray: each click adds a corner, chaining
 *   runs; clicking the
 *   chain's first corner closes it, a double click, Enter or Escape ends it.
 *   While drawing a wall, tray, stairs or room, typing a number sets the
 *   next line's length in cm toward the pointer; Enter puts it down.
 * - Door / sliding door / window: a click on a wall puts one there.
 * - Sliding door: a drag from one wall to another
 *   spans one between them (snapped to wall ends, square across
 *   the second wall, else 10 cm steps). Its ends stay on their walls: they
 *   follow them, slide along them when dragged and go with either wall.
 * - Pillar: a click puts one there, at the shape, size and rotation set
 *   in the dock.
 * - Stairs: shape (straight, L, U), turn and width are set beside the
 *   stage. Straight: a drag from the foot to the head, snapped flush against
 *   walls and objects; or a click at the foot, one at each turn (a landing),
 *   then a double click or Enter at the head (Escape drops them), which
 *   draws any shape. L or U: a drag over the stairwell's rectangle fills it
 *   (a U runs along the long side). The inspector changes the shape and
 *   each flight's length. A selected flight has handles: the
 *   foot and head slide along their flight, a landing slides along the
 *   flight it sits on (the next one follows), the two sides change the
 *   width (Alt: move a point freely); double-click a landing to remove it.
 *   The automatic step count and rise follow every change of shape, a typed
 *   one stays. A label by the head shows the steps and the riser / tread
 *   they make, in a warning colour when 2 risers + 1 tread is off 59-65 cm.
 * - Desk: a click puts one down at the length and depth set beside the
 *   stage, its back against the nearest wall face within its depth; a drag
 *   draws its back edge instead (the desk lies to the left of it, "Flip
 *   side" turns it over).
 * - Desk group: a click puts three desks around a divider there, at the
 *   rotation and size set in the dock.
 * - Room: a click inside closed walls (not snapped to a face or corner)
 *   fills the room up to their faces; otherwise each click adds a corner;
 *   clicking the first corner, a double click or Enter closes it, Escape
 *   drops it.
 * - Snap (toggle; Alt skips it, `drawn_plan_snap`): wall corners snap to
 *   wall ends, then onto walls; pillars, stairs, desks, desk groups and
 *   rooms to the walls' faces and to each other's corners and edges (and
 *   the dividers' faces), trays and dividers to the faces and others of
 *   their kind, markers to desks and rooms, devices and outlets onto cable
 *   trays (taking the tray's height), outlets onto wall faces. A moved object snaps corner
 *   on corner or flush against an edge (sliding into the next contact), else
 *   lines up its edges or center with other objects along dashed guides;
 *   otherwise everything takes 10 cm steps. Lines from a previous point keep
 *   multiples of 15°; Shift frees the angle.
 * - Keys: V does what Escape does (the browser keeps Escape in fullscreen):
 *   drops what is being drawn, then the tool, then the selection. I picks up an element's
 *   style and X demolishes, R turns the selection 90°, Ctrl + D duplicates the
 *   selection beside it (again on the copy repeats the step), the arrow
 *   keys nudge it (10 cm, Shift 1 m).
 * - Reference image: one of the owner's images (or a new upload) under the
 *   drawing, moved by dragging and scaled by two points a known distance
 *   apart.
 * - Markers: the palette's racks, devices and outlets are dragged onto the
 *   sheet or clicked to place them in the center, like on image plans.
 * - Undo / redo (Ctrl + Z, Ctrl + Shift + Z or Ctrl + Y, and the buttons).
 */

import type { JSX } from 'solid-js'
import { Show } from 'solid-js'
import { createBulkEdit } from './drawn_plan_editor/bulk'
import { shortcutGroups } from './drawn_plan_editor/catalog'
import type { PlanEditor } from './drawn_plan_editor/context'
import { createPlanData } from './drawn_plan_editor/data'
import { createDock } from './drawn_plan_editor/dock'
import { createDrags } from './drawn_plan_editor/drags'
import { createEdits } from './drawn_plan_editor/edits'
import { createInspector } from './drawn_plan_editor/inspector'
import { createItemOps } from './drawn_plan_editor/items'
import { createPlanKeys } from './drawn_plan_editor/keys'
import type { DrawnPlanEditorProps } from './drawn_plan_editor/model'
import { createOverlay } from './drawn_plan_editor/overlay'
import { createPreviews } from './drawn_plan_editor/previews'
import { createReferenceOps } from './drawn_plan_editor/reference'
import { createPlanSave, SaveActions } from './drawn_plan_editor/save'
import { createSelectionGeometry } from './drawn_plan_editor/selection'
import { createToolSession } from './drawn_plan_editor/session'
import { createSnapping } from './drawn_plan_editor/snapping'
import { PlanStage } from './drawn_plan_editor/stage'
import { createPlanDraft } from './drawn_plan_editor/state'
import { createTools } from './drawn_plan_editor/tools'
import { createStageView } from './drawn_plan_editor/view'
import { ShortcutsDialog } from './drawn_plan_shortcuts'
import { InlineError } from './feedback'
import { ScaleDistanceDialog } from './scale_distance_dialog'

export function DrawnPlanEditor(props: DrawnPlanEditorProps): JSX.Element {
	// Creation order: memos, effects and listeners run in the order they are made.
	const draft = createPlanDraft(props)
	const session = createToolSession({ draft })
	const data = createPlanData({ props, draft })
	const view = createStageView({ draft, session, data })
	const snaps = createSnapping({ props, draft, session, view })
	const geometry = createSelectionGeometry({ draft, snaps })
	const edits = createEdits({ draft, session, data, snaps })
	const itemOps = createItemOps({ draft, session, snaps, geometry, edits })
	const drags = createDrags({ draft, session, snaps, geometry, edits, itemOps })
	const referenceOps = createReferenceOps({ draft, session, data })
	const tools = createTools({ draft, session, data, snaps, edits, itemOps, drags })
	const previews = createPreviews({ draft, session, snaps, edits, tools })
	const saving = createPlanSave({ props, draft })
	const bulk = createBulkEdit({ props, draft, session, data, snaps, geometry, itemOps })
	createPlanKeys({ props, draft, session, geometry, edits, itemOps, tools, saving, bulk })
	const inspectorPart = createInspector({ draft, data, geometry, edits })
	const dockPart = createDock({
		props,
		draft,
		session,
		data,
		view,
		edits,
		referenceOps,
		tools,
	})
	const overlayPart = createOverlay({
		props,
		draft,
		session,
		view,
		geometry,
		edits,
		itemOps,
		tools,
		inspectorPart,
		bulk,
	})
	const editor: PlanEditor = {
		props,
		draft,
		session,
		data,
		view,
		snaps,
		geometry,
		edits,
		itemOps,
		drags,
		referenceOps,
		tools,
		previews,
		saving,
		inspectorPart,
		dockPart,
		overlayPart,
		bulk,
	}

	const { error } = draft
	const { tool, askDistance, setAskDistance, setCalibration } = session
	const { dock } = dockPart
	const { saveCalibration } = referenceOps
	return (
		<div class="floorplan-editor">
			<SaveActions props={props} draft={draft} saving={saving} />
			<InlineError message={error()} />
			<div
				class="drawn-plan-workspace"
				classList={{
					'drawn-plan-demolishing': tool() === 'demolish',
					'drawn-plan-picking': tool() === 'pick',
				}}
			>
				<PlanStage editor={editor} />
				{dock()}
			</div>
			<Show when={props.shortcuts}>
				<ShortcutsDialog
					groups={shortcutGroups()}
					on_close={() => props.on_shortcuts(false)}
				/>
			</Show>
			<Show when={askDistance()}>
				<ScaleDistanceDialog
					centimeters={null}
					on_save={saveCalibration}
					on_close={() => {
						setAskDistance(false)
						setCalibration(null)
					}}
				/>
			</Show>
		</div>
	)
}
