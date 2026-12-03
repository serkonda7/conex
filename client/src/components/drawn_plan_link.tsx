/**
 * Detail-grid row of a site's or location's floor plan: a link to it,
 * or for an editor without one a button that creates it and opens the
 * editor; and the list column linking it. Kept apart from `drawn_plan.tsx`,
 * so owner pages and lists do not load the editor.
 */
import { IconMap } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { type JSX, Show } from 'solid-js'
import { create_drawing, type DrawingOwner, fetch_drawing_ref } from '../api/floorplan_drawings'
import { t, tp } from '../i18n'
import { floorplanHref } from '../lib/floorplan_link'
import { createRecord, type ErrorSink, useAction } from '../lib/resource'
import { navigate } from '../lib/router'
import { can } from '../lib/session'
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

/**
 * `creatable: false` (rooms, desks) offers no create button; an existing
 * plan is still linked.
 */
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

export function DrawnPlanLink(props: {
	owner: DrawingOwner
	onError: ErrorSink
	creatable?: boolean
}): JSX.Element {
	const [ref] = createRecord(() => props.owner, fetch_drawing_ref, props.onError)
	const create = useCreateDrawing(props.onError)
	return (
		<Show when={!ref.loading && (ref() || (can('edit') && props.creatable !== false))}>
			<dt>{t('entity.floorplan.one')}</dt>
			<dd>
				<Show
					when={ref()}
					fallback={
						<button
							type="button"
							class="floorplan-link-button"
							disabled={create.pending()}
							onClick={() => void create.run(props.owner)}
						>
							{create.pending() ? t('drawnPlan.creating') : t('drawnPlan.create')}
						</button>
					}
				>
					{(found: () => { id: number }) => (
						<a href={floorplanHref(found().id)}>{t('drawnPlan.open')}</a>
					)}
				</Show>
			</dd>
		</Show>
	)
}
