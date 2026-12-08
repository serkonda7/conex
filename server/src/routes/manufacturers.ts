import { vValidator } from '@hono/valibot-validator'
import {
	AiGenerateSchema,
	EntityParamsSchema,
	ManufacturerAiApplySchema,
	ManufacturerCreateSchema,
	ManufacturerListQuerySchema,
	ManufacturerUpdateSchema,
} from 'shared/src/schemas'
import { generateManufacturerUpdate } from '../ai/manufacturer_update'
import { applyManufacturerAiUpdate } from '../db/manufacturer_update'
import {
	createManufacturer,
	deleteManufacturer,
	getManufacturerDetail,
	listManufacturers,
	updateManufacturer,
} from '../db/templates'
import { ai_update_guard } from '../middleware/ai_rate_limit'
import { requireGlobalPermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { allowSlowResponse } from '../util/slow_response'
import { makeCatalogApp } from './crud'

/**
 * Manufacturers are shared catalog data (no tenant column): readable by
 * every authenticated user, writable only by global editors/admins, so a
 * tenant-scoped editor cannot rename shared rows out from under others.
 */
export const manufacturersApp = makeCatalogApp({
	listQuerySchema: ManufacturerListQuerySchema,
	createSchema: ManufacturerCreateSchema,
	updateSchema: ManufacturerUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listManufacturers,
	create: createManufacturer,
	get: getManufacturerDetail,
	update: updateManufacturer,
	remove: deleteManufacturer,
})
	// AI update: generate a proposal (writes nothing), then apply the reviewed fields.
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
				await generateManufacturerUpdate(
					c.req.valid('param').id,
					c.req.valid('json'),
					c.req.raw.signal,
				),
			)
		},
	)
	.post(
		'/:id/ai-update/apply',
		requireGlobalPermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', ManufacturerAiApplySchema, onValidationError),
		async (c) => {
			return sendResult(
				c,
				await applyManufacturerAiUpdate(c.req.valid('param').id, c.req.valid('json')),
			)
		},
	)
