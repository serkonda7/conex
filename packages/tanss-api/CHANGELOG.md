# Changelog
## Unreleased

- `TanssClient.tickets`: `history` (comments, supports and mails) and `comment`

## 0.8.0
_2026-12-15_

- update to TANSS API 10.19.0 (`openapi/10.19.0.yaml`): checklists `createNewVersion/{checklistId}` replaced by
  `POST /api/v1/checklists/{id}/draft` and `/publish` (`postApiV1ChecklistsIdDraft`, `postApiV1ChecklistsIdPublish`)

## 0.7.0
_2026-12-15_

- Source moved into the conex workspace; no API changes

## 0.6.0
_2026-12-09_

- **breaking:** all `TanssClient` / `TanssErpClient` methods now resolve to a [`better-result`](https://better-result.dev)
  `Result` (exported type `TanssResult<T>`) instead of throwing: `Ok` with the response body, `Err` with a
  `TanssApiError`. Replace `try/catch` with `result.isErr()` / `result.match(...)` / `Result.gen`. Network errors
  (and calls made with `throwOnError` configured) also end up as `Err`; methods without a response body resolve to
  `TanssResult<void>`
- `TanssApiError` is now a `better-result` `TaggedError` (`_tag: 'TanssApiError'`) with an optional `cause`;
  its constructor and `instanceof` checks are unchanged
- new runtime dependency: `better-result`
- `TanssClient.tickets`: `create`, `get`, `list`, `upload` (files with optional per-file descriptions and `internal`
  flag), plus `documents` / `screenshots` sub-resources with `list` and `downloadLink`
- `TanssClient.tags`: `list`, `assign`
- `TanssClient.manufacturers`: `list`
- `TanssClient.supports`: `list`
- **fix:** `TanssErpClient.tickets.upload` now sends one (empty) `descriptions` part per file for multi-file uploads
  without descriptions — TANSS rejected those with `400`. It additionally accepts plain `Blob`/`File`s or
  `{ file, description }` entries and an `{ internal }` option; the raw body form still works

## 0.5.0
_2026-12-07_

- updated `openapi/10.18.0.yaml` (adds e.g. `POST /api/v1/employees`, employee settings / skills / templates,
  company documents, vacation requests, …) and regenerated the SDK
- **breaking:** generated SDK functions no longer in the spec were removed:
  `*ApiV1Holidays*` (now under `/api/v1/holidays/models/{modellId}/entries`),
  `*ApiSystemhausOneV1ExternalIds` (now `*ApiErpV1ExternalIds`), `*ApiV1Bankaccounts*`, `*ApiV1ConfigValues*`
- `TanssClient.employees` for `/api/v1/employees/...`: `create`, `get`, `update`, `remove`, `properties`,
  `licenseStatus`, `additionalEmails`, `vcard`, `technicians`, `birthdays`, `ownState`,
  `notWantedTechnicianAndVacationInfo`, `removeReachability`, plus `settings`, `skills`, `template`,
  `avatars`, `departments`, `links`, `salutations` and `titles` sub-resources

## 0.4.0
_2026-10-05_

- update to TANSS API 10.18.0
- new endpoints:
  - `postApiErpV1Invoices`
  - `postApiErpV1TicketsTicketIdComments`
  - `postApiDeviceManagementV1Documents`, `postApiDeviceManagementV1DocumentsIdFile`
  - `postApiV1EmployeesDepartments`
  - `deleteApiV1SupportsSupportId`
  - `getApiV1Cars`
- new `createTanssClient` / `TanssClient` for `/api/v1/...` routes that use a user session token,
  with `devices` (`pcs`, `peripheries`, `components`) and `offers`
- `ErpApiError` renamed to `TanssApiError` (thrown by both clients); `ErpApiError` remains as a deprecated alias

### Migration notes
The following generated SDK functions were removed or replaced:

| Removed | Replacement |
| --- | --- |
| `getApiV1OfferOfferId`, `putApiV1OfferOfferId`, `deleteApiV1OfferOfferId` | `getApiV1OffersOfferId`, `putApiV1OffersOfferId`, `deleteApiV1OffersOfferId` |
| `getApiV1OffersPdfOfferId` | `getApiV1OffersPdfOfferIdWorkflowId` |
| `putApiV1TicketBoardPanel` | `putApiV1TicketBoardPanelId` (panel id moved into the path) |
| `getApiV1TicketBoardProjectGlobalPanels` | `getApiV1TicketBoardGlobalPanels` |
| `postApiV1VacationRequestsVacationDays` | `putApiV1VacationRequestsVacationDays` |
| `getApiV1SearchApiV1Search{Devices,Employees,Knowledgebase,Mailaccounts,Supports,Tickets}` | `putApiV1Search` (global search) |
| `postApiV1Cars`, `putApiV1CarsId`, `deleteApiV1CarsId` | — (read-only: `getApiV1Cars`, `getApiV1CarsId`) |
| `getApiV1ChecklistEventsId` | — |
| `getApiV1EmployeesApiV1EmployeesFreelancersCompanyId` | — |
| `getApiV1TasksSeries`, `postApiV1TasksSeries` | — (`postApiV1TasksSeriesNext` remains) |
| `getApiV1TemplatesSupportProfileConvertId` | — |
| `getApiV1TimelineOutlookSync` | — |
| `getApiV1VouchersId`, `postApiV1VouchersId` | — |

`erp.offers` moved to the new user-token client: use `createTanssClient({ baseUrl, token })`
with a user session token and call `tanss.offers.*` instead.


## 0.3.0
_2026-09-29_

- split `erp.customers.list()` into `erp.customers.listAll()` and `erp.customers.listModified(timestamp)`
- simple docs generator


## 0.2.1
_2026-09-18_

- Re-release of 0.2.0 with fixed npm publishing


## 0.2.0
_2026-09-15_

- erp: improve route abstractions
- dependency updates


## 0.1.0
_2026-07-23_

- Initial release
