/**
 * Type of a location, with the storey of a floor inline: the storey places
 * the floor in its building (the parent location, or the site for a
 * top-level floor), ordering the floors and stacking their floor plans.
 */

import { Combobox } from '@serkonda7/solid-components'
import { MAX_FLOOR_LEVEL, MIN_FLOOR_LEVEL } from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import { type JSX, Show } from 'solid-js'
import type { LocationType } from '../../api/tenancy'
import { Field } from '../../components/form'
import { t } from '../../i18n'
import { locationTypeOptions } from '../../i18n/labels'

/** Only floors have a storey. */
export function canHaveStorey(type: LocationType): boolean {
	return type === 'floor'
}

/** The storey to save: none when the field is empty or the location is no floor. */
export function storeyValue(raw: string, type: LocationType): number | null {
	return raw.trim() === '' || !canHaveStorey(type) ? null : Number(raw)
}

/** Type select; for a floor, its storey input sits beside it. */
export function LocationTypeField(props: {
	/** Id prefix: `<prefix>-type` and `<prefix>-storey`. */
	prefix: string
	type: LocationType
	onType: (value: LocationType) => void
	storey: string
	onStorey: (value: string) => void
}): JSX.Element {
	return (
		<Field label={t('common.type')} for={`${props.prefix}-type`} required>
			<div class="field-inline">
				<Combobox
					id={`${props.prefix}-type`}
					value={props.type}
					onChange={(value: string): void => props.onType(value as LocationType)}
					options={locationTypeOptions()}
					required
					searchLabel={t('common.search')}
					noMatchesLabel={t('common.noMatchingObjects')}
				/>
				<Show when={canHaveStorey(props.type)}>
					<label for={`${props.prefix}-storey`}>{t('location.storeyNr')}</label>
					<input
						id={`${props.prefix}-storey`}
						class="field-inline-number"
						type="number"
						min={MIN_FLOOR_LEVEL}
						max={MAX_FLOOR_LEVEL}
						step={1}
						value={props.storey}
						onInput={(e: InputEventAndTarget) => props.onStorey(e.currentTarget.value)}
					/>
				</Show>
			</div>
		</Field>
	)
}
