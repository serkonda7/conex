import type { Client, Config } from '../generated/client/types.gen'
import { createClientInstance, setClientApiKey } from '../shared/client'

/** Options for creating a UniFi Site Manager client. */
export interface CreateUnifiClientOptions {
	/**
	 * API key created in unifi.ui.com under **API** and sent in the
	 * `X-API-Key` header.
	 *
	 * An organization key can access every console in the organization;
	 * a personal key can only access consoles owned by the key's account.
	 */
	apiKey: string
	/**
	 * Override the API base URL. Defaults to `https://api.ui.com`.
	 */
	baseUrl?: string
	/**
	 * Custom fetch implementation. Defaults to `globalThis.fetch`.
	 */
	fetch?: typeof fetch
	/**
	 * Extra hey-api client config merged over the defaults.
	 */
	config?: Omit<Config, 'baseUrl' | 'auth' | 'fetch'>
}

/**
 * Create an isolated hey-api client pre-configured for the Site Manager API.
 */
export function createUnifiClientInstance(options: CreateUnifiClientOptions): Client {
	return createClientInstance(options)
}

/**
 * Update the API key of a Site Manager client instance (e.g. after rotation).
 */
export function setUnifiClientApiKey(client: Client, apiKey: string): void {
	setClientApiKey(client, apiKey)
}
