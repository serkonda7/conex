import { Result } from 'better-result'
import { MAX_DRAWING_CM } from 'shared/src/schemas'
import { type AttachmentJson, upload_attachment } from '../../api/attachments'
import {
	contentExtent,
	deskGroupCorners,
	deskOutline,
	distance,
	type Point,
	pillarOutline,
	stairPath,
} from '../drawn_plan_geometry'
import { referenceVisible, type StageReference, toggleReferenceVisible } from '../drawn_plan_stage'
import type { PlanData } from './data'
import type { EditDesk, EditDeskGroup, EditPillar, EditRoom, EditStair } from './model'
import type { ToolSession } from './session'
import type { PlanDraft } from './state'

export interface ReferenceOps {
	setSheetSide: (side: 'width' | 'height', meters: number) => void
	chooseReference: (image: AttachmentJson | null) => void
	uploadReference: (file: File) => Promise<void>
	fitSheetToImage: () => void
	saveCalibration: (centimeters: number) => void
}

export function createReferenceOps(deps: {
	draft: PlanDraft
	session: ToolSession
	data: PlanData
}): ReferenceOps {
	const {
		walls,
		partitions,
		trays,
		desks,
		stairs,
		pillars,
		deskGroups,
		rooms,
		placements,
		sheet,
		checkpoint,
		setSheet,
		setReference,
		reference,
		setError,
	} = deps.draft
	const { setTool, calibration, setAskDistance, setCalibration } = deps.session
	const { owner, refetchImages } = deps.data

	// --- sheet and reference image --------------------------------------------

	/** The smallest sheet side that still holds the drawing, cm. */
	function minSheet(): Point {
		const [x, y] = contentExtent(
			[
				...[...walls(), ...partitions(), ...trays(), ...desks()].flatMap((line) => [
					line.a,
					line.b,
				]),
				...stairs().flatMap((stair: EditStair) => stairPath(stair)),
				...pillars().flatMap((pillar: EditPillar) => pillarOutline(pillar)),
				...desks().flatMap((desk: EditDesk) => deskOutline(desk)),
				...deskGroups().flatMap((group: EditDeskGroup) => deskGroupCorners(group)),
				...rooms().flatMap((room: EditRoom) => room.points),
			],
			placements(),
		)
		return [Math.max(100, Math.ceil(x)), Math.max(100, Math.ceil(y))]
	}

	function setSheetSide(side: 'width' | 'height', meters: number): void {
		const min = minSheet()[side === 'width' ? 0 : 1]
		const value = Math.min(MAX_DRAWING_CM, Math.max(min, Math.round(meters * 100)))
		if (value !== sheet()[side]) {
			checkpoint()
			setSheet({ ...sheet(), [side]: value })
		}
	}

	function imageHeight(ref: StageReference): number {
		return (ref.width * ref.attachment.height_px) / ref.attachment.width_px
	}

	/** Uses `image` as the reference, spread over the sheet's width the first time. */
	function chooseReference(image: AttachmentJson | null): void {
		checkpoint()
		if (!image) {
			setReference(null)
			setTool('select')
			return
		}
		if (!referenceVisible()) {
			toggleReferenceVisible()
		}
		const current = reference()
		const next: StageReference = current
			? { ...current, attachment_id: image.id, attachment: image }
			: { attachment_id: image.id, attachment: image, x: 0, y: 0, width: sheet().width }
		setReference(next)
		const needed = Math.ceil(next.y + imageHeight(next))
		if (!current && needed > sheet().height) {
			setSheet({ ...sheet(), height: Math.min(MAX_DRAWING_CM, needed) })
		}
	}

	async function uploadReference(file: File): Promise<void> {
		const res = await upload_attachment(owner, file)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		await refetchImages()
		chooseReference(res.value)
	}

	/** Grows the sheet to hold the reference image (from the sheet's top left). */
	function fitSheetToImage(): void {
		const ref = reference()
		if (!ref) {
			return
		}
		const [minX, minY] = minSheet()
		const width = Math.max(minX, Math.ceil(ref.x + ref.width))
		const height = Math.max(minY, Math.ceil(ref.y + imageHeight(ref)))
		checkpoint()
		setSheet({
			width: Math.min(MAX_DRAWING_CM, width),
			height: Math.min(MAX_DRAWING_CM, height),
		})
	}

	/**
	 * Scales the reference image so the two picked points lie `centimeters`
	 * apart, around the first point. Only the image changes: the sheet, walls,
	 * doors, windows and markers stay. Where the image sticks out of the sheet
	 * it is clipped; "Fit sheet to image" grows the sheet when wanted.
	 */
	function saveCalibration(centimeters: number): void {
		const points = calibration()
		const ref = reference()
		setAskDistance(false)
		setCalibration(null)
		setTool('select')
		if (!points?.b || !ref) {
			return
		}
		const measured = distance(points.a, points.b)
		if (measured <= 0) {
			return
		}
		const factor = centimeters / measured
		const [ax, ay] = points.a
		checkpoint()
		setReference({
			...ref,
			x: ax - (ax - ref.x) * factor,
			y: ay - (ay - ref.y) * factor,
			width: ref.width * factor,
		})
	}

	return { setSheetSide, chooseReference, uploadReference, fitSheetToImage, saveCalibration }
}
