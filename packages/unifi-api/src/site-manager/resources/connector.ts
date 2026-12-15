import type { Client } from '../../generated/client/types.gen'
import { toResult, type UnifiResult } from '../../shared/result'

/** HTTP methods supported by the connector proxy. */
export type ConnectorMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** Per-request options for a connector call. */
export interface ConnectorRequestOptions {
	/** Query parameters appended to the upstream path. */
	query?: Record<string, unknown>
	/** Request body; objects are JSON-serialized by the client. */
	body?: unknown
	/** Extra headers; `Content-Type` defaults to `application/json` with a body. */
	headers?: Record<string, string>
}

function joinPath(prefix: string, path: string): string {
	const base = prefix.replace(/\/+$/, '')
	const suffix = path.replace(/^\/+/, '')
	if (base === '') {
		return suffix
	}
	return suffix === '' ? base : `${base}/${suffix}`
}

async function rawRequest<T>(
	client: Client,
	method: ConnectorMethod,
	consoleId: string,
	path: string,
	options: ConnectorRequestOptions = {},
): Promise<UnifiResult<T>> {
	const url = `/v1/connector/consoles/${encodeURIComponent(consoleId)}/${path.replace(/^\/+/, '')}`
	const headers: Record<string, string> = { ...options.headers }
	if (
		options.body !== undefined &&
		!Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')
	) {
		headers['Content-Type'] = 'application/json'
	}
	const result = await toResult(
		client.request({
			method,
			url,
			query: options.query,
			body: options.body,
			headers,
			security: [{ name: 'X-API-Key', type: 'apiKey' }],
		}),
		`connector.${method.toLowerCase()}`,
	)
	return result as UnifiResult<T>
}

/**
 * Proxy arbitrary HTTP requests to Network, Protect or InnerSpace APIs on a
 * console. The upstream response is passed through as-is: it is NOT wrapped
 * in a Site Manager envelope.
 *
 * The generated connector helpers cannot be used because their URL is the
 * literal `/v1/connector/consoles/{id}/*path` and they do not allow query
 * parameters, so this resource calls `client.request()` directly.
 *
 * Requirements and limits of the upstream proxy:
 * - Console firmware must be >= 5.0.3.
 * - 100 requests per minute per console.
 * - 25 second timeout for each proxied request.
 * - 10 MB maximum response body.
 *
 * API documentation: https://developer.ui.com/network and
 * https://developer.ui.com/protect.
 *
 * ```ts
 * await unifi.connector.network(hostId).get('/v1/sites')
 * // GET /v1/connector/consoles/{hostId}/network/integration/v1/sites
 * ```
 */
export function createConnectorResource(client: Client) {
	function request<T>(
		method: ConnectorMethod,
		consoleId: string,
		path: string,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return rawRequest<T>(client, method, consoleId, path, options)
	}

	function get<T>(
		consoleId: string,
		path: string,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return request<T>('GET', consoleId, path, options)
	}

	function post<T>(
		consoleId: string,
		path: string,
		body?: unknown,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return request<T>(
			'POST',
			consoleId,
			path,
			body === undefined ? options : { ...options, body },
		)
	}

	function put<T>(
		consoleId: string,
		path: string,
		body?: unknown,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return request<T>(
			'PUT',
			consoleId,
			path,
			body === undefined ? options : { ...options, body },
		)
	}

	function patch<T>(
		consoleId: string,
		path: string,
		body?: unknown,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return request<T>(
			'PATCH',
			consoleId,
			path,
			body === undefined ? options : { ...options, body },
		)
	}

	function remove<T>(
		consoleId: string,
		path: string,
		options?: ConnectorRequestOptions,
	): Promise<UnifiResult<T>> {
		return request<T>('DELETE', consoleId, path, options)
	}

	function forConsole(consoleId: string, prefix = '') {
		const at = (path: string): string => joinPath(prefix, path)
		return {
			/** Send an arbitrary method to this console under `prefix`. */
			request<T>(
				method: ConnectorMethod,
				path: string,
				options?: ConnectorRequestOptions,
			): Promise<UnifiResult<T>> {
				return request<T>(method, consoleId, at(path), options)
			},
			/** GET a path on this console under `prefix`. */
			get<T>(path: string, options?: ConnectorRequestOptions): Promise<UnifiResult<T>> {
				return get<T>(consoleId, at(path), options)
			},
			/** POST a body to a path on this console under `prefix`. */
			post<T>(
				path: string,
				body?: unknown,
				options?: ConnectorRequestOptions,
			): Promise<UnifiResult<T>> {
				return post<T>(consoleId, at(path), body, options)
			},
			/** PUT a body to a path on this console under `prefix`. */
			put<T>(
				path: string,
				body?: unknown,
				options?: ConnectorRequestOptions,
			): Promise<UnifiResult<T>> {
				return put<T>(consoleId, at(path), body, options)
			},
			/** PATCH a body on this console under `prefix`. */
			patch<T>(
				path: string,
				body?: unknown,
				options?: ConnectorRequestOptions,
			): Promise<UnifiResult<T>> {
				return patch<T>(consoleId, at(path), body, options)
			},
			/** DELETE a path on this console under `prefix`. */
			delete<T>(path: string, options?: ConnectorRequestOptions): Promise<UnifiResult<T>> {
				return remove<T>(consoleId, at(path), options)
			},
		}
	}

	return {
		/** Send an arbitrary HTTP method through the connector proxy. */
		request,
		/** GET an arbitrary upstream path on a console. */
		get,
		/** POST a JSON body to an arbitrary upstream path on a console. */
		post,
		/** PUT a JSON body to an arbitrary upstream path on a console. */
		put,
		/** PATCH a JSON body on an arbitrary upstream path on a console. */
		patch,
		/** DELETE an arbitrary upstream path on a console. */
		delete: remove,
		/**
		 * Bind all connector methods to one console and prepend `prefix` to
		 * every path (joined with a single `/`).
		 */
		forConsole,
		/**
		 * Connector scoped to the Network integration API of a console.
		 *
		 * ```ts
		 * await unifi.connector.network(hostId).get('/v1/sites')
		 * // GET /v1/connector/consoles/{hostId}/network/integration/v1/sites
		 * ```
		 */
		network(consoleId: string) {
			return forConsole(consoleId, 'network/integration')
		},
		/**
		 * Connector scoped to the Protect integration API of a console.
		 */
		protect(consoleId: string) {
			return forConsole(consoleId, 'protect/integration')
		},
	}
}

export type ConnectorResource = ReturnType<typeof createConnectorResource>
