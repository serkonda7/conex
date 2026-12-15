# Changelog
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
