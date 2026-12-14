import type { RackElevationBlock } from 'shared/src/documents'
import type { JSX } from 'solid-js'
import { t } from '../../../i18n'
import { StaticRackElevation } from '../../racks/elevation'

/** Height in mm the unit rows of one elevation may take on a page. */
const ROWS_HEIGHT_MM = 155
const MAX_ROW_HEIGHT_MM = 4.4

export function RackElevationBlockView(props: { block: RackElevationBlock }): JSX.Element {
	const rowHeight = (): string =>
		`${Math.min(MAX_ROW_HEIGHT_MM, (props.block.max_height_mm ?? ROWS_HEIGHT_MM) / Math.max(1, props.block.elevation.height_u))}mm`
	return (
		<figure
			class="print-elevation"
			classList={{
				'print-elevation-compact': (props.block.max_height_mm ?? ROWS_HEIGHT_MM) < 100,
			}}
			aria-label={t('document.elevation', { name: props.block.name })}
		>
			<StaticRackElevation
				units={props.block.elevation.units}
				shelves={props.block.elevation.shelves}
				faces={props.block.faces}
				rowHeight={rowHeight()}
			/>
		</figure>
	)
}
