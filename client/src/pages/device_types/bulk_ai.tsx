import type { DeviceTypeAiUpdateJson } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { generate_device_type_update } from '../../api/templates'
import type { BulkAiKind, BulkReviewProps } from '../../components/bulk_ai'
import { t } from '../../i18n'
import { AiUpdateDialog, nothingChanges } from './ai_update_dialog'

export const deviceTypeBulkAi: BulkAiKind<DeviceTypeAiUpdateJson> = {
	generate: generate_device_type_update,
	// A refused preview needs a look too: its YAML can be fixed by hand.
	changes: (result: DeviceTypeAiUpdateJson) =>
		result.preview === null || !nothingChanges(result.preview),
	note: (result: DeviceTypeAiUpdateJson) =>
		result.preview === null ? t('bulkAi.fixYaml') : null,
	Review: (props: BulkReviewProps<DeviceTypeAiUpdateJson>): JSX.Element => (
		<AiUpdateDialog
			device_type_id={props.id}
			model={props.name}
			generated={props.result}
			on_generated={props.on_generated}
			on_conflict={props.on_conflict}
			on_applied={props.on_applied}
			on_close={props.on_close}
		/>
	),
}
