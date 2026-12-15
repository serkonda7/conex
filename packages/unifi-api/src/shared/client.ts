import { createClient } from '../generated/client/client.gen'
import type { Client, Config } from '../generated/client/types.gen'

/** Base URL of the UniFi Site Manager API. */
export const DEFAULT_BASE_URL = 'https://api.ui.com'

/** Options used to build an isolated hey-api client instance. */
export interface ClientInstanceOptions {
	/** API key sent in the `X-API-Key` header. */
	apiKey: string
	/** Override the API base URL. Defaults to {@link DEFAULT_BASE_URL}. */
	baseUrl?: string
	/** Custom fetch implementation. Defaults to `globalThis.fetch`. */
	fetch?: typeof fetch
	/** Extra hey-api client config merged over the defaults. */
	config?: Omit<Config, 'baseUrl' | 'auth' | 'fetch'>
}

/**
 * Create an isolated hey-api client instance.
 *
 * Unlike the generated `client` singleton, the returned instance is not
 * shared with other API areas, so `setConfig` calls elsewhere cannot leak an
 * API key into its requests (or vice versa).
 */
export function createClientInstance(options: ClientInstanceOptions): Client {
	const { apiKey, baseUrl = DEFAULT_BASE_URL, fetch, config } = options
	return createClient({
		...config,
		baseUrl,
		auth: apiKey,
		...(fetch !== undefined ? { fetch } : {}),
	})
}

/**
 * Update the API key of a client instance (e.g. after rotation).
 */
export function setClientApiKey(client: Client, apiKey: string): void {
	client.setConfig({ auth: apiKey })
}
