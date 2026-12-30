/**
 * Overwrites one field of a linked external device with the conex value
 * (resolves a `device_mismatch` finding from the conex side). The updated
 * external device replaces its snapshot row, so the finding disappears
 * without a sync. Switch ports are written the same way (`updateExternalPort`).
 */
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type {
	ExternalDeviceJson,
	ExternalPushField,
	IntegrationProvider as ProviderId,
} from 'shared/src/schemas'
import { ConflictError, NotFoundError, ValidationError } from '../db/errors'
import { devices } from '../schema'
import { nowSeconds } from '../util/time'
import { linkOf } from './links'
import { providerDefinition } from './registry'
import { localDevices, localPortStates } from './report'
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
	if (provider === 'unifi') {
		updated.value.port_enabled ??= external.port_enabled
		updated.value.port_last_seen ??= external.port_last_seen
		updated.value.ports_up ??= external.ports_up
		updated.value.uplink_ports ??= external.uplink_ports
		updated.value.port_neighbors ??= external.port_neighbors
		updated.value.port_client_counts ??= external.port_client_counts
	}
	await upsertDevice(provider, updated.value, nowSeconds())
	return Result.ok(updated.value)
}

/**
 * Sets an external device inactive, linked or not, and updates the snapshot,
 * so its `device_missing_in_conex` finding disappears without a sync.
 */
export async function deactivateExternalDevice(
	provider: ProviderId,
	external: ExternalDeviceJson,
): Promise<Result<ExternalDeviceJson, Error>> {
	if (!providerDefinition(provider).capabilities.deactivate_device) {
		return Result.err(new ValidationError('Integration cannot deactivate devices'))
	}
	const updateDevice = await enabledProviderMethod(provider, 'updateDevice', 'updating devices')
	if (Result.isError(updateDevice)) {
		return updateDevice
	}
	const updated = await updateDevice.value(
		external.external_id,
		{ active: false },
		external.external_tenant_id,
	)
	if (Result.isError(updated)) {
		return updated
	}
	await upsertDevice(provider, updated.value, nowSeconds())
	return updated
}

/** Why port `portNumber` of `external` must stay enabled, per the last sync; null when it may be disabled. */
function portDisableBlocked(external: ExternalDeviceJson, portNumber: number): Error | null {
	if (external.uplink_ports?.includes(portNumber)) {
		return new ConflictError(`Port ${portNumber} is the uplink of the switch`)
	}
	if (external.ports_up?.includes(portNumber)) {
		return new ConflictError(`Port ${portNumber} has a link`)
	}
	return null
}

/**
 * Writes the conex enabled state of one port (one-based number, as in the
 * report) to the linked external switch and records it in the snapshot, so
 * the `port_enabled` finding disappears without a sync. A port with a link
 * or the switch's uplink is never disabled.
 */
export async function updateExternalPort(
	provider: ProviderId,
	deviceId: number,
	portNumber: number,
): Promise<Result<ExternalDeviceJson, Error>> {
	const link = await linkOf(provider, 'device', deviceId)
	if (!link) {
		return Result.err(new ValidationError('Device is not linked'))
	}
	const external = await readDevice(provider, link.external_id)
	if (!external) {
		return Result.err(new ValidationError('Linked device is not in the last sync'))
	}
	if (external.port_enabled?.[portNumber] === undefined) {
		return Result.err(new ValidationError(`Port ${portNumber} is not in the last sync`))
	}
	const port = (await localPortStates([deviceId])).get(deviceId)?.[portNumber - 1]
	if (!port) {
		return Result.err(new NotFoundError(`Device has no port ${portNumber}`))
	}
	// Disabling must not cut a live link or the switch's own uplink; the
	// provider checks the live state again before writing.
	if (!port.enabled) {
		const blocked = portDisableBlocked(external, portNumber)
		if (blocked !== null) {
			return Result.err(blocked)
		}
	}
	const setPortEnabled = await enabledProviderMethod(
		provider,
		'setPortEnabled',
		'switching ports',
	)
	if (Result.isError(setPortEnabled)) {
		return setPortEnabled
	}
	const written = await setPortEnabled.value(
		link.external_id,
		portNumber,
		port.enabled,
		external.external_tenant_id,
	)
	if (Result.isError(written)) {
		return written
	}
	const updated: ExternalDeviceJson = {
		...external,
		port_enabled: { ...external.port_enabled, [portNumber]: port.enabled },
	}
	await upsertDevice(provider, updated, nowSeconds())
	return Result.ok(updated)
}
