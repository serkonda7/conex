# Changelog
## 0.4.0
_2026-12-15_

- **breaking:** all `OctojaClient` / `OctojaAgentClient` methods now resolve to a [`better-result`](https://better-result.dev)
  `Result` (exported type `OctojaResult<T>`) instead of throwing: `Ok` with the response body, `Err` with an
  `OctojaApiError`. Replace `try/catch` with `result.isErr()` / `result.match(...)` / `Result.gen`. Network errors
  (and calls made with `throwOnError` configured) also end up as `Err`; methods without a response body resolve to
  `OctojaResult<void>`. `auth.login` & co. still store the access token on success; `auth.logout` clears it only
  on success
- **breaking:** `OctojaApiError` is now a `better-result` `TaggedError` (`_tag: 'OctojaApiError'`) with an optional
  `cause`
- new runtime dependency: `better-result`
- Update to Octoja API 1.1.1436
- New `octoja.wrapped` resource (`availability`, `byYear`)
- New `octoja.inventory` exports: `serviceInstallationsExport`, `softwareInstallationsExport`, `tagDevicesExport`

## 0.3.0
_2026-12-15_

- Source moved into the conex workspace; no API changes

## 0.2.0
- Update to Octoja API 1.1.1351
- New `octoja.mdm` resource (Apple MDM: devices, commands, managed apps, assisted enrollment,
  APNs push certificates, DEP and VPP) and `agent.mdm` for agent-initiated enrollment
- New methods: `assets.deletionWarnings`, `assets.outdatedAgents`,
  `configPackages.previewAppRemoval`, `configPackages.removeWithAppRemoval`,
  `customers.alarmHistory`, `patchManagement.cycles.resultsFailures`,
  `patchManagement.cycles.resultsFailedDevices` and `matchedLocations` on the
  autotask, codemeta, docbee, halopsa, inserve, itglue and odoo integrations
- **Breaking:** removed `customChecks.script`, `customPackages.versions.testDeploy` and
  `integrations.codemeta.partyLocations` (endpoints dropped from the API)

## 0.1.0
_unreleased_

- Initial release, generated from Octoja API 1.1.1013
- `createOctojaClient` / `OctojaClient`: technician facade over all non-agent routes,
  incl. `integrations.<vendor>` for 22 PSA/backup/security integrations
- `createAgentClient` / `OctojaAgentClient`: device-agent facade for `/api/agents/...`
- `auth.login` / `auth.refresh` store the access token on the client instance
- `OctojaApiError` thrown on non-2xx responses
