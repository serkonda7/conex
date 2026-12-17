## Conventions
- Tests: update existing tests for behavior changes. Add tests only when explicitly requested.
  - e2e requires `docker start conex-dev-db` and `CONEX_DATABASE_URL=postgres://conex:conex@localhost:5432/conex`
- Errors: return `better-result` Result, including in `*-api` facades.
  Only startup getters like `getConfig()`/`getDb()` throw on missing initialization.
- Shared contracts: Valibot schemas in `packages/shared/src/schemas.ts`.
  Server validates with `@hono/valibot-validator`, client shares the types.
  - `DeviceTypeYamlSchema`, port/type constants and port rules in `packages/shared/src/device_type/`
- API clients: publish `packages/{tanss,octoja,unifi}-api` separately to npm.
  - Conex uses `src/` via the `bun` export condition. Build, docs and coverage tooling is shared.
  - Release with version bump and `<package>@<version>` tag (`.github/workflows/publish-api.yml`)
- DB: Drizzle + Postgres (`bun:sql`) via `CONEX_DATABASE_URL` (`server/src/db/connection.ts`).
  Migrations in `server/drizzle/` run on startup.
- UI strings: _never_ hardcode user-visible text in the client.
  - Add keys to `client/src/i18n/{en,de}.ts`. Use `t('key', { param })` / `tp('plural.key', count)`.
  - Enum labels through `client/src/i18n/labels.ts`
- UI design: read and follow `docs/DESIGN.md`. Update for shared design changes only.
  Keep one-off page and app shell changes out.
- Hints: terse and actionable. Fragments fine. Skip filler and behavior users discover by trying.
