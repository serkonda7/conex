/** Floor plan links and creation without loading the editor. */
import { IconMap } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { type JSX, Show } from 'solid-js'
import { create_drawing, type DrawingOwner } from '../api/floorplan_drawings'
import { t, tp } from '../i18n'
import { floorplanHref } from '../lib/floorplan_link'
import { type ErrorSink, useAction } from '../lib/resource'
import { navigate } from '../lib/router'
import type { DataTableColumn } from './data_table'

/**
 * List column linking a site's or location's own floor plan; without one,
 * `linked` names a plan the row is drawn on as a room or desk (focused on
 * it), else a dash.
 */
export function floorplanColumn<Row extends { id: number; floorplan_id: number | null }>(
	linked?: (row: Row) => { id: number; owner_name: string } | null,
): DataTableColumn<Row> {
	return {
		key: 'floorplan',
		label: tp('entity.floorplan', 1),
		getValue: (row: Row): JSX.Element => (
			<Show
				when={row.floorplan_id}
				fallback={
					<Show when={linked?.(row)} fallback="—">
						{(plan: () => { id: number; owner_name: string }) => (
							<a href={floorplanHref(plan().id, { location: row.id })}>
								{plan().owner_name}
							</a>
						)}
					</Show>
				}
			>
				{(id: () => number) => (
					<a
						href={floorplanHref(id())}
						title={t('drawnPlan.open')}
						aria-label={t('drawnPlan.open')}
					>
						<IconMap size={16} aria-hidden="true" />
					</a>
				)}
			</Show>
		),
	}
}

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
