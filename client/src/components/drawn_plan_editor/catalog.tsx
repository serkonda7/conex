import {
	IconArrowsHorizontal,
	IconColorPicker,
	IconDesk,
	IconDoor,
	IconHammer,
	IconHandStop,
	IconMap,
	IconPointer,
	IconPolygon,
	IconRoute,
	IconSeparatorVertical,
	IconSquareFilled,
	IconStairsUp,
	IconTopologyRing,
	IconTopologyStar3,
	IconWall,
	IconWindow,
} from '@tabler/icons-solidjs'
import type { OpeningKind } from 'shared/src/schemas'
import { For, type JSX, Match, Switch } from 'solid-js'
import type { MessageKey } from '../../i18n'
import type { Point } from '../drawn_plan_geometry'
import { EDITOR_SHORTCUTS, type ShortcutGroup } from '../drawn_plan_shortcuts'
import type { DockMode, DrawTool, RailTool, SelectedKind, Tool } from './model'

/** Catalog label, name and icon of each kind of opening. */
export const OPENING_UI: Record<
	OpeningKind,
	{ tool: MessageKey; name: MessageKey; icon: typeof IconDoor }
> = {
	door: {
		tool: 'drawnPlan.toolDoor',
		name: 'drawnPlan.door',
		icon: IconDoor,
	},
	sliding_door: {
		tool: 'drawnPlan.toolSlidingDoor',
		name: 'drawnPlan.slidingDoor',
		icon: IconArrowsHorizontal,
	},
	window: {
		tool: 'drawnPlan.toolWindow',
		name: 'drawnPlan.window',
		icon: IconWindow,
	},
}

/**
 * Icon, name, hint and key of each drawing tool. The digits follow the order
 * of `BUILD_TILES`; the tray, the eleventh, has a letter. While a line is
 * being drawn, digits type its length instead.
 */
export const DRAW_TOOLS: Record<
	DrawTool,
	{ icon: typeof IconDoor; label: MessageKey; hint: MessageKey; key: string }
> = {
	wall: { icon: IconWall, label: 'drawnPlan.toolWall', hint: 'drawnPlan.wallHint', key: '1' },
	room: { icon: IconPolygon, label: 'drawnPlan.toolRoom', hint: 'drawnPlan.roomHint', key: '2' },
	partition: {
		key: '3',
		icon: IconSeparatorVertical,
		label: 'drawnPlan.toolPartition',
		hint: 'drawnPlan.partitionHint',
	},
	door: {
		key: '6',
		icon: OPENING_UI.door.icon,
		label: OPENING_UI.door.tool,
		hint: 'drawnPlan.openingPlaceHint',
	},
	window: {
		key: '7',
		icon: OPENING_UI.window.icon,
		label: OPENING_UI.window.tool,
		hint: 'drawnPlan.openingPlaceHint',
	},
	sliding_door: {
		key: '8',
		icon: OPENING_UI.sliding_door.icon,
		label: OPENING_UI.sliding_door.tool,
		hint: 'drawnPlan.slidingDoorPlaceHint',
	},
	stairs: {
		icon: IconStairsUp,
		label: 'drawnPlan.toolStairs',
		hint: 'drawnPlan.stairsHint',
		key: '4',
	},
	pillar: {
		key: '5',
		icon: IconSquareFilled,
		label: 'drawnPlan.toolPillar',
		hint: 'drawnPlan.pillarHint',
	},
	desk: { icon: IconDesk, label: 'drawnPlan.toolDesk', hint: 'drawnPlan.deskHint', key: '9' },
	deskGroup: {
		key: '0',
		icon: IconTopologyStar3,
		label: 'drawnPlan.toolDeskGroup',
		hint: 'drawnPlan.deskGroupHint',
	},
	tray: { icon: IconRoute, label: 'drawnPlan.toolTray', hint: 'drawnPlan.trayHint', key: 'K' },
}

/** Tools of the rail over the stage, with their key. */
export const RAIL_TOOLS: { tool: RailTool; key: string; icon: typeof IconDoor }[] = [
	{ tool: 'select', key: 'V', icon: IconPointer },
	{ tool: 'move', key: 'M', icon: IconHandStop },
	{ tool: 'pick', key: 'I', icon: IconColorPicker },
	{ tool: 'demolish', key: 'X', icon: IconHammer },
]

/** A tile of the catalog: a drawing tool. */
export interface CatalogTile {
	tool: DrawTool
}

export const DOCK_MODES: { value: DockMode; icon: typeof IconDoor; label: MessageKey }[] = [
	{ value: 'build', icon: IconWall, label: 'drawnPlan.modeBuild' },
	{ value: 'network', icon: IconTopologyRing, label: 'drawnPlan.modeNetwork' },
	{ value: 'plan', icon: IconMap, label: 'drawnPlan.modePlanLayers' },
]

export const BUILD_TILES: CatalogTile[] = [
	{ tool: 'wall' },
	{ tool: 'room' },
	{ tool: 'partition' },
	{ tool: 'stairs' },
	{ tool: 'pillar' },
	{ tool: 'door' },
	{ tool: 'window' },
	{ tool: 'sliding_door' },
	{ tool: 'desk' },
	{ tool: 'deskGroup' },
	{ tool: 'tray' },
]

/** Mode of the dock that holds `tool`; `null` for the rail's tools. */
export function catalogMode(tool: Tool): DockMode | null {
	const holds = (tiles: CatalogTile[]): boolean =>
		tiles.some((tile: CatalogTile) => tile.tool === tool)
	if (holds(BUILD_TILES)) {
		return 'build'
	}
	return tool === 'image' || tool === 'calibrate' || tool === 'align' ? 'plan' : null
}

/** Drawing tool of each kind of selected item, for its name and icon. */
export const KIND_TOOLS: Record<Exclude<SelectedKind, 'opening' | 'marker'>, DrawTool> = {
	wall: 'wall',
	pillar: 'pillar',
	partition: 'partition',
	stair: 'stairs',
	tray: 'tray',
	desk: 'desk',
	deskGroup: 'deskGroup',
	room: 'room',
	spanDoor: 'sliding_door',
}

/** Treads of a stairs thumbnail: `count` lines `across`, from `from` on, `step` apart. */
export function thumbTreads(from: Point, across: Point, step: Point, count: number): string {
	return Array.from({ length: count }, (_, i: number) => {
		const x = from[0] + step[0] * i
		const y = from[1] + step[1] * i
		return `M${x} ${y}l${across[0]} ${across[1]}`
	}).join('')
}

/** Small drawing of what a catalog tile draws. */
export function TileThumb(props: { tile: CatalogTile }): JSX.Element {
	return (
		<svg class="drawn-plan-thumb" viewBox="0 0 80 56" aria-hidden="true">
			<Switch>
				<Match when={props.tile.tool === 'wall'}>
					<path class="drawn-plan-thumb-wall" d="M12 46V12h56" />
					<circle class="drawn-plan-thumb-dot" cx="68" cy="12" r="4" />
				</Match>
				<Match when={props.tile.tool === 'room'}>
					<rect class="drawn-plan-thumb-line" x="10" y="8" width="60" height="40" />
					<rect class="drawn-plan-thumb-room" x="16" y="14" width="48" height="28" />
				</Match>
				<Match when={props.tile.tool === 'partition'}>
					<path class="drawn-plan-thumb-line" d="M12 40h56M40 40V14" />
				</Match>
				<Match when={props.tile.tool === 'door'}>
					<path class="drawn-plan-thumb-wall" d="M6 44h20M56 44h18" />
					<path class="drawn-plan-thumb-leaf" d="M26 44V14" />
					<path class="drawn-plan-thumb-swing" d="M26 14a30 30 0 0 1 30 30" />
				</Match>
				<Match when={props.tile.tool === 'window'}>
					<path class="drawn-plan-thumb-wall" d="M6 28h16M58 28h16" />
					<rect class="drawn-plan-thumb-frame" x="22" y="24" width="36" height="8" />
					<path class="drawn-plan-thumb-glass" d="M22 28h36" />
				</Match>
				<Match when={props.tile.tool === 'sliding_door'}>
					<path class="drawn-plan-thumb-wall" d="M6 36h14M60 36h14" />
					<path class="drawn-plan-thumb-leaf" d="M20 32h24M36 40h24" />
					<path class="drawn-plan-thumb-swing" d="M44 20h14m-4-4 4 4-4 4" />
				</Match>
				<Match when={props.tile.tool === 'stairs'}>
					<rect class="drawn-plan-thumb-object" x="10" y="14" width="60" height="28" />
					<path
						class="drawn-plan-thumb-tread"
						d={thumbTreads([18, 14], [0, 28], [7, 0], 8)}
					/>
					<path class="drawn-plan-thumb-swing" d="M14 28h48m-6-5 6 5-6 5" />
				</Match>
				<Match when={props.tile.tool === 'pillar'}>
					<rect class="drawn-plan-thumb-solid" x="31" y="19" width="18" height="18" />
				</Match>
				<Match when={props.tile.tool === 'desk'}>
					<rect
						class="drawn-plan-thumb-object"
						x="16"
						y="12"
						width="48"
						height="22"
						rx="2"
					/>
					<circle class="drawn-plan-thumb-chair" cx="40" cy="44" r="6" />
				</Match>
				<Match when={props.tile.tool === 'deskGroup'}>
					<g transform="translate(40 30)">
						<For each={[0, 120, 240]}>
							{(angle: number) => (
								<rect
									class="drawn-plan-thumb-object"
									x="-7"
									y="-26"
									width="14"
									height="22"
									transform={`rotate(${angle})`}
								/>
							)}
						</For>
					</g>
				</Match>
				<Match when={props.tile.tool === 'tray'}>
					<path class="drawn-plan-thumb-tray" d="M12 46V14h56" />
				</Match>
			</Switch>
		</svg>
	)
}

/** Name of a rail tool. */
export function toolLabelOf(value: RailTool): MessageKey {
	switch (value) {
		case 'select':
			return 'drawnPlan.toolSelect'
		case 'move':
			return 'drawnPlan.toolMove'
		case 'pick':
			return 'drawnPlan.toolPick'
		case 'demolish':
			return 'drawnPlan.toolDemolish'
	}
}

/** Every shortcut, the tool keys first, for the shortcut overview. */
export function shortcutGroups(): ShortcutGroup[] {
	return [
		{
			title: 'drawnPlan.shortcutsTools',
			shortcuts: [
				...RAIL_TOOLS.map((entry: (typeof RAIL_TOOLS)[number]) => ({
					keys: [[entry.key]],
					label: toolLabelOf(entry.tool),
				})),
				...BUILD_TILES.map(({ tool }: CatalogTile) => ({
					keys: [[DRAW_TOOLS[tool].key]],
					label: DRAW_TOOLS[tool].label,
				})),
			],
		},
		...EDITOR_SHORTCUTS,
	]
}
