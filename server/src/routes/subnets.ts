import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import type { Context } from 'hono'
import {
	EntityParamsSchema,
	IpRangeInputSchema,
	IpReservationInputSchema,
	NextAddressQuerySchema,
	SubnetCreateSchema,
	SubnetItemParamsSchema,
	SubnetListQuerySchema,
	type SubnetStatus,
	SubnetUpdateSchema,
} from 'shared/src/schemas'
import { changedRef, checkTenant } from '../authz'
import {
	createSubnet,
	deleteRange,
	deleteReservation,
	deleteSubnet,
	getNextAddress,
	getSubnet,
	getSubnetDetail,
	listSubnets,
	type SubnetRow,
	saveRange,
	saveReservation,
	updateSubnet,
} from '../db/subnets'
import { requirePermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendCreated, sendResult } from '../util/result_response'
import { makeTenantApp } from './crud'

const baseSubnetsApp = makeTenantApp({
	listQuerySchema: SubnetListQuerySchema,
	createSchema: SubnetCreateSchema,
	updateSchema: SubnetUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listSubnets,
	create: createSubnet,
	get: getSubnet,
	update: updateSubnet,
	remove: deleteSubnet,
	refs: (body: { site_id?: number | null }, current?: { site_id: number | null }) => ({
		site: changedRef(body.site_id, current?.site_id),
	}),
	filters: (q: { site?: number[]; vlan?: number[]; status?: SubnetStatus[] }) => ({
		site: q.site,
		vlan: q.vlan,
		status: q.status,
	}),
})

/** The subnet a nested route acts on, or the 404 / 403 response. */
async function subnetOf(c: Context, id: number): Promise<SubnetRow | Response> {
	const subnet = await getSubnet(id)
	if (Result.isError(subnet)) {
		return sendResult(c, subnet)
	}
	return checkTenant(c, subnet.value.tenant_id) ?? subnet.value
}

/** Subnets with their ranges and reservations, which count as edits of the subnet. */
export const subnetsApp = baseSubnetsApp
	.get('/:id/detail', vValidator('param', EntityParamsSchema, onValidationError), async (c) => {
		const subnet = await subnetOf(c, c.req.valid('param').id)
		return subnet instanceof Response ? subnet : sendResult(c, await getSubnetDetail(subnet))
	})
	.get(
		'/:id/next-address',
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('query', NextAddressQuerySchema, onValidationError),
		async (c) => {
			const subnet = await subnetOf(c, c.req.valid('param').id)
			const exclude = (c.req.valid('query').exclude ?? []).map(String)
			return subnet instanceof Response
				? subnet
				: sendResult(c, await getNextAddress(subnet, exclude))
		},
	)
	.post(
		'/:id/ranges',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', IpRangeInputSchema, onValidationError),
		async (c) => {
			const subnet = await subnetOf(c, c.req.valid('param').id)
			return subnet instanceof Response
				? subnet
				: sendCreated(c, await saveRange(subnet.id, c.req.valid('json')))
		},
	)
	.patch(
		'/:id/ranges/:itemId',
		requirePermissionMiddleware('edit'),
		vValidator('param', SubnetItemParamsSchema, onValidationError),
		vValidator('json', IpRangeInputSchema, onValidationError),
		async (c) => {
			const { id, itemId } = c.req.valid('param')
			const subnet = await subnetOf(c, id)
			return subnet instanceof Response
				? subnet
				: sendResult(c, await saveRange(id, c.req.valid('json'), itemId))
		},
	)
	.delete(
		'/:id/ranges/:itemId',
		requirePermissionMiddleware('edit'),
		vValidator('param', SubnetItemParamsSchema, onValidationError),
		async (c) => {
			const { id, itemId } = c.req.valid('param')
			const subnet = await subnetOf(c, id)
			return subnet instanceof Response
				? subnet
				: sendResult(c, await deleteRange(id, itemId))
		},
	)
	.post(
		'/:id/reservations',
		requirePermissionMiddleware('edit'),
		vValidator('param', EntityParamsSchema, onValidationError),
		vValidator('json', IpReservationInputSchema, onValidationError),
		async (c) => {
			const subnet = await subnetOf(c, c.req.valid('param').id)
			return subnet instanceof Response
				? subnet
				: sendCreated(c, await saveReservation(subnet.id, c.req.valid('json')))
		},
	)
	.patch(
		'/:id/reservations/:itemId',
		requirePermissionMiddleware('edit'),
		vValidator('param', SubnetItemParamsSchema, onValidationError),
		vValidator('json', IpReservationInputSchema, onValidationError),
		async (c) => {
			const { id, itemId } = c.req.valid('param')
			const subnet = await subnetOf(c, id)
			return subnet instanceof Response
				? subnet
				: sendResult(c, await saveReservation(id, c.req.valid('json'), itemId))
		},
	)
	.delete(
		'/:id/reservations/:itemId',
		requirePermissionMiddleware('edit'),
		vValidator('param', SubnetItemParamsSchema, onValidationError),
		async (c) => {
			const { id, itemId } = c.req.valid('param')
			const subnet = await subnetOf(c, id)
			return subnet instanceof Response
				? subnet
				: sendResult(c, await deleteReservation(id, itemId))
		},
	)
