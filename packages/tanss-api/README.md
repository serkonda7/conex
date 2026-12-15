# tanss-api
[![CI][ci-badge]][ci-status]
[![npm version][npm-badge]][npm-link]
[![npm updated][npm-date-badge]][npm-link]

TypeScript client for the TANSS API _(v10.18.0)_.

> **Disclaimer:**
> _unofficial_ client, not affiliated with or endorsed by TANSS or HUCK IT GmbH; trademarks belong to their owners.
> Requires access to a TANSS installation with appropriate API permissions. Provided as-is, without warranty.


## 📦 Installation
```sh
bun install tanss-api
```


## 🚀 Usage
Also check out the TANSS API docs: https://api-doc.tanss.de/#description/introduction


### Configure the client
```ts
import { client } from 'tanss-api'

client.setConfig({
  baseUrl: 'https://tanssserver.example.com'
})
```

### Authenticate
```ts
import { postApiV1Login, client } from 'tanss-api'

const { data } = await postApiV1Login({
  body: {
    username: process.env.TANSS_USER!,
    password: process.env.TANSS_PASS!,
  },
  // `baseUrl` can also be set per-request instead of via setConfig
  baseUrl: 'https://tanssserver.example.com',
})

// `apiKey` already includes the literal `Bearer ` prefix — send it verbatim.
client.setConfig({ auth: data!.content.apiKey })
```

### Make requests
```ts
import { getApiV1TicketsOwn, putApiV1TicketsTicketId, type Ticket } from 'tanss-api'

// GET /api/v1/tickets/own
const { data, error } = await getApiV1TicketsOwn()

if (error) {
  console.error(error)
} else {
  for (const ticket of data!) {
    console.log(ticket.id, ticket.subject)
  }
}

// Update a ticket — path params go in `path`, query in `query`, payload in `body`
await putApiV1TicketsTicketId({
  path: { ticketId: 42 },
  body: { stateId: 5 },
  throwOnError: true, // reject on non-2xx instead of returning { error }
})
```


## 🏭 ERP integrations
For the `/api/erp/v1/...` and `/api/v1/erp/...` endpoints, use the namespaced
ERP client instead of the raw generated functions. It groups all 40+ ERP
operations into resources (`companies`, `employees`, `tickets`, ...) and never
throws: every method resolves to a [`better-result`](https://better-result.dev)
`Result` (exported as `TanssResult<T>`) holding either the response body or a
`TanssApiError`.

> Requires a dedicated API token bound to an external API role of `ERP`,
> `CENTRON`, or `SYSTEMHAUS_ONE` — a normal user login token will NOT work.
> The token already includes the literal `Bearer ` prefix, send it verbatim.

### Configure the ERP client
```ts
import { createErpClient } from 'tanss-api'

const erp = createErpClient({
  baseUrl: 'https://tanssserver.example.com',
  token: process.env.TANSS_ERP_TOKEN!,
})
```

Unlike the shared `client` singleton, each ERP client owns an isolated
instance, so auth from other API areas can't leak into ERP requests.
Rotate the token later with `erp.setToken(nextToken)`.

### Make requests
```ts
import { createErpClient } from 'tanss-api'

const erp = createErpClient({
  baseUrl: 'https://tanssserver.example.com',
  token: process.env.TANSS_ERP_TOKEN!,
})

// GET /api/erp/v1/companies/{id}
const company = await erp.companies.get(42)

if (company.isErr()) {
  // TanssApiError: message, status?, body, request?, response?
  console.error(company.error.message, company.error.status, company.error.body)
} else {
  console.log(company.value.content)
}

// Other ways to consume a result
const matches = await erp.companies.searchByDisplayId('C-10042')
const list = matches.unwrapOr({ content: [] }) // fallback on error
const count = matches.match({ ok: (m) => m.content?.length ?? 0, err: () => 0 })
```

Chain several calls with `Result.gen` from `better-result`; the first error
short-circuits and becomes the result:

```ts
import { Result } from 'better-result'

const ticket = await Result.gen(async function* () {
  // Map ticket states/types before creating tickets via the sync
  const statuses = yield* Result.await(erp.tickets.statuses())
  const types = yield* Result.await(erp.tickets.types())

  // POST /api/erp/v1/tickets
  const created = yield* Result.await(erp.tickets.create({
    // ... TicketSaveWritable fields, using statuses / types
  }))
  return Result.ok(created.content)
})
```

Available resources: `companies`, `employees`, `departments`, `categories`,
`types`, `tickets`, `customers` (incl. `invoices`), `accountingTypes`,
`checklists`, and `catalog` (`projects`, `stocks`).

Full method reference (regenerated via `bun run docs`): [`docs/erp-client.html`](./docs/erp-client.html).


## 🖥️ User-token client
`/api/v1/...` routes that authenticate with a normal user session token are
grouped in a separate client, so ERP and user tokens never share an instance.
It behaves like the ERP client: every method resolves to a
`TanssResult<T>` with the response body or a `TanssApiError`, and never throws.

```ts
import { Result } from 'better-result'
import { createTanssClient, postApiV1Login } from 'tanss-api'

const { data } = await postApiV1Login({
  body: { username: process.env.TANSS_USER!, password: process.env.TANSS_PASS! },
  baseUrl: 'https://tanssserver.example.com',
})

const tanss = createTanssClient({
  baseUrl: 'https://tanssserver.example.com',
  token: data!.content.apiKey,
})

// GET + PUT /api/v1/pcs/{pcId}
const pc = await tanss.devices.pcs.get(123)
if (pc.isOk()) {
  await tanss.devices.pcs.update(123, { ...pc.value.content, description: 'Updated' })
}

// Create a ticket, attach files and fetch a one-time download link
const link = await Result.gen(async function* () {
  const { content: ticket } = yield* Result.await(
    tanss.tickets.create({ companyId: 1, remitterId: 2, title: 'Printer broken' }),
  )
  yield* Result.await(tanss.tickets.upload(ticket!.id!, [{ file: pdf, description: 'Report' }, screenshot]))
  const docs = yield* Result.await(tanss.tickets.documents.list(ticket!.id!))
  return tanss.tickets.documents.downloadLink(ticket!.id!, docs.content![0]!.id!)
})
```

Available resources: `devices` (`pcs`, `peripheries`, `components`),
`employees` (incl. `settings`, `skills`, `template`, `avatars`, `departments`,
`links`, `salutations`, `titles`), `tickets` (incl. `documents`, `screenshots`),
`tags`, `manufacturers`, `supports` and `offers` (ERP selections).

Full method reference: [`docs/tanss-client.html`](./docs/tanss-client.html).


## 📜 License
TANSS API and specification are licensed under a proprietary license by [HUCK IT GmbH][huck-imprint].


<!-- links -->
[ci-badge]: https://github.com/serkonda7/conex/actions/workflows/ci.yml/badge.svg
[ci-status]: https://github.com/serkonda7/conex/actions/workflows/ci.yml
[npm-badge]: https://nodei.co/npm/tanss-api.png?style=shields&data=v&color=blue
[npm-date-badge]: https://nodei.co/npm/tanss-api.png?style=shields&data=u,d&color=blue
[npm-link]: https://www.npmjs.com/package/tanss-api
[huck-imprint]: https://www.tanss.de/en/imprint
