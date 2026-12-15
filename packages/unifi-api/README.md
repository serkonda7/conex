# unifi-api
[![CI][ci-badge]][ci-status]
[![npm version][npm-badge]][npm-link]
[![npm updated][npm-date-badge]][npm-link]

TypeScript client for the UniFi Site Manager API _(v1.0.0)_.

> **Disclaimer:**
> _unofficial_ client, not affiliated with or endorsed by Ubiquiti Inc.; UniFi and related trademarks belong to their owners.
> Requires a UniFi account and a Site Manager API key. Provided as-is, without warranty.


## 📦 Installation
```sh
bun install @serkonda7/unifi-api
```


## 🚀 Usage
Also check out the official UniFi Site Manager API docs: https://developer.ui.com/site-manager-api/

To create an API key, sign in at https://unifi.ui.com, and open the API section. All consoles owned by the account are reached

Site Manager endpoints are rate limited — a client that exceeds its limit receives HTTP 429 with a `Retry-After` header.

### Create the client
```ts
import { createUnifiClient } from '@serkonda7/unifi-api'

const unifi = createUnifiClient({
  apiKey: process.env.UNIFI_API_KEY!,
  // baseUrl defaults to https://api.ui.com
})
```

Each client owns an isolated instance, so auth can't leak between clients. Rotate the key later with `unifi.setApiKey(nextKey)`. `unifi.instance` exposes the underlying hey-api client (interceptors, raw SDK calls).

### Make requests
```ts
import { createUnifiClient } from '@serkonda7/unifi-api'

const unifi = createUnifiClient({ apiKey: process.env.UNIFI_API_KEY! })

// GET /v1/hosts — follows `nextToken` pagination automatically
const hosts = await unifi.hosts.listAll()
if (hosts.isErr()) {
  const { status, code, message, traceId, retryAfter } = hosts.error
  console.error(status, code, message, traceId, retryAfter)
} else {
  const hostId = hosts.value[0]?.id
  if (hostId) {
    // GET /v1/hosts/{id}
    const host = await unifi.hosts.get(hostId)

    // GET /v1/devices, filtered by host
    const devices = await unifi.devices.listAll({ hostIds: [hostId] })
  }
}

// GET /v1/sites
for await (const site of unifi.sites.iterate()) {
  if (site.isErr()) break // the failed page ends the iteration anyway
  console.log(site.value.siteId, site.value.hostId, site.value.isOwner)
}

// GET /v1/isp-metrics/{type}
const metrics = await unifi.ispMetrics.get('5m', { duration: '24h' })
```

Methods never throw: they resolve to a [`better-result`](https://better-result.dev) `Result` (exported type `UnifiResult<T>`), `Ok` with the response's `data` or `Err` with a `UnifiApiError` (fields `status`, `code`, `message`, `traceId`, `retryAfter`, `body`, `cause`; `status` is unset for network errors). List methods resolve to `{ data, nextToken }` pages, `iterate()` is an async generator that follows pagination and yields one `UnifiResult` per item (a failed page yields one `Err` and ends it), and `listAll()` collects all pages or the first `Err`.

Available resources:

| Resource | Methods | Endpoint(s) |
| --- | --- | --- |
| `hosts` | `list`, `iterate`, `listAll`, `get` | `GET /v1/hosts`, `GET /v1/hosts/{id}` |
| `sites` | `list`, `iterate`, `listAll` | `GET /v1/sites` |
| `devices` | `list`, `iterate`, `listAll` | `GET /v1/devices` |
| `ispMetrics` | `get`, `query` | `GET /v1/isp-metrics/{type}`, `POST /v1/isp-metrics/{type}/query` |
| `sdWan` | `list`, `get`, `status` | `GET /v1/sd-wan-configs`, `GET /v1/sd-wan-configs/{id}`, `GET /v1/sd-wan-configs/{id}/status` |
| `connector` | `get`, `post`, `put`, `patch`, `delete`, `request`, `forConsole`, `network`, `protect` | `* /v1/connector/consoles/{id}/{path}` |

Full method reference (regenerated via `bun run docs`): [`docs/unifi-client.html`](./docs/unifi-client.html).


## 🔌 Cloud connector
The connector proxies requests through api.ui.com to the local UniFi applications (Network, Protect, InnerSpace) running on a console. It requires console firmware ≥ 5.0.3 and is limited to 100 requests/minute per console, a 25 s timeout, and a 10 MB response body. The upstream response is passed through unchanged (it is not wrapped).

```ts
const hostId = '900A6F00301100000000074A6BA90000000007A3387E0000000063EC9853:123456789'

// GET /v1/connector/consoles/{hostId}/network/integration/v1/sites
const network = unifi.connector.network(hostId)
const sites = await network.get<{ data: { id: string; name: string }[] }>('/v1/sites') // UnifiResult

// GET /v1/connector/consoles/{hostId}/protect/integration/v1/meta/info
const info = await unifi.connector.protect(hostId).get('/v1/meta/info')

// Any other path, any method
await unifi.connector.post(hostId, `network/integration/v1/sites/${siteId}/...`, { /* body */ })
```

See the Network API docs at https://developer.ui.com/network and the Protect API docs at https://developer.ui.com/protect.


## 🧰 Generated SDK
The raw hey-api functions (`listHosts`, `getHostById`, `listSites`, `listDevices`, `getIspMetrics`, `queryIspMetrics`, `listSdWanConfigs`, `getSdWanConfigById`, `getSdWanConfigStatus`) are exported too. They return `{ data, error }` unions. Configure the shared singleton:

```ts
import { client, listHosts } from '@serkonda7/unifi-api'

client.setConfig({ auth: process.env.UNIFI_API_KEY! })

const { data, error } = await listHosts({ query: { pageSize: '50' } })
```

Note: the generated `connector*` functions cannot be used for real requests (the spec's wildcard path is not expanded) — use `unifi.connector` instead.


## 📜 License
The UniFi Site Manager API and its specification are provided by Ubiquiti Inc. under their terms.


<!-- links -->
[ci-badge]: https://github.com/serkonda7/conex/actions/workflows/ci.yml/badge.svg
[ci-status]: https://github.com/serkonda7/conex/actions/workflows/ci.yml
[npm-badge]: https://nodei.co/npm/@serkonda7/unifi-api.png?style=shields&data=v&color=blue
[npm-date-badge]: https://nodei.co/npm/@serkonda7/unifi-api.png?style=shields&data=u,d&color=blue
[npm-link]: https://www.npmjs.com/package/@serkonda7/unifi-api
