/**
 * Floor plan button of a location tree row (site and location pages) or a
 * tenant's site line: the own
 * floor plan, else the plan it is drawn on as a room or desk (focused on
 * it), else for `offer` a button that draws its own.
 */
import { IconMap, IconPlus } from '@tabler/icons-solidjs'
import { type JSX, Show } from 'solid-js'
import { t, tp } from '../i18n'
import { type FloorplanFocus, floorplanHref } from '../lib/floorplan_link'

/** Top storey first, locations without one last, then by name. */
export const storeyTopDown = (
	a: { level: number | null; name: string },
	b: { level: number | null; name: string },
): number =>
	(b.level ?? -Infinity) - (a.level ?? -Infinity) ||
	a.name.localeCompare(b.name, undefined, { numeric: true })

/** Indent of a tree row (`.location-tree`). */
export const treeIndent = (depth: number): JSX.CSSProperties => ({ '--tree-depth': depth })

export function PlanButton(props: {
	plan: { id: number } | null | undefined
	/** Plan the row is drawn on, for a row without its own. */
	linked?: { id: number; owner_name: string } | null
	/** Focus of the `linked` plan link. */
	focus?: FloorplanFocus
	/** Offer to draw the row's own plan; needs `onCreate`. */
	offer?: boolean
	pending?: boolean
	onCreate?: () => void
}): JSX.Element {
	const create = (): JSX.Element => (
		<Show when={props.offer && props.onCreate}>
			<button
				type="button"
				class="plan-button plan-button-create"
				title={t('drawnPlan.create')}
				aria-label={t('drawnPlan.create')}
				disabled={props.pending}
				onClick={(): void => props.onCreate?.()}
			>
				<IconPlus size={14} aria-hidden="true" />
			</button>
		</Show>
	)
	return (
		<Show
			when={props.plan}
			fallback={
				<Show when={props.linked} fallback={create()}>
					{(linked: () => { id: number; owner_name: string }) => (
						<a
							href={floorplanHref(linked().id, props.focus)}
							class="plan-button"
							title={t('floorplan.onPlanOfName', { name: linked().owner_name })}
						>
							<IconMap size={14} aria-hidden="true" />
							{linked().owner_name}
						</a>
					)}
				</Show>
			}
		>
			{(plan: () => { id: number }) => (
				<a href={floorplanHref(plan().id)} class="plan-button" title={t('drawnPlan.open')}>
					<IconMap size={14} aria-hidden="true" />
					{tp('entity.floorplan', 1)}
				</a>
			)}
		</Show>
	)
}
