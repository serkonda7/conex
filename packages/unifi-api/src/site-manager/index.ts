import type { Client } from '../generated/client/types.gen'
import {
	type CreateUnifiClientOptions,
	createUnifiClientInstance,
	setUnifiClientApiKey,
} from './client'
import { type ConnectorResource, createConnectorResource } from './resources/connector'
import { createDevicesResource, type DevicesResource } from './resources/devices'
import { createHostsResource, type HostsResource } from './resources/hosts'
import { createIspMetricsResource, type IspMetricsResource } from './resources/ispMetrics'
import { createSdWanResource, type SdWanResource } from './resources/sdWan'
import { createSitesResource, type SitesResource } from './resources/sites'

export { UnifiApiError } from '../shared/errors'
export type { CreateUnifiClientOptions } from './client'
export { createUnifiClientInstance, setUnifiClientApiKey } from './client'
export type {
	ConnectorMethod,
	ConnectorRequestOptions,
	ConnectorResource,
} from './resources/connector'
export type {
	Device,
	DevicesResource,
	HostDevices,
	ListDevicesOptions,
} from './resources/devices'
export type { Host, HostDetails, HostsResource, ListHostsOptions } from './resources/hosts'
export type {
	GetIspMetricsOptions,
	IspMetrics,
	IspMetricsDuration,
	IspMetricsInterval,
	IspMetricsQueryResult,
	IspMetricsResource,
	QueryIspMetricsSite,
} from './resources/ispMetrics'
export type {
	SdWanConfig,
	SdWanConfigStatus,
	SdWanConfigSummary,
	SdWanResource,
} from './resources/sdWan'
export type { ListSitesOptions, Site, SitesResource } from './resources/sites'

/**
 * Namespaced facade over the UniFi Site Manager API (`https://api.ui.com`).
 *
 * Obtain an instance via `createUnifiClient({ apiKey })`. All resource methods
 * resolve to a `UnifiResult<T>` (a `better-result` `Result`) holding the
 * payload from the response envelope or a `UnifiApiError`; they never throw.
 * The connector resource returns the raw upstream response of the proxied
 * UniFi application instead of an envelope payload. `iterate` yields one
 * `UnifiResult` per item and ends after the first `Err`.
 *
 * ```ts
 * import { createUnifiClient } from '@serkonda7/unifi-api'
 *
 * const unifi = createUnifiClient({ apiKey: process.env.UNIFI_API_KEY! })
 *
 * const hosts = await unifi.hosts.listAll()
 * if (hosts.isErr()) throw hosts.error
 * const sites = await unifi.connector.network(hosts.value[0].id).get('/v1/sites')
 * ```
 */
export class UnifiClient {
	/** Hosts (consoles and network servers) registered with the account. */
	readonly hosts: HostsResource
	/** Sites managed by those hosts. */
	readonly sites: SitesResource
	/** Devices grouped per host. */
	readonly devices: DevicesResource
	/** ISP/WAN metrics. */
	readonly ispMetrics: IspMetricsResource
	/** SD-WAN configurations and their status. */
	readonly sdWan: SdWanResource
	/** Proxy to Network/Protect/InnerSpace APIs running on a console. */
	readonly connector: ConnectorResource

	/**
	 * The underlying isolated hey-api client. Useful for interceptors or for
	 * escaping to raw generated SDK functions via `{ client }`.
	 */
	readonly instance: Client

	constructor(client: Client) {
		this.instance = client
		this.hosts = createHostsResource(client)
		this.sites = createSitesResource(client)
		this.devices = createDevicesResource(client)
		this.ispMetrics = createIspMetricsResource(client)
		this.sdWan = createSdWanResource(client)
		this.connector = createConnectorResource(client)
	}

	/**
	 * Update the API key (e.g. after rotation) without rebuilding the client.
	 */
	setApiKey(apiKey: string): void {
		setUnifiClientApiKey(this.instance, apiKey)
	}
}

/**
 * Create a {@link UnifiClient} with its own isolated hey-api instance.
 */
export function createUnifiClient(options: CreateUnifiClientOptions): UnifiClient {
	return new UnifiClient(createUnifiClientInstance(options))
}
