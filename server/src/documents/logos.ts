/** Puts the logos into a built document's header, for every kind alike. */
import { Result } from 'better-result'
import type { DocumentModel } from 'shared/src/documents'
import { getGlobalSettings } from '../db/global_settings'
import { inScope } from '../db/list'
import { getTenant } from '../db/tenancy'

/**
 * The MSP logo, plus the customer logo of the header's tenant (else of
 * `objectTenant`, the documented object's) when it is in the requester's scope.
 */
export async function withLogos(
	model: DocumentModel,
	objectTenant: number | null | undefined,
	scope: readonly number[] | undefined,
): Promise<Result<DocumentModel, Error>> {
	const settings = await getGlobalSettings()
	if (Result.isError(settings)) {
		return settings
	}
	const tenantId = model.header.tenant_id ?? objectTenant ?? null
	const tenant =
		tenantId !== null && inScope(tenantId, scope) ? await getTenant(tenantId) : undefined
	return Result.ok({
		...model,
		header: {
			...model.header,
			logos: {
				msp: settings.value.logo_attachment_id,
				tenant: tenant && Result.isOk(tenant) ? tenant.value.logo_attachment_id : null,
			},
		},
	})
}
