/** Tenant integration status for the tenant page's "Needs attention" list. */
import { Result } from 'better-result'
import {
	type FindingKind,
	supportsVmMatching,
	type TenantIntegrationStatus,
} from 'shared/src/schemas'
import {
	fetch_device_integration,
	fetch_employee_integration,
	fetch_integrations,
	fetch_tenant_integration,
	fetch_vm_integration,
	type IntegrationJson,
	type IntegrationProvider,
} from '../../api/integrations'
import type { ExternalPage } from '../../components/external_system_link'
import { createDerived, createRowsFor, type QueryResource } from '../../lib/resource'
import { can } from '../../lib/session'

/** Configured, enabled integrations visible to users who can manage them. */
function useIntegrations(): () => IntegrationJson[] {
	const [integrations] = createRowsFor(() => can('integrations.write'), fetch_integrations)
	return () => (integrations() ?? []).filter((i) => i.enabled)
}

/** Integration status of a tenant, loaded once per configured provider. */
export interface TenantIntegration {
	integration: IntegrationJson
	status: TenantIntegrationStatus | null
	error: string | null
}

/**
 * Status of every enabled integration for the tenant, for the tenant
 * page's "Needs attention" list.
 */
export function useTenantIntegrations(tenantId: () => number): QueryResource<TenantIntegration[]> {
	const integrations = useIntegrations()
	return createDerived(
		() => ({ tenant: tenantId(), list: integrations() }),
		async (q): Promise<TenantIntegration[]> =>
			Promise.all(
				q.list.map(async (integration: IntegrationJson): Promise<TenantIntegration> => {
					const res = await fetch_tenant_integration(integration.provider, q.tenant)
					return Result.isError(res)
						? { integration, status: null, error: res.error.message }
						: { integration, status: res.value, error: null }
				}),
			),
	)
}

export type { ExternalPage }

/**
 * Pages of the site in the web UIs of integrations that link sites (UniFi
 * consoles), read from the status of the site's tenant.
 */
export function useSitePages(
	siteId: () => number,
	tenantId: () => number | null | undefined,
): QueryResource<ExternalPage[]> {
	const integrations = useIntegrations()
	return createDerived(
		() => {
			const tenant = tenantId()
			const list = integrations().filter((i) => i.capabilities.link_level === 'site')
			return tenant === null || tenant === undefined || list.length === 0
				? null
				: { site: siteId(), tenant, providers: list.map((i) => i.provider) }
		},
		async (q): Promise<ExternalPage[]> =>
			(
				await Promise.all(
					q.providers.map(async (provider): Promise<ExternalPage[]> => {
						const res = await fetch_tenant_integration(provider, q.tenant)
						return Result.isError(res)
							? []
							: res.value.links.flatMap((link) =>
									link.site?.id === q.site && link.url !== null
										? [{ provider, url: link.url }]
										: [],
								)
					}),
				)
			).flat(),
	)
}

/** Pages of a linked record in the web UIs of the integrations `syncs` accepts. */
function useRecordPages(
	syncs: (integration: IntegrationJson) => boolean,
	id: () => number,
	fetchPage: (provider: IntegrationProvider, id: number) => Promise<ExternalPage | null>,
): QueryResource<ExternalPage[]> {
	const integrations = useIntegrations()
	return createDerived(
		() => {
			const list = integrations().filter(syncs)
			return list.length === 0 ? null : { id: id(), providers: list.map((i) => i.provider) }
		},
		async (q): Promise<ExternalPage[]> =>
			(
				await Promise.all(
					q.providers.map(async (provider): Promise<ExternalPage[]> => {
						const page = await fetchPage(provider, q.id)
						return page === null ? [] : [page]
					}),
				)
			).flat(),
	)
}

/** Device or VM integration status as its external page; null without link or URL. */
function pageOf(
	provider: IntegrationProvider,
	res: Result<{ url: string | null; remote_url: string | null }, Error>,
): ExternalPage | null {
	if (Result.isError(res) || res.value.url === null) {
		return null
	}
	return { provider, url: res.value.url, remote_url: res.value.remote_url }
}

/** Pages of the device in the integrations' web UIs. */
export function useDevicePages(deviceId: () => number): QueryResource<ExternalPage[]> {
	return useRecordPages(
		(i) => i.capabilities.devices,
		deviceId,
		async (provider, id) => pageOf(provider, await fetch_device_integration(provider, id)),
	)
}

/** Pages of the virtual machine in the web UIs of integrations that match VMs. */
export function useVmPages(vmId: () => number): QueryResource<ExternalPage[]> {
	return useRecordPages(
		(i) => i.capabilities.devices && supportsVmMatching(i.provider),
		vmId,
		async (provider, id) => pageOf(provider, await fetch_vm_integration(provider, id)),
	)
}

/** Pages of the employee in the integrations' web UIs. */
export function useEmployeePages(employeeId: () => number): QueryResource<ExternalPage[]> {
	return useRecordPages(
		(i) => i.capabilities.employees,
		employeeId,
		async (provider, id) => {
			const res = await fetch_employee_integration(provider, id)
			return Result.isError(res) || res.value.url === null
				? null
				: { provider, url: res.value.url }
		},
	)
}

/** Consistency report of the provider, narrowed to the tenant (and a finding kind). */
export function tenantReportHref(
	integration: IntegrationJson,
	tenantId: number,
	kind?: FindingKind,
): string {
	const query = kind === undefined ? `tenant=${tenantId}` : `tenant=${tenantId}&kind=${kind}`
	return `/integrations/report?${query}#${integration.provider}`
}
