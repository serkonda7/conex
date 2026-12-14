import { Result } from 'better-result'
import { EXTERNAL_PUSH_FIELDS } from 'shared/src/schemas'
import type { IntegrationSecrets } from '../secrets'
import type { IntegrationConfig, IntegrationProvider, ProviderDefinition } from '../types'
import type { TanssCredentials } from './client'
import { TanssProvider } from './provider'

/** Login credentials of the TANSS user API plus the ERP token. */
export function tanssCredentials(
	config: IntegrationConfig,
	secrets: IntegrationSecrets<'tanss'>,
): Result<TanssCredentials, Error> {
	if (config.base_url === null || config.username === null) {
		return Result.err(new Error('TANSS server URL and username are required'))
	}
	return Result.ok({ base_url: config.base_url, username: config.username, ...secrets })
}

/** TANSS page a device's QR code label opens, by the device ID (inventory number). */
export function tanssLabelUrl(baseUrl: string, deviceId: string): string {
	return `${baseUrl}/?p=pc&id=${encodeURIComponent(deviceId)}`
}

export const tanssDefinition: ProviderDefinition<'tanss'> = {
	id: 'tanss',
	capabilities: {
		employees: true,
		devices: true,
		tickets: true,
		push: true,
		device_push: EXTERNAL_PUSH_FIELDS,
		device_pull: [],
		create_device: true,
		create_employee: true,
		periphery_roles: true,
		customer_numbers: true,
		link_level: 'tenant',
	},
	incremental: true,
	secretLabels: { password: 'Password', erp_token: 'ERP API token' },
	// `initFirma` switches the company selected in the user's TANSS session.
	tenantUrl(baseUrl: string, externalTenantId: string): string {
		return `${baseUrl}/index.php?section=internFirma&initFirma=1&neueFirma=${encodeURIComponent(externalTenantId)}`
	},
	// PCs and peripheries have their own id spaces and pages.
	deviceUrl(baseUrl: string, externalId: string): string | null {
		const [kind, id] = externalId.split(':', 2)
		if (id === undefined) {
			return null
		}
		const page =
			kind === 'pc'
				? 'section=garantie&sub=view'
				: kind === 'periphery'
					? 'section=geraete&sub=show'
					: null
		return page === null ? null : `${baseUrl}/index.php?${page}&id=${encodeURIComponent(id)}`
	},
	employeeUrl(baseUrl: string, externalId: string): string {
		return `${baseUrl}/index.php?section=stammdaten&sub=mitarbeiter_show&maID=${encodeURIComponent(externalId)}`
	},
	build(
		config: IntegrationConfig,
		secrets: IntegrationSecrets<'tanss'>,
	): Result<IntegrationProvider, Error> {
		return tanssCredentials(config, secrets).map(
			(creds): IntegrationProvider => new TanssProvider(creds),
		)
	},
}
