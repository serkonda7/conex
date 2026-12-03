import { Combobox } from '@serkonda7/solid-components'
import type { InputEventAndTarget } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { Field } from '../../components/form'
import { t } from '../../i18n'
import { faceOptions } from '../../i18n/labels'

/**
 * Face and U position of a rack mount on one row; the rack itself is part of
 * the placement picker. Ids are `<idPrefix>-face` and `-position`.
 */
export function RackMountField(props: {
	idPrefix: string
	face: string
	positionU: string
	onFaceChange: (value: string) => void
	onPositionInput: (value: string) => void
	faceEmptyLabel: string
	/** Disables face and position. */
	mountDisabled?: boolean
	hint?: JSX.Element
}): JSX.Element {
	return (
		<Field
			label={t('device.rackPosition')}
			for={`${props.idPrefix}-position`}
			hint={props.hint}
		>
			<div class="rack-mount-row">
				<Combobox
					id={`${props.idPrefix}-face`}
					class="rack-mount-face"
					ariaLabel={t('shelf.face')}
					value={props.face}
					disabled={props.mountDisabled}
					onChange={props.onFaceChange}
					options={faceOptions()}
					emptyLabel={props.faceEmptyLabel}
					searchLabel={t('common.search')}
					noMatchesLabel={t('common.noMatchingObjects')}
				/>
				<input
					id={`${props.idPrefix}-position`}
					class="rack-mount-position"
					aria-label={t('common.position')}
					placeholder={t('common.position')}
					inputmode="numeric"
					value={props.positionU}
					disabled={props.mountDisabled}
					onInput={(e: InputEventAndTarget) =>
						props.onPositionInput(e.currentTarget.value)
					}
				/>
			</div>
		</Field>
	)
}
