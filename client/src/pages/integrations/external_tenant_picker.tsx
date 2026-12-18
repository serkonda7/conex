import type { JSX } from 'solid-js'
import {
	type ExternalTenantListItem,
	fetch_external_tenants,
	type IntegrationProvider,
} from '../../api/integrations'
import { ObjectSelector } from '../../components/object_selector'
import { t } from '../../i18n'
import { externalTenantLabel, providerLabel } from '../../i18n/labels'

function label(item: ExternalTenantListItem): string {
	const parts = [item.name]
	if (item.display_id !== null) {
		parts.push(`(${item.display_id})`)
	}
	if (!item.active) {
		parts.push(`· ${t('integration.inactive')}`)
	}
	if (item.linked_entity_id !== null) {
		parts.push(`· ${t('integration.alreadyLinked')}`)
	}
	return parts.join(' ')
}

/**
 * Searchable picker over the synced external tenants (TANSS companies incl.
 * branches). Picking a company already linked elsewhere moves the link.
 */
export function ExternalTenantPicker(props: {
	provider: IntegrationProvider
	/** The provider's external tenants have customer numbers to search by. */
	customer_numbers: boolean
	on_select: (item: ExternalTenantListItem) => void
	on_close: () => void
}): JSX.Element {
	return (
		<ObjectSelector
			label={t('integration.pickTenant', {
				provider: providerLabel(props.provider),
				tenant: externalTenantLabel(props.provider),
			})}
			placeholder={
				props.customer_numbers
					? t('integration.searchTenants')
					: t('integration.searchTenantNames')
			}
			load={async (search: string) =>
				(await fetch_external_tenants(props.provider, search)).map((items) => ({ items }))
			}
			get_label={label}
			get_detail={(item: ExternalTenantListItem) =>
				/^\d+$/.test(item.external_id) ? `#${item.external_id}` : undefined
			}
			on_select={props.on_select}
			on_close={props.on_close}
		/>
	)
}
