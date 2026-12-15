import type { Client } from '../generated/client/types.gen'
import {
	type CreateTanssClientOptions,
	createTanssClientInstance,
	setTanssClientToken,
} from './client'
import { createDevicesResource, type DevicesResource } from './resources/devices'
import { createEmployeesResource, type EmployeesResource } from './resources/employees'
import { createManufacturersResource, type ManufacturersResource } from './resources/manufacturers'
import { createOffersResource, type OffersResource } from './resources/offers'
import { createSupportsResource, type SupportsResource } from './resources/supports'
import { createTagsResource, type TagsResource } from './resources/tags'
import { createTicketsResource, type TicketsResource } from './resources/tickets'

export type { CreateTanssClientOptions } from './client'
export { createTanssClientInstance, setTanssClientToken } from './client'

/**
 * Namespaced facade over generated `/api/v1/...` endpoints that authenticate
 * with a normal user session token.
 *
 * Obtain an instance via `createTanssClient({ baseUrl, token })`.
 *
 * All methods resolve to a `TanssResult<T>` (a `better-result` `Result`)
 * holding the success body or a `TanssApiError`; they never throw.
 *
 * ```ts
 * import { createTanssClient } from 'tanss-api'
 *
 * const tanss = createTanssClient({
 *   baseUrl: 'https://tanss.example.com',
 *   token: apiKey, // from postApiV1Login
 * })
 *
 * const pc = await tanss.devices.pcs.get(123)
 * if (pc.isOk()) {
 *   await tanss.devices.pcs.update(123, { ...pc.value.content, description: 'Updated' })
 * }
 * ```
 */
export class TanssClient {
	readonly devices: DevicesResource
	readonly employees: EmployeesResource
	readonly manufacturers: ManufacturersResource
	readonly offers: OffersResource
	readonly supports: SupportsResource
	readonly tags: TagsResource
	readonly tickets: TicketsResource

	/**
	 * The underlying isolated hey-api client. Useful for interceptors or
	 * escaping to raw generated SDK functions via `{ client }`.
	 */
	readonly instance: Client

	constructor(client: Client) {
		this.instance = client
		this.devices = createDevicesResource(client)
		this.employees = createEmployeesResource(client)
		this.manufacturers = createManufacturersResource(client)
		this.offers = createOffersResource(client)
		this.supports = createSupportsResource(client)
		this.tags = createTagsResource(client)
		this.tickets = createTicketsResource(client)
	}

	/**
	 * Update the user token (e.g. after re-login) without rebuilding the client.
	 */
	setToken(token: string): void {
		setTanssClientToken(this.instance, token)
	}
}

/**
 * Create a {@link TanssClient} with its own isolated hey-api instance.
 */
export function createTanssClient(options: CreateTanssClientOptions): TanssClient {
	return new TanssClient(createTanssClientInstance(options))
}
