import type { Client } from '../../generated/client/types.gen'
import { getSdWanConfigById, getSdWanConfigStatus, listSdWanConfigs } from '../../generated/sdk.gen'
import type {
	GetSdWanConfigByIdResponse,
	GetSdWanConfigStatusResponse,
	ListSdWanConfigsResponse,
} from '../../generated/types.gen'
import { toEnvelopeResult, type UnifiResult } from '../../shared/result'

/** Compact SD-WAN configuration entry from the list endpoint. */
export type SdWanConfigSummary = NonNullable<NonNullable<ListSdWanConfigsResponse['data']>[number]>

/** Full SD-WAN configuration returned by `get`. */
export type SdWanConfig = NonNullable<GetSdWanConfigByIdResponse['data']>

/** Deployment status of an SD-WAN configuration. */
export type SdWanConfigStatus = NonNullable<GetSdWanConfigStatusResponse['data']>

/**
 * SD-WAN configurations associated with the UI account and their deployment
 * status.
 */
export function createSdWanResource(client: Client) {
	return {
		/**
		 * List all SD-WAN configurations visible to the API key.
		 */
		async list(): Promise<UnifiResult<SdWanConfigSummary[]>> {
			return toEnvelopeResult(listSdWanConfigs({ client }), 'sdWan.list')
		},
		/**
		 * Fetch the full SD-WAN configuration identified by `id`.
		 */
		async get(id: string): Promise<UnifiResult<SdWanConfig>> {
			return toEnvelopeResult(getSdWanConfigById({ path: { id }, client }), 'sdWan.get')
		},
		/**
		 * Fetch the deployment status (hubs, spokes, errors) of config `id`.
		 */
		async status(id: string): Promise<UnifiResult<SdWanConfigStatus>> {
			return toEnvelopeResult(getSdWanConfigStatus({ path: { id }, client }), 'sdWan.status')
		},
	}
}

export type SdWanResource = ReturnType<typeof createSdWanResource>
