import { Combobox } from '@serkonda7/solid-components'
import { IconMapPin, IconServer } from '@tabler/icons-solidjs'
import { createMemo, type JSX, Show } from 'solid-js'
import { fetch_racks } from '../../api/racks'
import { fetch_locations, fetch_sites } from '../../api/tenancy'
import { Field, type FormOption, Hint } from '../../components/form'
import { treePaths } from '../../components/tree_name'
import { t, tp } from '../../i18n'
import { locationTypeIcon } from '../../lib/icons'
import { createRowsFor } from '../../lib/resource'

/**
 * Placement of a device (or any object that sits in a site, location or
 * rack) is one choice: a site, a location of it or a rack. The value is
 * `site:<id>`, `location:<id>` or `rack:<id>`, `''` for nowhere. The server
 * derives the rest (a rack knows its location and site, a location its site).
 */
export interface PlacementIds {
	site_id: number | null
	location_id: number | null
	rack_id: number | null
}

/** The ids to send for a placement value: only the picked level, the server derives the rest. */
export function placementIds(value: string): PlacementIds {
	const [kind, raw] = value.split(':')
	const id = raw === undefined ? null : Number(raw)
	return {
		site_id: kind === 'site' ? id : null,
		location_id: kind === 'location' ? id : null,
		rack_id: kind === 'rack' ? id : null,
	}
}

/** Placement value of the most specific thing a row is placed in. */
export function placementValue(row: {
	site_id: number | null
	location_id: number | null
	rack_id?: number | null
}): string {
	if (row.rack_id != null) {
		return `rack:${row.rack_id}`
	}
	if (row.location_id !== null) {
		return `location:${row.location_id}`
	}
	return row.site_id !== null ? `site:${row.site_id}` : ''
}

/** Rack id of a placement value, `null` for a site or location. */
export function placementRackId(value: string): number | null {
	return placementIds(value).rack_id
}

interface Entry {
	option: FormOption
	/** Names from the picked object up to its site. */
	trail: string[]
}

/**
 * Searchable site > location > rack tree of one tenant. With a single site
 * its name is left out of the other entries, since it is no choice then.
 */
export function PlacementField(props: {
	id: string
	value: string
	onChange: (value: string) => void
	/** Limits sites, locations and racks to this tenant; `null`: all. */
	tenantId: number | null
	/** Nothing loads while `false` (e.g. before the record being edited). */
	ready?: boolean
	emptyLabel: string
	disabled?: boolean
	hint?: JSX.Element
	label?: string
}): JSX.Element {
	const source = (): { tenant?: number } | null =>
		props.ready === false ? null : props.tenantId === null ? {} : { tenant: props.tenantId }
	const [sites] = createRowsFor(source, fetch_sites)
	const [locations] = createRowsFor(source, fetch_locations)
	const [racks] = createRowsFor(source, fetch_racks)

	const entries = createMemo((): Entry[] => {
		const siteRows = sites() ?? []
		const locationRows = locations() ?? []
		const rackRows = racks() ?? []
		const multiple = siteRows.length > 1
		const out: Entry[] = []
		const rackEntries = (siteId: number, locationId: number | null, trail: string[]): void => {
			for (const rack of rackRows) {
				if (rack.site_id === siteId && rack.location_id === locationId) {
					out.push({
						trail: [rack.name, ...trail],
						option: {
							value: `rack:${rack.id}`,
							label: [...trail].reverse().concat(rack.name).join(' > '),
							detail: tp('entity.rack', 1),
							icon: IconServer,
						},
					})
				}
			}
		}
		for (const site of siteRows) {
			out.push({
				trail: [site.name],
				option: {
					value: `site:${site.id}`,
					label: site.name,
					detail: tp('entity.site', 1),
					icon: IconMapPin,
				},
			})
			const own = locationRows.filter((l) => l.site_id === site.id)
			const paths = treePaths(own)
			const names = new Map(own.map((l) => [l.id, l.name]))
			const children = new Map<number | null, typeof own>()
			for (const row of own) {
				const parent =
					row.parent_id !== null && names.has(row.parent_id) ? row.parent_id : null
				children.set(parent, [...(children.get(parent) ?? []), row])
			}
			const prefix = multiple ? `${site.name} > ` : ''
			// Racks of the site itself come before its locations.
			rackEntries(site.id, null, multiple ? [site.name] : [])
			const visited = new Set<number>()
			const walk = (parent: number | null): void => {
				for (const row of children.get(parent) ?? []) {
					if (visited.has(row.id)) {
						continue
					}
					visited.add(row.id)
					const path = paths.get(row.id) ?? row.name
					const trail = [...path.split(' > ')]
						.reverse()
						.concat(multiple ? [site.name] : [])
					out.push({
						trail,
						option: {
							value: `location:${row.id}`,
							label: `${prefix}${path}`,
							detail: tp('entity.location', 1),
							icon: locationTypeIcon(row.type),
						},
					})
					rackEntries(site.id, row.id, trail)
					walk(row.id)
				}
			}
			walk(null)
		}
		return out
	})
	const options = (): FormOption[] => entries().map((entry) => entry.option)
	// Where the picked object sits, nearest first (`R1 · Room 0.12 · HQ`).
	const pickedTrail = (): string | null => {
		const entry = entries().find((e) => e.option.value === props.value)
		return entry && entry.trail.length > 1 ? entry.trail.join(' · ') : null
	}

	return (
		<Field label={props.label ?? t('device.placement')} for={props.id} hint={props.hint}>
			<Combobox
				id={props.id}
				value={props.value}
				disabled={props.disabled}
				onChange={props.onChange}
				options={options()}
				emptyLabel={props.emptyLabel}
				searchLabel={t('common.search')}
				noMatchesLabel={t('common.noMatchingObjects')}
			/>
			<Show when={pickedTrail()}>
				{(path: () => string): JSX.Element => <Hint>{path()}</Hint>}
			</Show>
		</Field>
	)
}
