import { Result } from 'better-result'
import type { IntegrationSecrets } from '../secrets'
import type { IntegrationConfig, IntegrationProvider, ProviderDefinition } from '../types'
import { OctojaProvider } from './provider'

/** Octoja is read-only in this MVP: customers and their devices. */
export const octojaDefinition: ProviderDefinition<'octoja'> = {
	id: 'octoja',
	capabilities: {
		employees: false,
		devices: true,
		tickets: false,
		push: false,
		device_push: [],
		device_pull: ['name'],
		create_device: false,
		deactivate_device: false,
		create_employee: false,
		customer_numbers: true,
		link_level: 'tenant',
	},
	incremental: false,
	secretLabels: { password: 'Password' },
	tenantUrl(baseUrl: string, externalTenantId: string): string {
		return `${baseUrl}/customers/${encodeURIComponent(externalTenantId)}`
	},
	deviceUrl(baseUrl: string, externalId: string): string | null {
		const id = externalId.startsWith('asset:') ? externalId.slice('asset:'.length) : null
		return id === null ? null : `${baseUrl}/devices/${encodeURIComponent(id)}/system`
	},
	deviceRemoteUrl(baseUrl: string, externalId: string): string | null {
		const id = externalId.startsWith('asset:') ? externalId.slice('asset:'.length) : null
		return id === null
			? null
			: `${baseUrl}/devices/${encodeURIComponent(id)}/toolbox?tab=remote-desktop`
	},
	build(
		config: IntegrationConfig,
		secrets: IntegrationSecrets<'octoja'>,
	): Result<IntegrationProvider, Error> {
		if (config.base_url === null) {
			return Result.err(new Error('Octoja server URL is required'))
		}
		return Result.ok(
			new OctojaProvider({
				base_url: config.base_url,
				mail_address: config.username ?? '',
				password: secrets.password,
			}),
		)
	},
}
