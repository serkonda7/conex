import { vValidator } from '@hono/valibot-validator'
import { Hono } from 'hono'
import {
	AiGenerateSchema,
	DeviceTypeCreateSchema,
	DeviceTypeListQuerySchema,
	DeviceTypeUpdateApplySchema,
	DeviceTypeUpdateSchema,
	EntityParamsSchema,
	StubCreateSchema,
	StubIdParamsSchema,
	StubUpdateSchema,
	YamlImportBodySchema,
} from 'shared/src/schemas'
import { generateDeviceTypeUpdate } from '../ai/device_type_update'
import { exportDeviceTypesCsv, importDeviceTypesYaml } from '../db/csv_transfer'
import {
	applyDeviceTypeUpdate,
	exportDeviceTypeYaml,
	previewDeviceTypeUpdate,
} from '../db/device_type_update'
import {
	createDeviceType,
	createStub,
	deleteDeviceType,
	deleteStub,
	getDeviceType,
	getStub,
	listDeviceTypes,
	listStubs,
	updateDeviceType,
	updateStub,
} from '../db/templates'
import { ai_update_guard } from '../middleware/ai_rate_limit'
import { authMiddleware } from '../middleware/auth'
import {
	requireGlobalPermissionMiddleware,
	requirePermissionMiddleware,
} from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCsv } from '../util/http'
import { sendCreated, sendResult } from '../util/result_response'
import { allowSlowResponse } from '../util/slow_response'
import { listQueryParams } from './crud'

export const deviceTypesApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('view'))
	.get('/', vValidator('query', DeviceTypeListQuerySchema, onValidationError), async (c) => {
		const query = c.req.valid('query')
		return c.json(
			await listDeviceTypes({
				...listQueryParams(query),
				manufacturer: query.manufacturer,
				role: query.role,
				full_depth: query.full_depth,
				eol: query.eol,
			}),
		)
	})
	.post(
		'/',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('json', DeviceTypeCreateSchema, onValidationError),
		async (c) => {
			return sendCreated(c, await createDeviceType(c.req.valid('json')))
		},
	)
	// Transfer (registered before `/:id` so the literal paths win).
	.get('/export', async (c) => {
		return sendCsv(c, await exportDeviceTypesCsv(), 'device-types.csv')
	})
	.post(
		'/import',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('json', YamlImportBodySchema, onValidationError),
		async (c) => {
			return sendCreated(c, await importDeviceTypesYaml(c.req.valid('json').yaml))
		},
	)
	.get('/:id', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		return sendResult(c, await getDeviceType(c.req.valid('param').id))
	})
	.patch(
		'/:id',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceTypeUpdateSchema, onValidationError),
		async (c) => {
			return sendResult(
				c,
				await updateDeviceType(c.req.valid('param').id, c.req.valid('json')),
			)
		},
	)
	.delete(
		'/:id',
		requireGlobalPermissionMiddleware('delete'),
		vValidator('param', EntityParamsSchema, onValidationError),
		async (c) => {
			return sendResult(c, await deleteDeviceType(c.req.valid('param').id))
		},
	)
	// Update from re-generated YAML: export, review, apply.
	.get('/:id/yaml', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		return sendResult(c, await exportDeviceTypeYaml(c.req.valid('param').id))
	})
	.post(
		'/:id/update-preview',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', YamlImportBodySchema, onValidationError),
		async (c) => {
			return sendResult(
				c,
				await previewDeviceTypeUpdate(c.req.valid('param').id, c.req.valid('json').yaml),
			)
		},
	)
	.post(
		'/:id/update',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', DeviceTypeUpdateApplySchema, onValidationError),
		async (c) => {
			return sendResult(
				c,
				await applyDeviceTypeUpdate(c.req.valid('param').id, c.req.valid('json')),
			)
		},
	)
	// The same review, with YAML from the configured AI; it writes nothing.
	.post(
		'/:id/ai-update/generate',
		ai_update_guard,
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', AiGenerateSchema, onValidationError),
		async (c) => {
			allowSlowResponse(c)
			// Aborted with the request, so a closed dialog stops the (billed) generation.
			return sendResult(
				c,
				await generateDeviceTypeUpdate(
					c.req.valid('param').id,
					c.req.valid('json'),
					c.req.raw.signal,
				),
			)
		},
	)
	// Stub sub-resource.
	.get('/:id/stubs', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		return sendResult(c, await listStubs(c.req.valid('param').id))
	})
	.post(
		'/:id/stubs',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', StubCreateSchema, onValidationError),
		async (c) => {
			return sendCreated(c, await createStub(c.req.valid('param').id, c.req.valid('json')))
		},
	)
	.patch(
		'/:id/stubs/:stubId',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', StubIdParamsSchema, onValidationError),
		vValidator('json', StubUpdateSchema, onValidationError),
		async (c) => {
			// The `:id` segment is validated as an id; ownership is enforced by
			// loading the stub itself.
			return sendResult(c, await updateStub(c.req.valid('param').stubId, c.req.valid('json')))
		},
	)
	.delete(
		'/:id/stubs/:stubId',
		requireGlobalPermissionMiddleware('delete'),
		vValidator('param', StubIdParamsSchema, onValidationError),
		async (c) => {
			return sendResult(c, await deleteStub(c.req.valid('param').stubId))
		},
	)
	.get(
		'/:id/stubs/:stubId',
		vValidator('param', StubIdParamsSchema, onValidationError),
		async (c) => {
			return sendResult(c, await getStub(c.req.valid('param').stubId))
		},
	)
