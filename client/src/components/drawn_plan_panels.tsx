import { SegmentedControl } from '@serkonda7/solid-components'
/**
 * The side panels of the plan view: the floors of the building to switch
 * between (the floor shown beneath marked with an eye), and the view
 * controls, plan or 3D and which layers show (kept per browser).
 */
import {
	IconBuilding,
	IconCube,
	IconEye,
	IconEyeOff,
	IconMapPin,
	IconSquare,
} from '@tabler/icons-solidjs'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { FloorplanDrawingJson, FloorplanStackFloorJson } from '../api/floorplan_drawings'
import { type MessageKey, t } from '../i18n'
import { floorplanHref } from '../lib/floorplan_link'
import { readStoredJson, writeStoredJson } from '../lib/storage'
import {
	aboveVisible,
	type FloorStack,
	setAboveVisible,
	setUnderlayVisible,
	underlayVisible,
} from './drawn_plan_stack'
import { referenceVisible, toggleReferenceVisible } from './drawn_plan_stage'

/** Layers of the plan the view panel shows or hides. */
export type PlanLayer = 'rooms' | 'desks' | 'network' | 'labels'

const LAYERS_STORAGE_KEY = 'conex:drawn-plan-hidden-layers'

const [hiddenLayers, setHiddenLayers] = createSignal<PlanLayer[]>(
	readStoredJson<PlanLayer[]>(LAYERS_STORAGE_KEY, []),
)

/** Whether `layer` shows (all do by default, kept per browser). */
export function layerVisible(layer: PlanLayer): boolean {
	return !hiddenLayers().includes(layer)
}

/** Shows `layer` if hidden, e.g. when something is added to it. */
export function showLayer(layer: PlanLayer): void {
	if (!layerVisible(layer)) {
		toggleLayer(layer)
	}
}

function toggleLayer(layer: PlanLayer): void {
	const next = layerVisible(layer)
		? [...hiddenLayers(), layer]
		: hiddenLayers().filter((other: PlanLayer) => other !== layer)
	setHiddenLayers(next)
	writeStoredJson(LAYERS_STORAGE_KEY, next)
}

/** A floor as the list shows it. */
type ListedFloor = Pick<FloorplanStackFloorJson, 'id' | 'level' | 'owner_name'>

/** Highest storey first, floors without one last. */
function byStoreyDown(a: ListedFloor, b: ListedFloor): number {
	if (a.level === null || b.level === null) {
		return Number(a.level === null) - Number(b.level === null)
	}
	return b.level - a.level || a.owner_name.localeCompare(b.owner_name)
}

/**
 * The floors of `drawing`'s building, this one highlighted, the one shown
 * beneath marked. Hidden for a plan without other floors.
 */
export function FloorsPanel(props: {
	drawing: FloorplanDrawingJson
	stack: FloorStack
}): JSX.Element {
	const floors = (): ListedFloor[] =>
		[props.drawing as ListedFloor, ...props.stack.floors()].sort(byStoreyDown)
	const buildingHref = (building: NonNullable<FloorplanDrawingJson['building']>): string =>
		building.location_id === null
			? `/sites/${building.site_id}`
			: `/locations/${building.location_id}`

	return (
		<Show when={props.drawing.building && props.stack.floors().length > 0}>
			<section class="drawn-plan-panel" aria-label={t('drawnPlan.floors')}>
				<Show when={props.drawing.building}>
					{(building: () => NonNullable<FloorplanDrawingJson['building']>) => (
						<header class="drawn-plan-panel-head">
							<a
								href={buildingHref(building())}
								class="drawn-plan-panel-link"
								title={t('drawnPlan.openBuilding', { name: building().name })}
								aria-label={t('drawnPlan.openBuilding', { name: building().name })}
							>
								<Dynamic
									component={
										building().location_id === null ? IconMapPin : IconBuilding
									}
									size={14}
									aria-hidden="true"
								/>
							</a>
							<h3>{building().name}</h3>
						</header>
					)}
				</Show>
				<ul class="drawn-plan-floors">
					<For each={floors()}>
						{(floor: ListedFloor) => {
							const current = (): boolean => floor.id === props.drawing.id
							const beneath = (): boolean => floor.id === props.stack.underlay()?.id
							const above = (): boolean => floor.id === props.stack.above()?.id
							return (
								<li>
									<a
										href={floorplanHref(floor.id)}
										class="drawn-plan-floor"
										classList={{ active: current() }}
										aria-current={current() ? 'page' : undefined}
										draggable={false}
									>
										<span class="drawn-plan-floor-level">
											{floor.level ?? '–'}
										</span>
										<span class="drawn-plan-floor-name">
											{floor.owner_name}
										</span>
										<Show when={beneath()}>
											<IconEye
												class="drawn-plan-floor-beneath"
												size={14}
												aria-label={t('drawnPlan.shownBeneath')}
											/>
										</Show>
										<Show when={above()}>
											<IconEye
												class="drawn-plan-floor-beneath"
												size={14}
												aria-label={t('drawnPlan.shownAbove')}
											/>
										</Show>
									</a>
								</li>
							)
						}}
					</For>
				</ul>
			</section>
		</Show>
	)
}

/** Element counts of the plan's layers, shown beside their toggles. */
export type LayerCounts = Record<PlanLayer, number>

/** One layer row: its eye, name, element count (if it has one) and swatch. */
function LayerToggle(props: {
	label: MessageKey
	count?: number
	/** Swatch class, colored like the layer on the plan. */
	swatch: string
	shown: boolean
	disabled?: boolean
	on_toggle: () => void
}): JSX.Element {
	return (
		<button
			type="button"
			class="drawn-plan-layer"
			aria-pressed={props.shown}
			disabled={props.disabled}
			onClick={() => props.on_toggle()}
		>
			<Show when={props.shown} fallback={<IconEyeOff size={14} aria-hidden="true" />}>
				<IconEye size={14} aria-hidden="true" />
			</Show>
			<span>{t(props.label)}</span>
			<Show when={props.count !== undefined}>
				<span class="drawn-plan-layer-count">{props.count}</span>
			</Show>
			<span class={`drawn-plan-swatch ${props.swatch}`} aria-hidden="true" />
		</button>
	)
}

/**
 * The layer toggles: rooms (with their names), desks, network markers,
 * labels (of desks and markers), the reference image (while the plan has
 * one) and the floors beneath and above (offered while the building has
 * other floors).
 */
export function LayerList(props: {
	stack: FloorStack
	counts: LayerCounts
	/** Whether the plan has a reference image. */
	reference: boolean
	/** Whether the floors beneath and above can't show (3D). */
	underlay_disabled?: boolean
}): JSX.Element {
	return (
		<div class="drawn-plan-layers">
			<LayerToggle
				label="drawnPlan.layerRooms"
				swatch="drawn-plan-swatch-rooms"
				count={props.counts.rooms}
				shown={layerVisible('rooms')}
				on_toggle={() => toggleLayer('rooms')}
			/>
			<LayerToggle
				label="drawnPlan.layerDesks"
				swatch="drawn-plan-swatch-desks"
				count={props.counts.desks}
				shown={layerVisible('desks')}
				on_toggle={() => toggleLayer('desks')}
			/>
			<LayerToggle
				label="drawnPlan.layerNetwork"
				swatch="drawn-plan-swatch-network"
				count={props.counts.network}
				shown={layerVisible('network')}
				on_toggle={() => toggleLayer('network')}
			/>
			<LayerToggle
				label="drawnPlan.layerLabels"
				swatch="drawn-plan-swatch-labels"
				count={props.counts.labels}
				shown={layerVisible('labels')}
				on_toggle={() => toggleLayer('labels')}
			/>
			<Show when={props.reference}>
				<LayerToggle
					label="drawnPlan.reference"
					swatch="drawn-plan-swatch-reference"
					shown={referenceVisible()}
					on_toggle={toggleReferenceVisible}
				/>
			</Show>
			<Show when={props.stack.floors().length > 0}>
				<LayerToggle
					label="drawnPlan.layerFloorAbove"
					swatch="drawn-plan-swatch-above"
					shown={aboveVisible()}
					disabled={props.underlay_disabled}
					on_toggle={() => setAboveVisible(!aboveVisible())}
				/>
				<LayerToggle
					label="drawnPlan.layerFloorBelow"
					swatch="drawn-plan-swatch-underlay"
					shown={underlayVisible()}
					disabled={props.underlay_disabled}
					on_toggle={() => setUnderlayVisible(!underlayVisible())}
				/>
			</Show>
		</div>
	)
}

/** Plan or 3D, and the layers (the floors beneath and above in 2D only). */
export function ViewPanel(props: {
	stack: FloorStack
	shown3d: boolean
	on_mode: (shown3d: boolean) => void
	counts: LayerCounts
	/** Whether the plan has a reference image. */
	reference: boolean
}): JSX.Element {
	return (
		<section class="drawn-plan-panel" aria-label={t('drawnPlan.view')}>
			<header class="drawn-plan-panel-head">
				<h3>{t('drawnPlan.view')}</h3>
			</header>
			<SegmentedControl
				class="drawn-plan-view-modes"
				layout="grid"
				name="drawn-plan-view-mode"
				ariaLabel={t('drawnPlan.view')}
				options={[
					{ value: '2d', label: t('drawnPlan.modePlan'), icon: IconSquare },
					{ value: '3d', label: t('drawnPlan.view3d'), icon: IconCube },
				]}
				value={props.shown3d ? '3d' : '2d'}
				onChange={(mode: string) => props.on_mode(mode === '3d')}
			/>
			<LayerList
				stack={props.stack}
				counts={props.counts}
				reference={props.reference}
				underlay_disabled={props.shown3d}
			/>
		</section>
	)
}
