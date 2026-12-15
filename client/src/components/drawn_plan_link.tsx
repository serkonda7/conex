import { Result } from 'better-result'
import { create_drawing, type DrawingOwner } from '../api/floorplan_drawings'
import { floorplanHref } from '../lib/floorplan_link'
import { type ErrorSink, useAction } from '../lib/resource'
import { navigate } from '../lib/router'

/** Creates an owner's empty plan and opens it in the editor (deleted again unless saved). */
export function useCreateDrawing(onError: ErrorSink): {
	pending: () => boolean
	run: (owner: DrawingOwner) => Promise<void>
} {
	const action = useAction((message: string | null) => {
		if (message !== null) {
			onError(message)
		}
	})
	const run = async (owner: DrawingOwner): Promise<void> => {
		let id: number | undefined
		const ok = await action.run(async () => {
			const res = await create_drawing(owner)
			if (Result.isOk(res)) {
				id = res.value.id
			}
			return res
		})
		if (ok && id !== undefined) {
			navigate(`${floorplanHref(id)}?edit=1&new=1`)
		}
	}
	return { pending: action.pending, run }
}
