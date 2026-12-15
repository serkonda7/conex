import { expect, test } from 'bun:test'
import { UnifiApiError } from '../shared/errors'
import { createUnifiClient } from './index'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers },
	})
}

/** Build a fetch implementation from a handler that receives the Request. */
function mockFetch(handler: (request: Request) => Promise<Response>): typeof fetch {
	return ((input: RequestInfo | URL) => handler(input as Request)) as typeof fetch
}

test('hosts.get sends the API key and returns the envelope data', async () => {
	const requests: Request[] = []
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async (req) => {
			requests.push(req)
			return jsonResponse({ data: { id: 'abc:1', type: 'console' }, httpStatusCode: 200 })
		}),
	})

	const host = (await unifi.hosts.get('abc:1')).unwrap()
	expect(host.id).toBe('abc:1')
	expect(requests).toHaveLength(1)
	const request = requests[0]
	expect(request.method).toBe('GET')
	expect(request.url).toBe('https://api.ui.com/v1/hosts/abc%3A1')
	expect(request.headers.get('X-API-Key')).toBe('test-key')
})

test('hosts.listAll follows nextToken across two pages', async () => {
	const requests: Request[] = []
	let page = 0
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async (req) => {
			requests.push(req)
			page += 1
			if (page === 1) {
				return jsonResponse({ data: [{ id: '1' }], nextToken: 'token' })
			}
			return jsonResponse({ data: [{ id: '2' }] })
		}),
	})

	const hosts = (await unifi.hosts.listAll()).unwrap()
	expect(hosts.map((host) => host.id)).toEqual(['1', '2'])
	expect(requests).toHaveLength(2)
	expect(new URL(requests[1].url).searchParams.get('nextToken')).toBe('token')
})

test('devices.list puts host ids and page size in the query', async () => {
	const requests: Request[] = []
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async (req) => {
			requests.push(req)
			return jsonResponse({ data: [] })
		}),
	})

	await unifi.devices.list({ hostIds: ['a', 'b'], pageSize: 10 })
	const query = new URL(requests[0].url).searchParams
	expect(query.getAll('hostIds[]')).toEqual(['a', 'b'])
	expect(query.get('pageSize')).toBe('10')
})

test('connector.network sends the proxied URL, query and API key', async () => {
	const requests: Request[] = []
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async (req) => {
			requests.push(req)
			return jsonResponse([{ _id: 'site-1' }])
		}),
	})

	const result = await unifi.connector.network('host:1').get('/v1/sites', { query: { limit: 5 } })
	expect(result.unwrap()).toEqual([{ _id: 'site-1' }])
	const request = requests[0]
	expect(request.method).toBe('GET')
	expect(request.url).toBe(
		'https://api.ui.com/v1/connector/consoles/host%3A1/network/integration/v1/sites?limit=5',
	)
	expect(request.headers.get('X-API-Key')).toBe('test-key')
})

test('connector.post sends a JSON body and sets Content-Type', async () => {
	const requests: Request[] = []
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async (req) => {
			requests.push(req)
			return jsonResponse({ ok: true })
		}),
	})

	await unifi.connector.post('h', 'network/x', { a: 1 })
	const request = requests[0]
	expect(request.method).toBe('POST')
	expect(request.url).toBe('https://api.ui.com/v1/connector/consoles/h/network/x')
	expect(request.headers.get('Content-Type')).toBe('application/json')
	expect(await request.text()).toBe('{"a":1}')
})

test('a 429 response returns a detailed UnifiApiError', async () => {
	const unifi = createUnifiClient({
		apiKey: 'test-key',
		fetch: mockFetch(async () =>
			jsonResponse(
				{
					code: 'rate_limit',
					httpStatusCode: 429,
					message: 'rate limit exceeded',
					traceId: 't1',
				},
				429,
				{ 'Retry-After': '5' },
			),
		),
	})

	const result = await unifi.sites.list()
	if (result.isOk()) {
		throw new Error('expected an Err')
	}
	const error = result.error
	expect(error).toBeInstanceOf(UnifiApiError)
	expect(error._tag).toBe('UnifiApiError')
	expect(error.status).toBe(429)
	expect(error.code).toBe('rate_limit')
	expect(error.traceId).toBe('t1')
	expect(error.retryAfter).toBe(5)
	expect(error.message).toBe('sites.list failed with status 429: rate limit exceeded')
})
