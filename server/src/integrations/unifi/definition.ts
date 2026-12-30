import { Result } from 'better-result'
import type { IntegrationSecrets } from '../secrets'
import type {
	ExternalTenant,
	IntegrationConfig,
	IntegrationProvider,
	ProviderDefinition,
} from '../types'
import { UnifiProvider } from './provider'

/** UniFi Site Manager: one console per conex site, devices only. */
export const unifiDefinition: ProviderDefinition<'unifi'> = {
	id: 'unifi',
	capabilities: {
		employees: false,
		devices: true,
		tickets: false,
		push: false,
		device_push: ['name'],
		device_pull: ['serial'],
		create_device: false,
		deactivate_device: false,
		create_employee: false,
		customer_numbers: false,
		link_level: 'site',
	},
	incremental: false,
	secretLabels: { password: 'API key' },
	// The base URL is the Site Manager API; consoles open in its web UI: on
	// the dashboard of their Network site when there is exactly one (empty
	// sites aside), else on the console. Host ids (`<hex>:<number>`) keep their colon, as
	// unifi.ui.com prints them.
	tenantUrl(_baseUrl: string, externalTenantId: string, tenant: ExternalTenant | null): string {
		const host = encodeURIComponent(externalTenantId).replaceAll('%3A', ':')
		const consoleUrl = `https://unifi.ui.com/consoles/${host}`
		const site = tenant?.network_site
		return site === undefined
			? consoleUrl
			: `${consoleUrl}/network/${encodeURIComponent(site)}/dashboard`
	},
	coversDevice: (device: { manufacturer: string }) =>
		device.manufacturer.toLowerCase() === 'ubiquiti',
	build(
		config: IntegrationConfig,
		secrets: IntegrationSecrets<'unifi'>,
	): Result<IntegrationProvider, Error> {
		if (config.base_url === null) {
			return Result.err(new Error('UniFi Site Manager URL is required'))
		}
		return Result.ok(
			new UnifiProvider({
				base_url: config.base_url,
				api_key: secrets.password,
			}),
		)
	},
}
