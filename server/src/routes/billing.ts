import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import { Hono } from 'hono'
import { BillingItemsQuerySchema, BillingPeriodParamsSchema } from 'shared/src/schemas'
import { requestScope, requestUser } from '../authz'
import {
	exportBillingCsv,
	finalizeBillingPeriod,
	getBillingChanges,
	getBillingItems,
	getBillingOverview,
	getBillingReport,
	takeBillingSnapshot,
} from '../billing/store'
import { authMiddleware } from '../middleware/auth'
import {
	requireGlobalPermissionMiddleware,
	requirePermissionMiddleware,
} from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCsv } from '../util/http'
import { sendResult } from '../util/result_response'

/**
 * Monthly lot counts of the managed bundles. `billing.read` reads them, a
 * tenant-scoped reader only its own tenants' lines; snapshot and finalize
 * need global `billing.manage` (they cover every tenant).
 */
export const billingApp = new Hono()
	.use(authMiddleware)
	.use(requirePermissionMiddleware('billing.read'))
	.get('/', async (c) => sendResult(c, await getBillingOverview()))
	.get(
		'/periods/:period',
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		async (c) =>
			sendResult(c, await getBillingReport(c.req.valid('param').period, requestScope(c))),
	)
	.get(
		'/periods/:period/items',
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		vValidator('query', BillingItemsQuerySchema, onValidationError),
		async (c) =>
			sendResult(
				c,
				await getBillingItems(
					c.req.valid('param').period,
					c.req.valid('query'),
					requestScope(c),
				),
			),
	)
	.get(
		'/periods/:period/changes',
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		async (c) =>
			sendResult(c, await getBillingChanges(c.req.valid('param').period, requestScope(c))),
	)
	.get(
		'/periods/:period/export',
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		async (c) => {
			const { period } = c.req.valid('param')
			const csv = await exportBillingCsv(period, requestScope(c))
			return Result.isOk(csv)
				? sendCsv(c, csv.value, `lots-${period}.csv`)
				: sendResult(c, csv)
		},
	)
	.post(
		'/periods/:period/snapshot',
		requireGlobalPermissionMiddleware('billing.manage'),
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		async (c) =>
			sendResult(
				c,
				await takeBillingSnapshot(c.req.valid('param').period, requestUser(c).username),
			),
	)
	.post(
		'/periods/:period/finalize',
		requireGlobalPermissionMiddleware('billing.manage'),
		vValidator('param', BillingPeriodParamsSchema, onValidationError),
		async (c) =>
			sendResult(
				c,
				await finalizeBillingPeriod(c.req.valid('param').period, requestUser(c).username),
			),
	)
