import type { ManufacturerAiUpdateJson } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { generate_manufacturer_update } from '../../api/templates'
import type { BulkAiKind, BulkReviewProps } from '../../components/bulk_ai'
import { t } from '../../i18n'
import { FIELD_LABELS, ManufacturerAiUpdateDialog } from './ai_update_dialog'

export const manufacturerBulkAi: BulkAiKind<ManufacturerAiUpdateJson> = {
	generate: generate_manufacturer_update,
	changes: (result: ManufacturerAiUpdateJson) => result.changes.length > 0,
	note: (result: ManufacturerAiUpdateJson) =>
		result.skipped.length === 0
			? null
			: t('bulkAi.skipped', {
					fields: result.skipped.map((s) => t(FIELD_LABELS[s.field])).join(', '),
				}),
	Review: (props: BulkReviewProps<ManufacturerAiUpdateJson>): JSX.Element => (
		<ManufacturerAiUpdateDialog
			manufacturer_id={props.id}
			name={props.name}
			generated={props.result}
			on_generated={props.on_generated}
			on_conflict={props.on_conflict}
			on_applied={props.on_applied}
			on_close={props.on_close}
		/>
	),
}
