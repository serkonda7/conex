/**
 * Creates a conex employee in the external system under `externalTenantId`
 * (a company linked to one of its tenants); the employee itself must not be
 * linked yet. The new external employee is added to the snapshot and linked
 * right away, so the report no longer lists it as missing.
 */
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type { ExternalLinkJson, IntegrationProvider as ProviderId } from 'shared/src/schemas'
import { DuplicateError, NotFoundError } from '../db/errors'
import { employees } from '../schema'
import { nowSeconds } from '../util/time'
import { linkJson, linkOf, setLink } from './links'
import { localEmployees } from './report'
import { mergeEmployees } from './snapshot'
import { enabledProviderMethod } from './store'

export async function createExternalEmployee(
	provider: ProviderId,
	employeeId: number,
	externalTenantId: string,
	userId: number,
): Promise<Result<ExternalLinkJson, Error>> {
	const [employee] = await localEmployees(eq(employees.id, employeeId))
	if (!employee) {
		return Result.err(new NotFoundError('Employee not found'))
	}
	if (await linkOf(provider, 'employee', employee.id)) {
		return Result.err(new DuplicateError('Employee is already linked'))
	}
	const createEmployee = await enabledProviderMethod(
		provider,
		'createEmployee',
		'creating employees',
	)
	if (Result.isError(createEmployee)) {
		return createEmployee
	}
	const phone = (type: 'phone' | 'mobile'): string | null =>
		employee.phones.find((p) => p.type === type)?.number ?? null
	const created = await createEmployee.value({
		externalTenantId,
		first_name: employee.first_name,
		last_name: employee.last_name,
		email: employee.emails[0]?.address ?? null,
		phone: phone('phone'),
		mobile: phone('mobile'),
		active: employee.active,
	})
	if (Result.isError(created)) {
		return created
	}
	await mergeEmployees(provider, [created.value], nowSeconds())
	const link = await setLink(
		provider,
		{
			entity_type: 'employee',
			entity_id: employee.id,
			external_id: created.value.external_id,
			external_tenant_id: externalTenantId,
		},
		'manual',
		userId,
	)
	return link.map(linkJson)
}
