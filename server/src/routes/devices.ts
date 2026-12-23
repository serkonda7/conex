import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { Hono } from 'hono'
import {
	CsvImportBodySchema,
	DeviceCreateSchema,
	DeviceIdParamsSchema,
	DeviceIfaceParamsSchema,
	DeviceJackParamsSchema,
	DeviceListQuerySchema,
	DeviceMigrateSchema,
	DeviceMoveSchema,
	DeviceSwapSchema,
	DeviceUpdateSchema,
	EntityParamsSchema,
	InterfaceConnectSchema,
	InterfaceCreateSchema,
	InterfaceUpdateSchema,
	type NextDeviceIdJson,
	ObjectModuleDataSchema,
	ObjectModuleParamsSchema,
	PanelJackCreateSchema,
	PanelJackUpdateSchema,
	TemplateSyncApplySchema,
	TemplateSyncQuerySchema,
	TraceQuerySchema,
} from 'shared/src/schemas'
import {
	changedRef,
	checkCable,
	checkRefs,
	checkTenant,
	checkUpdateTenant,
	listTenantScope,
	requestScope,
	resolveCreateTenant,
	sendTenantRow,
} from '../authz'
import { connectCable } from '../db/cables'
import { exportDevicesCsv, importDevicesCsv } from '../db/csv_transfer'
import { nextFreeDeviceId } from '../db/device_ids'
import { migrateDevice } from '../db/device_migration'
import {
	addInterface,
	createDevice,
	deleteDevice,
	getDevice,
	getDeviceByDeviceId,
	getDeviceDetail,
	getInterface,
	listDevices,
	listInterfaces,
	moveDevice,
	removeDeviceModule,
	setDeviceModule,
	swapDevices,
	updateDevice,
	updateInterface,
} from '../db/devices'
import { ConflictError } from '../db/errors'
import { createJack, deleteJack, listJacks, updateJack } from '../db/jacks'
import { deviceTenant, interfaceTenant } from '../db/owners'
import { applyTemplateSync, getTemplateSync } from '../db/template_sync'
import { getDeviceTrace, getInterfaceTrace } from '../db/trace'
import { authMiddleware } from '../middleware/auth'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCsv } from '../util/http'
import { sendCreated, sendResult } from '../util/result_response'

/**
 * Devices are tenant-bearing; interfaces inherit their device's tenant.
 * CSV export is a filtered read, CSV import a scoped write (rows outside
 * the scope fail per-row in `db/csv_transfer.ts`). Sub-resource routes of a
 * missing device fall through to the service 404.
 */
export const devicesApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get('/', vValidator('query', DeviceListQuerySchema, onValidationError), async (c) => {
		const { tenant, tenant_group, ...query } = c.req.valid('query')
		const scope = await listTenantScope(c, tenant, tenant_group)
		if (scope instanceof Response) {
			return scope
		}
		if (query.compatible_with !== undefined) {
			const denied = checkTenant(c, await interfaceTenant(query.compatible_with))
			if (denied) {
				return denied
			}
		}
		return c.json(await listDevices({ ...query, ...scope }))
	})
	.post(
		'/',
		requirePermissionMiddleware('edit'),
		vValidator('json', DeviceCreateSchema, onValidationError),
		async (c) => {
			const body = c.req.valid('json')
			const tenant = resolveCreateTenant(c, body.tenant_id)
			if (tenant instanceof Response) {
				return tenant
			}
			return (
				(await checkRefs(c, {
					site: body.site_id,
					location: body.location_id,
					rack: body.rack_id,
					shelf: body.shelf_id,
				})) ?? sendCreated(c, await createDevice({ ...body, tenant_id: tenant }))
			)
		},
	)
	// CSV transfer (registered before `/:id` so the literal paths win).
	.get('/export', async (c) => {
		return sendCsv(c, await exportDevicesCsv(requestScope(c)), 'devices.csv')
	})
	.post(
		'/import',
		requirePermissionMiddleware('edit'),
		vValidator('json', CsvImportBodySchema, onValidationError),
		async (c) => {
			return sendCreated(c, await importDevicesCsv(c.req.valid('json').csv, requestScope(c)))
		},
	)
	// Lowest free device ID, for a new device or label.
	.get('/next-device-id', async (c) =>
		sendResult(
			c,
			(await nextFreeDeviceId()).andThen((id) =>
				id === null
					? Result.err(new ConflictError('No free device ID left'))
					: Result.ok({ device_id: id } satisfies NextDeviceIdJson),
			),
		),
	)
	// Device by its device ID: the target of the QR code label.
	.get(
		'/by-device-id/:device_id',
		vValidator('param', DeviceIdParamsSchema, onValidationError),
		async (c) => sendTenantRow(c, await getDeviceByDeviceId(c.req.valid('param').device_id)),
	)
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		return sendTenantRow(c, await getDeviceDetail(c.req.valid('param').id, requestScope(c)))
	})
	.patch(
		'/:id',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceUpdateSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const body = c.req.valid('json')
			// A missing device skips the gates and answers 404 from `updateDevice`.
			const current = await getDevice(id)
			if (Result.isError(current)) {
				return sendResult(c, await updateDevice(id, body))
			}
			const row = current.value
			return (
				checkUpdateTenant(c, row.tenant_id, body.tenant_id) ??
				(await checkRefs(c, {
					site: changedRef(body.site_id, row.site_id),
					location: changedRef(body.location_id, row.location_id),
					rack: changedRef(body.rack_id, row.rack_id),
					shelf: changedRef(body.shelf_id, row.shelf_id),
				})) ??
				sendResult(c, await updateDevice(id, body))
			)
		},
	)
	.delete(
		'/:id',
		requirePermissionMiddleware('delete'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return checkTenant(c, await deviceTenant(id)) ?? sendResult(c, await deleteDevice(id))
		},
	)
	// Attaches a module or replaces its data; the body holds the field values.
	.put(
		'/:id/modules/:module',
		requirePermissionMiddleware('edit'),
		vValidator('param', ObjectModuleParamsSchema, onValidationError),
		vValidator('json', ObjectModuleDataSchema, onValidationError),
		async (c) => {
			const { id, module } = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendResult(c, await setDeviceModule(id, module, c.req.valid('json')))
			)
		},
	)
	.delete(
		'/:id/modules/:module',
		requirePermissionMiddleware('edit'),
		vValidator('param', ObjectModuleParamsSchema, onValidationError),
		async (c) => {
			const { id, module } = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendResult(c, await removeDeviceModule(id, module))
			)
		},
	)
	// Explicit remount: re-validates U exactly like creation.
	.post(
		'/:id/move',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceMoveSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const current = await getDevice(id)
			if (Result.isError(current)) {
				return sendResult(c, current)
			}
			const body = c.req.valid('json')
			return (
				checkTenant(c, current.value.tenant_id) ??
				(await checkRefs(c, { rack: changedRef(body.rack_id, current.value.rack_id) })) ??
				sendResult(c, await moveDevice(id, body))
			)
		},
	)
	// Two mounted devices of one rack trade places; both must be writable.
	.post(
		'/:id/swap',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceSwapSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const otherId = c.req.valid('json').other_id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				checkTenant(c, await deviceTenant(otherId)) ??
				sendResult(c, await swapDevices(id, otherId))
			)
		},
	)
	// Replacement: hands cables, placement, assignment and VMs to another device.
	// Both devices must be writable; they end up in the same tenant.
	.post(
		'/:id/migrate',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceMigrateSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const body = c.req.valid('json')
			return (
				checkTenant(c, await deviceTenant(id)) ??
				checkTenant(c, await deviceTenant(body.target_id)) ??
				sendResult(c, await migrateDevice(id, body))
			)
		},
	)
	// Ports against the device type (or the one switched to): preview, then
	// apply with the remapping.
	.get(
		'/:id/template-sync',
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', TemplateSyncQuerySchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			const typeId = c.req.valid('query').device_type_id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendResult(c, await getTemplateSync(id, typeId))
			)
		},
	)
	.post(
		'/:id/template-sync',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', TemplateSyncApplySchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendResult(c, await applyTemplateSync(id, c.req.valid('json')))
			)
		},
	)
	// Interface sub-resource (name unique per device; `connected` is P5-owned).
	.get(
		'/:id/interfaces',
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return checkTenant(c, await deviceTenant(id)) ?? sendResult(c, await listInterfaces(id))
		},
	)
	.post(
		'/:id/interfaces',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', InterfaceCreateSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendCreated(c, await addInterface(id, c.req.valid('json')))
			)
		},
	)
	// Jacks: outlets of a panel grouped behind one faceplate.
	.get('/:id/jacks', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const id = c.req.valid('param').id
		return checkTenant(c, await deviceTenant(id)) ?? sendResult(c, await listJacks(id))
	})
	.post(
		'/:id/jacks',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', PanelJackCreateSchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendCreated(c, await createJack(id, c.req.valid('json')))
			)
		},
	)
	.patch(
		'/:id/jacks/:jackId',
		requirePermissionMiddleware('edit'),
		vValidator('param', DeviceJackParamsSchema, onValidationError),
		vValidator('json', PanelJackUpdateSchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(param.id)) ??
				sendResult(c, await updateJack(param.id, param.jackId, c.req.valid('json')))
			)
		},
	)
	.delete(
		'/:id/jacks/:jackId',
		requirePermissionMiddleware('edit'),
		vValidator('param', DeviceJackParamsSchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(param.id)) ??
				sendResult(c, await deleteJack(param.id, param.jackId))
			)
		},
	)
	.get(
		'/:id/interfaces/:ifaceId',
		vValidator('param', DeviceIfaceParamsSchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			const local = await getInterface(param.id, param.ifaceId)
			if (Result.isError(local)) {
				return sendResult(c, local)
			}
			return checkTenant(c, await deviceTenant(param.id)) ?? c.json(local.value)
		},
	)
	.patch(
		'/:id/interfaces/:ifaceId',
		requirePermissionMiddleware('edit'),
		vValidator('param', DeviceIfaceParamsSchema, onValidationError),
		vValidator('json', InterfaceUpdateSchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(param.id)) ??
				sendResult(c, await updateInterface(param.id, param.ifaceId, c.req.valid('json')))
			)
		},
	)
	// Convenience connect: one end in the path, the peer in the body.
	.post(
		'/:id/interfaces/:ifaceId/connect',
		requirePermissionMiddleware('edit'),
		vValidator('param', DeviceIfaceParamsSchema, onValidationError),
		vValidator('json', InterfaceConnectSchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			const local = await getInterface(param.id, param.ifaceId)
			if (Result.isError(local)) {
				return sendResult(c, local)
			}
			const peerId = c.req.valid('json').peer_interface_id
			// An unknown peer falls through to the service 404.
			const peerTenant = await interfaceTenant(peerId)
			const localTenant = await deviceTenant(param.id)
			if (peerTenant !== undefined && localTenant !== undefined) {
				const denied = checkCable(c, [localTenant, peerTenant])
				if (denied) {
					return denied
				}
			}
			return sendCreated(
				c,
				await connectCable({
					a_interface_id: param.ifaceId,
					b_interface_id: peerId,
					status: 'connected',
				}),
			)
		},
	)
	// Per-device L1 trace: direct peer links plus depth-limited multi-hop
	// shortest paths (`?depth=1..10`, default 4). Scoped callers traverse
	// only cables with both ends in their tenant.
	.get(
		'/:id/trace',
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', TraceQuerySchema, onValidationError),
		async (c) => {
			const id = c.req.valid('param').id
			return (
				checkTenant(c, await deviceTenant(id)) ??
				sendResult(c, await getDeviceTrace(id, c.req.valid('query').depth, requestScope(c)))
			)
		},
	)
	// Per-interface cable trace: all shortest paths starting at one port.
	.get(
		'/:id/interfaces/:ifaceId/trace',
		vValidator('param', DeviceIfaceParamsSchema, onValidationError),
		vValidator('query', TraceQuerySchema, onValidationError),
		async (c) => {
			const param = c.req.valid('param')
			return (
				checkTenant(c, await deviceTenant(param.id)) ??
				sendResult(
					c,
					await getInterfaceTrace(
						param.id,
						param.ifaceId,
						c.req.valid('query').depth,
						requestScope(c),
					),
				)
			)
		},
	)
