import { Result } from 'better-result'
import { type Accessor, createMemo } from 'solid-js'
import { type AttachmentJson, type AttachmentOwner, fetch_attachments } from '../../api/attachments'
import {
	type FloorplanCandidateJson,
	type FloorplanDrawingPlacementJson,
	type FloorplanLinkLocationJson,
	type FloorplanStair,
	fetch_drawing_candidates,
	fetch_drawing_locations,
} from '../../api/floorplan_drawings'
import { create_location, fetch_location, type LocationType } from '../../api/tenancy'
import { t } from '../../i18n'
import { createRowsFor, type QueryResource, useAction } from '../../lib/resource'
import type { Point } from '../drawn_plan_geometry'
import { roomAt } from '../drawn_plan_rooms'
import { arrivingStairs, createFloorDrawing, floorBelow } from '../drawn_plan_stack'
import { locationNames } from '../drawn_plan_stage'
import { candidateKey } from '../floorplan_palette'
import type { DrawnPlanEditorProps } from './model'
import type { PlanDraft } from './state'

export interface PlanData {
	owner: AttachmentOwner
	images: QueryResource<AttachmentJson[]>
	refetchImages: () => Promise<void>
	candidates: QueryResource<FloorplanCandidateJson[]>
	linkLocations: QueryResource<FloorplanLinkLocationJson[]>
	addLinkLocation: (
		name: string,
		type: LocationType,
		at: Point | null,
		link: (id: number) => void,
	) => Promise<void>
	createLocations: (
		requests: { name: string; at: Point | null }[],
		type: LocationType,
	) => Promise<number[]>
	parentAt: (at: Point | null) => number | null
	knownLocations: Accessor<Map<number, string>>
	ghostStairs: Accessor<FloorplanStair[]>
	placed: Accessor<Set<string>>
	freeCount: Accessor<number>
}

export function createPlanData(deps: { props: DrawnPlanEditorProps; draft: PlanDraft }): PlanData {
	const { props } = deps
	const { setError, rooms, level, sheetOffset, sheet, stairs, placements } = deps.draft

	const owner: AttachmentOwner =
		props.drawing.site_id !== null
			? { site_id: props.drawing.site_id }
			: { location_id: props.drawing.location_id ?? 0 }
	const [images, { refetch: refetchImages }] = createRowsFor(
		() => owner,
		fetch_attachments,
		setError,
	)
	const [candidates] = createRowsFor(() => props.drawing.id, fetch_drawing_candidates, setError)
	const [linkLocations, { refetch: refetchLinkLocations }] = createRowsFor(
		() => props.drawing.id,
		fetch_drawing_locations,
		setError,
	)
	const createAction = useAction(setError)

	/**
	 * Creates a `type` location per request and lists them in the pickers; the
	 * ids come in order and end before the first one that failed. Each goes
	 * under the linked room at `at`, else under the plan's location (top level
	 * on a site's plan). The locations exist right away; Cancel only drops links.
	 */
	async function createLocations(
		requests: { name: string; at: Point | null }[],
		type: LocationType,
	): Promise<number[]> {
		const created: number[] = []
		if (requests.length === 0) {
			return created
		}
		await createAction.run(async () => {
			const site =
				props.drawing.site_id === null
					? (await fetch_location(props.drawing.location_id ?? 0)).map(
							(row) => row.site_id,
						)
					: Result.ok(props.drawing.site_id)
			if (Result.isError(site)) {
				return site
			}
			for (const { name, at } of requests) {
				const res = await create_location({
					name,
					type,
					site_id: site.value,
					parent_id: parentAt(at),
				})
				if (Result.isError(res)) {
					return res
				}
				created.push(res.value.id)
			}
			return Result.ok()
		})
		// Also after a failure: a lost response may still have created one.
		await refetchLinkLocations()
		return created
	}

	/** Where a location created at `at` goes. */
	function parentAt(at: Point | null): number | null {
		const room = at === null ? undefined : roomAt(at, rooms())
		return room?.location_id ?? props.drawing.location_id
	}

	/** Creates a location named `name` for a picker and hands its id to `link`. */
	async function addLinkLocation(
		name: string,
		type: LocationType,
		at: Point | null,
		link: (id: number) => void,
	): Promise<void> {
		if (name === '') {
			setError(t('drawnPlan.createNeedsName'))
			return
		}
		const [created] = await createLocations([{ name, at }], type)
		if (created !== undefined) {
			link(created)
		}
	}

	/** Names of every location a desk, desk group, room or tray may show: those linked on load, then the candidates. */
	const knownLocations = createMemo(() =>
		locationNames([...props.drawing.linked_locations, ...(linkLocations() ?? [])]),
	)

	/** The nearest floor below at the draft's storey, whose stairs arrive here. */
	const below = createMemo(() => floorBelow(props.stack.floors(), level()))
	const [belowDrawing] = createFloorDrawing(() => below()?.id, setError)
	const ghostStairs = createMemo((): FloorplanStair[] => {
		const plan = below() ? belowDrawing() : null
		return plan ? arrivingStairs(plan, sheetOffset(), sheet(), stairs()) : []
	})

	const placed = createMemo(
		() => new Set(placements().map((p: FloorplanDrawingPlacementJson) => candidateKey(p))),
	)

	/** Candidates not yet on the draft, for the Network mode's count. */
	const freeCount = createMemo(
		() =>
			(candidates() ?? []).filter(
				(item: FloorplanCandidateJson) => !placed().has(candidateKey(item)),
			).length,
	)

	return {
		owner,
		images,
		refetchImages,
		candidates,
		linkLocations,
		addLinkLocation,
		createLocations,
		parentAt,
		knownLocations,
		ghostStairs,
		placed,
		freeCount,
	}
}
