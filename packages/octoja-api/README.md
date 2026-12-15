# octoja-api
[![CI][ci-badge]][ci-status]
[![npm version][npm-badge]][npm-link]
[![npm updated][npm-date-badge]][npm-link]

TypeScript client for the Octoja RMM API _(v1.1.1436)_.

> **Disclaimer:**
> _unofficial_ client, not affiliated with or endorsed by Octoja; trademarks belong to their owners.
> Requires access to an Octoja instance. Provided as-is, without warranty.



## 📦 Installation
```sh
bun install octoja-api
```


## 🚀 Usage
The package ships three layers:

| Layer                 | Entry point                                           | Auth                               |
| --------------------- | ----------------------------------------------------- | ---------------------------------- |
| Technician/API facade | `createOctojaClient` → `OctojaClient`                 | user access token                  |
| Device-agent facade   | `createAgentClient` → `OctojaAgentClient`             | agent access token                 |
| Raw generated SDK     | `getCustomers`, `postAuthLogin`, ... (650+ functions) | `client` singleton or `{ client }` |

Facade methods never throw: they resolve to a [`better-result`](https://better-result.dev) `Result`
(exported type `OctojaResult<T>`), `Ok` with the response body or `Err` with an `OctojaApiError`
(also for network errors, then `status` is unset).

### Authenticate
Octoja issues short-lived bearer tokens from `POST /api/auth/login`. The facades send them as
`Authorization: Bearer <token>`; `auth.login` / `auth.refresh` store the new access token on the
client automatically.

```ts
import { createOctojaClient } from 'octoja-api'

const octoja = createOctojaClient({ baseUrl: 'https://acme.eu1.octoja.cloud' })

const login = await octoja.auth.login({
  mailAddress: process.env.OCTOJA_USER!,
  password: process.env.OCTOJA_PASS!,
  // totp: '123456', // when 2FA is enabled
})
if (login.isErr()) throw login.error
const { refreshToken, expiresIn } = login.value

// later, before the access token expires:
await octoja.auth.refresh(refreshToken)
```

Already have a token? Pass it directly: `createOctojaClient({ baseUrl, token })`, and rotate it
with `octoja.setToken(nextToken)`.

### Make requests
```ts
import { Result } from 'better-result'
import { createOctojaClient } from 'octoja-api'

const octoja = createOctojaClient({ baseUrl: 'https://acme.eu1.octoja.cloud', token })

// GET /api/customers?search=acme
const customers = await octoja.customers.list({ search: 'acme' })
if (customers.isErr()) {
  console.error(customers.error.message, customers.error.status, customers.error.body)
}

// Chain calls; the first Err short-circuits
const dashboard = await Result.gen(async function* () {
  const [first] = yield* Result.await(octoja.customers.list({ search: 'acme' }))
  // GET /api/customers/{id}/dashboard
  return octoja.customers.dashboard(first.id)
})

// Integrations are grouped per vendor
const jira = await octoja.integrations.jira.settings()
```

Full method reference (regenerated via `bun run docs`): [`docs/octoja-client.html`](./docs/octoja-client.html).


## 🤖 Device-agent client
`/api/agents/...` routes called by the installed Octoja agent (check results, inventory reports,
patch results, agent tickets, ...) are grouped in a separate client, so agent and technician
tokens never share an instance.

```ts
import { createAgentClient } from 'octoja-api'

const agent = createAgentClient({ baseUrl: 'https://acme.eu1.octoja.cloud' })
await agent.auth.login({ agentId, secret })

const assignments = await agent.checkAssignments.list()
```

Full method reference: [`docs/agent-client.html`](./docs/agent-client.html).


## 🧰 Raw SDK
Every operation is also exported as a generated function. Pass `{ client }` to use a facade's
isolated instance, or configure the shared singleton:

```ts
import { client, getCustomers } from 'octoja-api'

client.setConfig({
  baseUrl: 'https://acme.eu1.octoja.cloud',
  headers: { Authorization: `Bearer ${token}` },
})

const { data, error } = await getCustomers({ query: { search: 'acme' } })
```


## 📜 License
The Octoja API and specification are proprietary to their respective owners.


[ci-badge]: https://github.com/serkonda7/conex/actions/workflows/ci.yml/badge.svg
[ci-status]: https://github.com/serkonda7/conex/actions/workflows/ci.yml
[npm-badge]: https://nodei.co/npm/octoja-api.png?style=shields&data=v&color=blue
[npm-date-badge]: https://nodei.co/npm/octoja-api.png?style=shields&data=u,d&color=blue
[npm-link]: https://www.npmjs.com/package/octoja-api
