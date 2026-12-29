/**
 * The unsaved plan, kept in the browser while it is dirty, so a crash or a
 * closed tab loses nothing. It stores the `PUT` body only; what markers and
 * the reference image show is resolved from the server on restore. Stored
 * data is untrusted: an invalid or expired draft is dropped.
 */
import { Result } from 'better-result'
import {
	defaultMarkerElevation,
	type FloorplanDrawingPut,
	FloorplanDrawingPutSchema,
} from 'shared/src/schemas'
import * as v from 'valibot'
import { fetch_attachments } from '../../api/attachments'
import {
	type FloorplanDrawingJson,
	type FloorplanDrawingPlacementJson,
	fetch_drawing_candidates,
} from '../../api/floorplan_drawings'
import { DRAFT_MAX_AGE_MS } from '../../lib/floorplan_draft'
import { readStored, readStoredJson, removeStored, writeStored } from '../../lib/storage'
import type { StageReference } from '../drawn_plan_stage'
import { candidateKey } from '../floorplan_palette'
import { type Snapshot, toPut } from './model'
import { toSnapshot } from './state'

const DraftSchema = v.object({
	version: v.literal(1),
	/** `Date.now()` of the last write. */
	saved_at: v.number(),
	/** `updated_at` of the plan the changes were made on. */
	base: v.pipe(v.number(), v.integer()),
	plan: FloorplanDrawingPutSchema,
})

export type StoredDraft = v.InferOutput<typeof DraftSchema>

export function readDraft(key: string): StoredDraft | null {
	const parsed = v.safeParse(DraftSchema, readStoredJson<unknown>(key, null))
	if (parsed.success && Date.now() - parsed.output.saved_at <= DRAFT_MAX_AGE_MS) {
		return parsed.output
	}
	removeStored(key)
	return null
}

/** False when not stored: the browser refused, or the plan would not pass the server. */
export function writeDraft(key: string, base: number, plan: FloorplanDrawingPut): boolean {
	if (!v.safeParse(FloorplanDrawingPutSchema, plan).success) {
		return false
	}
	const value = JSON.stringify({ version: 1, saved_at: Date.now(), base, plan })
	writeStored(key, value)
	return readStored(key) === value
}

type PutPlacement = StoredDraft['plan']['placements'][number]

type Target = Pick<
	FloorplanDrawingPlacementJson,
	'rack_id' | 'device_id' | 'interface_id' | 'jack_id'
>

const target = (p: PutPlacement): Target => ({
	rack_id: p.rack_id ?? null,
	device_id: p.device_id ?? null,
	interface_id: p.interface_id ?? null,
	jack_id: p.jack_id ?? null,
})

function snapshotOf(
	plan: StoredDraft['plan'],
	reference: StageReference | null,
	placements: FloorplanDrawingPlacementJson[],
): Snapshot {
	return toSnapshot({ ...plan, reference, placements })
}

/** Whether restoring `draft` would change the plan `saved` (its `toPut` as JSON). */
export function draftDiffers(draft: StoredDraft, saved: string): boolean {
	const { plan } = draft
	// Only the ids of the image and the markers reach the `PUT` body.
	const reference = plan.reference && {
		...plan.reference,
		attachment: { id: plan.reference.attachment_id } as StageReference['attachment'],
	}
	const placements = plan.placements.map(
		(p: PutPlacement) =>
			({
				...target(p),
				x: p.x,
				y: p.y,
				elevation: p.elevation,
			}) as FloorplanDrawingPlacementJson,
	)
	return JSON.stringify(toPut(snapshotOf(plan, reference, placements))) !== saved
}

export interface ResolvedDraft {
	state: Snapshot
	/** Markers whose object is gone or placed on another plan. */
	left_out: number
	reference_gone: boolean
}

/** The draft as editor state, with what has vanished since left out. */
export async function resolveDraft(
	drawing: FloorplanDrawingJson,
	draft: StoredDraft,
	freshId: () => number,
): Promise<Result<ResolvedDraft, Error>> {
	const { plan } = draft
	// Unplaced objects and those on this plan.
	const candidates = await fetch_drawing_candidates(drawing.id)
	if (Result.isError(candidates)) {
		return Result.err(candidates.error)
	}
	const available = new Map(candidates.value.map((item) => [candidateKey(item), item]))
	const current = new Map(drawing.placements.map((p) => [candidateKey(p), p]))
	const placements = plan.placements.flatMap((p: PutPlacement) => {
		const key = candidateKey(target(p))
		const item = available.get(key)
		if (!item) {
			return []
		}
		const marker: FloorplanDrawingPlacementJson = {
			id: current.get(key)?.id ?? freshId(),
			...target(p),
			port: item.port,
			name: item.name,
			status: item.status,
			role_icon: item.role_icon,
			rack_units: current.get(key)?.rack_units ?? null,
			x: p.x,
			y: p.y,
			elevation: p.elevation ?? defaultMarkerElevation(item),
		}
		return [marker]
	})

	let reference: StageReference | null = null
	if (plan.reference) {
		const id = plan.reference.attachment_id
		let attachment = drawing.reference?.attachment
		if (attachment?.id !== id) {
			const images = await fetch_attachments(
				drawing.site_id !== null
					? { site_id: drawing.site_id }
					: { location_id: drawing.location_id ?? 0 },
			)
			if (Result.isError(images)) {
				return Result.err(images.error)
			}
			attachment = images.value.find((image) => image.id === id)
		}
		reference = attachment ? { ...plan.reference, attachment } : null
	}
	return Result.ok({
		state: snapshotOf(plan, reference, placements),
		left_out: plan.placements.length - placements.length,
		reference_gone: plan.reference !== null && reference === null,
	})
}
