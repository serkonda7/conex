/**
 * Floor plan card of a location's page, linking to the plan: its own plan as
 * a whole, else the plan it is drawn on as a room or desk, cropped to it and
 * highlighted. Renders nothing without a plan.
 */
import type { FloorplanView } from 'shared/src/documents'
import { createMemo, For, type JSX, Show } from 'solid-js'
import {
	type FloorplanDrawingJson,
	type FloorplanDrawingPlacementJson,
	type FloorplanRoom,
	fetch_drawing,
	fetch_drawing_ref,
	fetch_floorplan_links,
} from '../api/floorplan_drawings'
import { t, tp } from '../i18n'
import { floorplanHref } from '../lib/floorplan_link'
import { createRecord, createRowsFor, type ErrorSink } from '../lib/resource'
import {
	DESK_GROUP_DESKS,
	deskGroupCorners,
	deskGroupDesk,
	deskOutline,
	type Point,
	partitionOutline,
	pillarOutline,
	polygonCenter,
	stairPath,
} from './drawn_plan_geometry'
import { locationNames, percentOf, referenceOpacity, referenceVisible } from './drawn_plan_stage'
import { StaticPlan } from './drawn_plan_static'
import { Loading } from './feedback'
import { MarkerGlyph, markerClasses } from './plan_markers'

/** Width / height of the card, as in `.plan-preview-figure`. */
const ASPECT = 16 / 9

/** Space around a whole plan, and least space around a room or desk, cm. */
const PLAN_MARGIN = 50
const FOCUS_MARGIN = 150

/** Space around a room or desk as a share of its longer side. */
const FOCUS_MARGIN_SHARE = 0.3

/** Rooms narrower than this share of the card stay unlabelled. */
const MIN_LABEL_SHARE = 0.08

/** Outlines of the rooms and desks linked to the location, by layer key. */
function locationOutlines(drawing: FloorplanDrawingJson, locationId: number): Map<string, Point[]> {
	const outlines = new Map<string, Point[]>()
	drawing.rooms.forEach((room, i: number) => {
		if (room.location_id === locationId) {
			outlines.set(`room:${i}`, room.points)
		}
	})
	drawing.desks.forEach((desk, i: number) => {
		if (desk.location_id === locationId) {
			outlines.set(`desk:${i}`, deskOutline(desk))
		}
	})
	drawing.desk_groups.forEach((group, i: number) => {
		for (const index of DESK_GROUP_DESKS) {
			if (group.location_ids[index] === locationId) {
				outlines.set(`group:${i}:${index}`, deskGroupDesk(group, index))
			}
		}
	})
	return outlines
}

/** Points around everything drawn; the reference image's corners, else the sheet's, without any. */
function planPoints(drawing: FloorplanDrawingJson): Point[] {
	const drawn: Point[] = [
		...drawing.walls.flatMap((wall) => [wall.a, wall.b]),
		...drawing.rooms.flatMap((room) => room.points),
		...drawing.stairs.flatMap(stairPath),
		...drawing.desks.flatMap(deskOutline),
		...drawing.desk_groups.flatMap(deskGroupCorners),
		...drawing.trays.flatMap((tray) => [tray.a, tray.b]),
		...drawing.partitions.flatMap(partitionOutline),
		...drawing.pillars.flatMap(pillarOutline),
	]
	if (drawn.length > 0) {
		return drawn
	}
	const reference = drawing.reference
	if (reference) {
		const { width_px, height_px } = reference.attachment
		return [
			[reference.x, reference.y],
			[reference.x + reference.width, reference.y + (reference.width * height_px) / width_px],
		]
	}
	return [
		[0, 0],
		[drawing.width, drawing.height],
	]
}

/** The box around `points` with `margin`, widened to the card's aspect ratio. */
function viewAround(points: Point[], margin: (longer: number) => number): FloorplanView {
	const xs = points.map((point: Point) => point[0])
	const ys = points.map((point: Point) => point[1])
	const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
	const [y0, y1] = [Math.min(...ys), Math.max(...ys)]
	const space = 2 * margin(Math.max(x1 - x0, y1 - y0))
	const width = Math.max(x1 - x0 + space, (y1 - y0 + space) * ASPECT)
	const height = width / ASPECT
	return { x: (x0 + x1 - width) / 2, y: (y0 + y1 - height) / 2, width, height }
}

function PreviewFigure(props: {
	drawing: FloorplanDrawingJson
	/** The location to crop to; the whole plan without. */
	location: number | null
}): JSX.Element {
	const outlines = createMemo(() =>
		props.location === null
			? new Map<string, Point[]>()
			: locationOutlines(props.drawing, props.location),
	)
	const selected = createMemo(() => new Set(outlines().keys()))
	const view = createMemo((): FloorplanView => {
		const focused = [...outlines().values()].flat()
		return focused.length > 0
			? viewAround(focused, (longer: number) =>
					Math.max(FOCUS_MARGIN, longer * FOCUS_MARGIN_SHARE),
				)
			: viewAround(planPoints(props.drawing), () => PLAN_MARGIN)
	})
	const inView = (x: number, y: number): boolean =>
		x >= view().x &&
		x <= view().x + view().width &&
		y >= view().y &&
		y <= view().y + view().height
	const at = (x: number, y: number): { left: string; top: string } => ({
		left: percentOf(x - view().x, view().width),
		top: percentOf(y - view().y, view().height),
	})
	/** Names of the rooms wide enough for one, each cut off at its room's width. */
	const labels = createMemo(() => {
		const names = locationNames(props.drawing.linked_locations)
		return props.drawing.rooms.flatMap((room: FloorplanRoom) => {
			const text = room.location_id === undefined ? undefined : names.get(room.location_id)
			const xs = room.points.map((point: Point) => point[0])
			const width = Math.max(...xs) - Math.min(...xs)
			const center = polygonCenter(room.points)
			return text && width / view().width >= MIN_LABEL_SHARE && inView(...center)
				? [{ text, center, width }]
				: []
		})
	})
	/** Markers only around a room or desk: a whole floor's would hide the plan. */
	const markers = (): FloorplanDrawingPlacementJson[] =>
		selected().size > 0 ? props.drawing.placements.filter((p) => inView(p.x, p.y)) : []
	return (
		<>
			<StaticPlan
				drawing={props.drawing}
				view={view()}
				reference_opacity={referenceVisible() ? referenceOpacity() : 0}
				selected={selected()}
			/>
			<For each={markers()}>
				{(placement: FloorplanDrawingPlacementJson) => (
					<span
						class="floorplan-marker"
						classList={markerClasses(placement)}
						style={at(placement.x, placement.y)}
					>
						<MarkerGlyph placement={placement} size={12} />
					</span>
				)}
			</For>
			<For each={labels()}>
				{(label: { text: string; center: Point; width: number }) => (
					<span
						class="plan-preview-label"
						style={{
							...at(...label.center),
							'max-width': percentOf(label.width, view().width),
						}}
					>
						{label.text}
					</span>
				)}
			</For>
		</>
	)
}

export function LocationPlanPreview(props: { location: number; onError: ErrorSink }): JSX.Element {
	const owner = (): { location: number } => ({ location: props.location })
	const [own] = createRecord(owner, fetch_drawing_ref, props.onError)
	const [links] = createRowsFor(owner, fetch_floorplan_links, props.onError)
	/** The plan shown; `on` names the owner of a plan the location is only drawn on. */
	const plan = createMemo((): { id: number; on: string | null } | null => {
		if (own.loading || links.loading) {
			return null
		}
		const ownPlan = own()
		if (ownPlan) {
			return { id: ownPlan.id, on: null }
		}
		const link = links()?.[0]
		return link ? { id: link.drawing_id, on: link.owner_name } : null
	})
	const [drawing] = createRecord(() => plan()?.id, fetch_drawing, props.onError)
	return (
		<Show when={plan()}>
			{(shown: () => { id: number; on: string | null }) => {
				const caption = (): string => {
					const name = shown().on
					return name === null
						? t('drawnPlan.open')
						: t('floorplan.onPlanOfName', { name })
				}
				return (
					<section class="plan-preview" aria-labelledby="location-plan">
						<div class="section-header">
							<h3 id="location-plan">{tp('entity.floorplan', 1)}</h3>
						</div>
						<a
							class="plan-preview-card"
							href={floorplanHref(
								shown().id,
								shown().on === null ? undefined : owner(),
							)}
						>
							<span class="plan-preview-figure" aria-hidden="true">
								<Show
									when={drawing()}
									fallback={
										<Show when={drawing.loading}>
											<Loading message={t('drawnPlan.loading')} />
										</Show>
									}
								>
									{(loaded: () => FloorplanDrawingJson) => (
										<PreviewFigure
											drawing={loaded()}
											location={shown().on === null ? null : props.location}
										/>
									)}
								</Show>
							</span>
							<span class="plan-preview-caption">{caption()}</span>
						</a>
					</section>
				)
			}}
		</Show>
	)
}
