import { type JSX, Show } from 'solid-js'
import type { LocationListRow } from '../api/tenancy'
import { locationTypeIcon } from '../lib/icons'
import { IconLabel } from './icon_label'

/** A location name with its type icon, linked unless it is the current one. */
export function LocationName(props: {
	location: Pick<LocationListRow, 'id' | 'name' | 'type'>
	current?: boolean
}): JSX.Element {
	return (
		<IconLabel icon={locationTypeIcon(props.location.type)}>
			<Show
				when={!props.current}
				fallback={<strong aria-current="page">{props.location.name}</strong>}
			>
				<a href={`/locations/${props.location.id}`}>{props.location.name}</a>
			</Show>
		</IconLabel>
	)
}
