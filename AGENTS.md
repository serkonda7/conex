## Conventions
- Tests:
  - Update existing tests to reflect behavior changes.
  - Add tests only when explicitly requested; otherwise, ask for confirmation.
  - Running e2e tests requires `docker start conex-dev-db` and `CONEX_DATABASE_URL=postgres://conex:conex@localhost:5432/conex`
- Errors: use `better-result` Result, not throw (request-path and service code
  must return `Result<T, Error>`; only process-startup getters like
  `getConfig()`/`getDb()` throw on missing initialization).
- Shared contracts: Valibot schemas live in `packages/shared/src/schemas.ts`; server
  validates with `@hono/valibot-validator`, client uses the same types.
- Device-type schema: `DeviceTypeYamlSchema`, the port and type constants and the port
  rules live in `packages/shared/src/device_type/`.
- API clients: `packages/{tanss,octoja,unifi}-api` are published to npm on
  their own. Conex uses their `src/` (via the `bun` export condition), so a
  client change and its use in conex land in the same commit. Release with a
  version bump, a `CHANGELOG.md` entry and a `<package>@<version>` tag
  (`.github/workflows/publish-api.yml`).
  Facade methods return a `better-result` `Result` (`TanssResult`,
  `OctojaResult`, `UnifiResult`) and never throw. Build, docs and coverage
  tooling is shared: `scripts/{build-api,api-docs,api-coverage}.ts` and
  `packages/tsconfig.api{,-build}.json`.
- DB: `drizzle-orm` + Postgres (Bun's built-in `bun:sql` driver), migrations in
  `server/drizzle/`, auto-run on startup; connection via `CONEX_DATABASE_URL`
  (see `server/src/db/connection.ts`).
- UI strings: never hardcode user-visible text in the client; add a key to
  `client/src/i18n/en.ts` and matching entry to `de.ts`,
  then use `t('key', { param })` / `tp('plural.key', count)`.
  Enum display values go through `client/src/i18n/labels.ts`.
- Design decisions: read `docs/design/decisions/` before UI changes and follow
  the accepted decisions there. Decisions exist to keep pages consistent: record
  a new numbered file only for a convention every page must follow (e.g. button
  order, paging), not for a one-off change to a single page or the app shell.
  To reverse one, add a new decision that replaces it; one that turns out not
  to be such a convention may be trimmed or deleted directly.
- Hints (tooltips, field hints): terse and actionable, fragments fine, no filler
  words (e.g. `Shift: free angle`). Only what the user needs to act; no
  exhaustive lists, internals or behavior discovered by trying.
