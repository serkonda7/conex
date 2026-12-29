import { type JSX, Show } from 'solid-js'
import { layerVisible } from '../drawn_plan_panels'
import { GhostStairLayer } from '../drawn_plan_stack'
import {
	DeskGroupLayer,
	DeskLayer,
	PartitionLayer,
	PillarLayer,
	RoomLayer,
	SpanDoorLayer,
	StairLayer,
	TrayLayer,
	WallLayer,
} from '../drawn_plan_stage'
import type { PlanEditor } from './context'

export function StageLayers(own: { editor: PlanEditor }): JSX.Element {
	const { selectedKeys, stageSelectedKeys } = own.editor.draft
	const { hoveredRoom, tool } = own.editor.session
	const { ghostStairs } = own.editor.data
	const {
		stageRooms,
		stageStairs,
		stageDesks,
		stageGroups,
		stageTrays,
		stagePartitions,
		stageSpanDoors,
		stageWalls,
		stagePillars,
	} = own.editor.view
	const { adoptStair } = own.editor.edits
	const {
		pressRoom,
		pressStair,
		pressDesk,
		pressDeskGroup,
		pressTray,
		pressPartition,
		pressSpanDoor,
		pressWall,
		pressOpening,
		pressPillar,
	} = own.editor.drags
	const { withRailTool } = own.editor.tools

	return (
		<>
			<Show when={layerVisible('rooms')}>
				<RoomLayer
					rooms={stageRooms()}
					hovered={hoveredRoom()}
					selected={selectedKeys()}
					on_press={withRailTool(pressRoom)}
				/>
			</Show>
			<Show when={tool() === 'select'}>
				<GhostStairLayer stairs={ghostStairs()} on_adopt={adoptStair} />
			</Show>
			<StairLayer
				stairs={stageStairs()}
				selected={selectedKeys()}
				on_press={withRailTool(pressStair)}
			/>
			<Show when={layerVisible('desks')}>
				<DeskLayer
					desks={stageDesks()}
					selected={selectedKeys()}
					on_press={withRailTool(pressDesk)}
				/>
				<DeskGroupLayer
					groups={stageGroups()}
					selected={stageSelectedKeys()}
					on_press={withRailTool(pressDeskGroup)}
				/>
			</Show>
			<TrayLayer
				trays={stageTrays()}
				selected={selectedKeys()}
				on_press={withRailTool(pressTray)}
			/>
			<PartitionLayer
				partitions={stagePartitions()}
				selected={selectedKeys()}
				on_press={withRailTool(pressPartition)}
			/>
			<SpanDoorLayer
				doors={stageSpanDoors()}
				selected={selectedKeys()}
				on_press={withRailTool(pressSpanDoor)}
			/>
			<WallLayer
				walls={stageWalls()}
				selected={selectedKeys()}
				on_wall_press={withRailTool(pressWall)}
				on_opening_press={withRailTool(pressOpening)}
			/>
			<PillarLayer
				pillars={stagePillars()}
				selected={selectedKeys()}
				on_press={withRailTool(pressPillar)}
			/>
		</>
	)
}
