/**
 * Overwrites one field of a linked external device with the conex value
 * (resolves a `device_mismatch` finding from the conex side). The updated
 * external device replaces its snapshot row, so the finding disappears
 * without a sync.
 */
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type {
	ExternalDeviceJson,
	ExternalPushField,
	IntegrationProvider as ProviderId,
} from 'shared/src/schemas'
import { NotFoundError, ValidationError } from '../db/errors'
import { devices } from '../schema'
import { nowSeconds } from '../util/time'
import { linkOf } from './links'
import { providerDefinition } from './registry'
import { localDevices } from './report'
import { readDevice, upsertDevice } from './snapshot'
import { enabledProviderMethod } from './store'

export async function updateExternalDevice(
	provider: ProviderId,
	deviceId: number,
	field: ExternalPushField,
): Promise<Result<ExternalDeviceJson, Error>> {
	const [device] = await localDevices(eq(devices.id, deviceId))
	if (!device) {
		return Result.err(new NotFoundError('Device not found'))
	}
	const link = await linkOf(provider, 'device', device.id)
	if (!link) {
		return Result.err(new ValidationError('Device is not linked'))
	}
	if (!providerDefinition(provider).capabilities.device_push.includes(field)) {
		return Result.err(new ValidationError(`Integration cannot update the device ${field}`))
	}
	const external = await readDevice(provider, link.external_id)
	if (!external) {
		return Result.err(new ValidationError('Linked device is not in the last sync'))
	}
	const value = device[field]
	if (value === null) {
		return Result.err(new ValidationError(`Device has no ${field}`))
	}
	const updateDevice = await enabledProviderMethod(provider, 'updateDevice', 'updating devices')
	if (Result.isError(updateDevice)) {
		return updateDevice
	}
	const updated = await updateDevice.value(
		link.external_id,
		{ [field]: value },
		external.external_tenant_id,
	)
	if (Result.isError(updated)) {
		return updated
	}
	// Site Manager's rename response does not include Network port settings.
	if (provider === 'unifi' && external.port_enabled) {
		updated.value.port_enabled ??= external.port_enabled
	}
	await upsertDevice(provider, updated.value, nowSeconds())
	return Result.ok(updated.value)
}
