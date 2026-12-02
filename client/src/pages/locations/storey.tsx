/**
 * Storey of a location in its building (the parent location, or the site
 * for a top-level floor): orders the floors and stacks their floor plans.
 */

import { MAX_FLOOR_LEVEL, MIN_FLOOR_LEVEL } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import type { LocationType } from '../../api/tenancy'
import { Hint, TextField } from '../../components/form'
import { t } from '../../i18n'

/** Only a location inside another one, or a top-level floor, has a building to stack in. */
export function canHaveStorey(parentId: string, type: LocationType): boolean {
	return parentId !== '' || type === 'floor'
}

/** The storey to save: none when the field is empty or the location cannot have one. */
export function storeyValue(raw: string, parentId: string, type: LocationType): number | null {
	return raw.trim() === '' || !canHaveStorey(parentId, type) ? null : Number(raw)
}

export function StoreyField(props: {
	id: string
	value: string
	onInput: (value: string) => void
}): JSX.Element {
	return (
		<TextField
			id={props.id}
			label={t('location.storey')}
			type="number"
			min={MIN_FLOOR_LEVEL}
			max={MAX_FLOOR_LEVEL}
			step={1}
			placeholder={t('location.notStacked')}
			value={props.value}
			onInput={props.onInput}
			hint={<Hint>{t('location.storeyHint')}</Hint>}
		/>
	)
}
