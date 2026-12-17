/**
 * Moves a floor plan to another site or location of its tenant: one without
 * a plan, and no room or desk (those are drawn on their floor's plan). The
 * server checks that the plan's markers and links lie within the target.
 */
import { IconArrowsExchange } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { locationHasFloorplan } from 'shared/src/schemas'
import { createEffect, createSignal, type JSX } from 'solid-js'
import {
	type DrawingOwner,
	type FloorplanDrawingJson,
	move_drawing,
} from '../api/floorplan_drawings'
import { fetch_location, fetch_locations, fetch_site, fetch_sites } from '../api/tenancy'
import { t, tp } from '../i18n'
import { createRecord, createRowsFor, useAction } from '../lib/resource'
import { parseId } from '../lib/router'
import { locationOptions } from '../pages/locations/options'
import { InlineError } from './feedback'
import { Hint, row_options, SelectField } from './form'
import type { RowMenuAction } from './list_page'
import { Modal } from './modal'

/** ⋯ menu item that opens the {@link MovePlanDialog}. */
export function movePlanAction(onSelect: () => void): RowMenuAction {
	return { label: t('drawnPlan.move'), icon: IconArrowsExchange, onSelect }
}

const fetchTenantSites = (tenant: number): ReturnType<typeof fetch_sites> => fetch_sites({ tenant })
const fetchPlannedSites = (tenant: number): ReturnType<typeof fetch_sites> =>
	fetch_sites({ tenant, has_floorplan: true })
const fetchSiteLocations = (site: number): ReturnType<typeof fetch_locations> =>
	fetch_locations({ site: [site] })
const fetchPlannedLocations = (site: number): ReturnType<typeof fetch_locations> =>
	fetch_locations({ site: [site], has_floorplan: true })

export function MovePlanDialog(props: {
	drawing: FloorplanDrawingJson
	title: string
	on_moved: (drawing: FloorplanDrawingJson) => void
	on_close: () => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [siteId, setSiteId] = createSignal(
		props.drawing.site_id === null ? '' : String(props.drawing.site_id),
	)
	const [locationId, setLocationId] = createSignal('')
	const [owner] = createRecord(() => props.drawing.location_id, fetch_location, setError)
	// A location's plan starts on that location's site.
	createEffect(() => {
		const loaded = owner()
		if (loaded && siteId() === '') {
			setSiteId(String(loaded.site_id))
		}
	})
	// Targets: the sites of the plan's tenant.
	const [home] = createRecord(
		() => props.drawing.site_id ?? owner()?.site_id,
		fetch_site,
		setError,
	)
	const tenant = (): number | undefined => home()?.tenant_id
	const [sites] = createRowsFor(tenant, fetchTenantSites, setError)
	const [plannedSites] = createRowsFor(tenant, fetchPlannedSites, setError)
	const [locations] = createRowsFor(() => parseId(siteId()), fetchSiteLocations, setError)
	const [plannedLocations] = createRowsFor(
		() => parseId(siteId()),
		fetchPlannedLocations,
		setError,
	)
	const save = useAction(setError)

	const siteFree = (): boolean => {
		const site = parseId(siteId())
		return site !== null && !(plannedSites() ?? []).some((row) => row.id === site)
	}
	const options = (): ReturnType<typeof locationOptions> => {
		const rows = locations() ?? []
		const planned = new Set((plannedLocations() ?? []).map((row) => row.id))
		const allowed = new Set(
			rows
				.filter((row) => locationHasFloorplan(row.type) && !planned.has(row.id))
				.map((row) => row.id),
		)
		// Paths come from all rows, so a left-out parent still names its children.
		return locationOptions(rows).filter((option) => allowed.has(Number(option.value)))
	}
	const target = (): DrawingOwner | null => {
		const location = parseId(locationId())
		if (location !== null) {
			return { location }
		}
		const site = parseId(siteId())
		return site !== null && siteFree() ? { site } : null
	}

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const to = target()
		if (to === null) {
			return
		}
		let moved: FloorplanDrawingJson | undefined
		await save.run(async () => {
			const res = await move_drawing(props.drawing.id, to)
			moved = Result.isOk(res) ? res.value : undefined
			return res
		})
		if (moved) {
			props.on_moved(moved)
		}
	}

	return (
		<Modal title={t('drawnPlan.moveTitle', { name: props.title })} on_close={props.on_close}>
			<form class="form-stacked" onSubmit={handleSave}>
				<SelectField
					id="move-plan-site"
					label={tp('entity.site', 1)}
					required
					value={siteId()}
					onChange={(value: string) => {
						setSiteId(value)
						setLocationId('')
					}}
					options={row_options(sites() ?? [])}
					emptyLabel={t('common.selectPlaceholder')}
				/>
				<SelectField
					id="move-plan-location"
					label={tp('entity.location', 1)}
					value={locationId()}
					onChange={setLocationId}
					options={options()}
					emptyLabel={
						siteFree() ? t('drawnPlan.moveSiteItself') : t('common.selectPlaceholder')
					}
					hint={<Hint>{t('drawnPlan.moveHint')}</Hint>}
				/>
				<div class="modal-actions">
					<button type="submit" disabled={target() === null || save.pending()}>
						{t('drawnPlan.move')}
					</button>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
