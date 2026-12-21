import { vValidator } from '@hono/valibot-validator'
import { Result } from 'better-result'
import {
	EntityParamsSchema,
	WirelessNetworkCreateSchema,
	WirelessNetworkListQuerySchema,
	WirelessNetworkUpdateSchema,
} from 'shared/src/schemas'
import { changedRef, checkTenant } from '../authz'
import {
	createWirelessNetwork,
	deleteWirelessNetwork,
	getWirelessNetwork,
	listWirelessMembers,
	listWirelessNetworks,
	updateWirelessNetwork,
} from '../db/wireless_networks'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { makeTenantApp } from './crud'

const baseWirelessNetworksApp = makeTenantApp({
	listQuerySchema: WirelessNetworkListQuerySchema,
	createSchema: WirelessNetworkCreateSchema,
	updateSchema: WirelessNetworkUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listWirelessNetworks,
	create: createWirelessNetwork,
	get: getWirelessNetwork,
	update: updateWirelessNetwork,
	remove: deleteWirelessNetwork,
	refs: (body: { site_id?: number | null }, current?: { site_id: number | null }) => ({
		site: changedRef(body.site_id, current?.site_id),
	}),
	filters: (q: { site?: number[] }) => ({ site: q.site }),
})

export const wirelessNetworksApp = baseWirelessNetworksApp.get(
	'/:id/members',
	vValidator('param', EntityParamsSchema, onValidationError),
	async (c) => {
		const id = c.req.valid('param').id
		const network = await getWirelessNetwork(id)
		if (Result.isError(network)) {
			return sendResult(c, network)
		}
		return (
			checkTenant(c, network.value.tenant_id) ?? sendResult(c, await listWirelessMembers(id))
		)
	},
)
