import type { DocumentText } from 'shared/src/documents'
import { t } from '../../i18n'
import {
	billingLineLabel,
	changeActionLabel,
	changeObjectLabel,
	deviceRoleLabel,
	deviceStatusLabel,
	holidayRegionLabel,
	locationTypeLabel,
	providerLabel,
} from '../../i18n/labels'

const ENUM_LABELS: Record<
	Extract<DocumentText, { label: string }>['label'],
	(value: string) => string
> = {
	location_type: locationTypeLabel,
	device_status: deviceStatusLabel,
	change_action: changeActionLabel,
	change_object: changeObjectLabel,
	integration_provider: providerLabel,
	holiday_region: holidayRegionLabel,
}

/** Data verbatim, message keys and enum values translated. */
export function documentText(value: DocumentText): string {
	if (typeof value === 'string') {
		return value
	}
	if ('key' in value) {
		return t(value.key, value.params)
	}
	if ('billing_line' in value) {
		return billingLineLabel({ metric: value.billing_line, name: value.name })
	}
	if ('role' in value) {
		return deviceRoleLabel({ name: value.role, key: value.role_key })
	}
	return ENUM_LABELS[value.label](value.value)
}
