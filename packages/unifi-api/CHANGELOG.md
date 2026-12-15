# Changelog
## 0.3.0
_unreleased_

- **breaking:** all `UnifiClient` methods now resolve to a [`better-result`](https://better-result.dev) `Result`
  (exported type `UnifiResult<T>`) instead of throwing: `Ok` with the payload, `Err` with a `UnifiApiError`.
  Replace `try/catch` with `result.isErr()` / `result.match(...)` / `Result.gen`. Network errors also end up as `Err`
- **breaking:** `iterate()` yields one `UnifiResult` per item; a failed page yields one `Err` and ends the
  iteration. `listAll()` resolves to the first `Err` instead of throwing
- **breaking:** `UnifiApiError` is now a `better-result` `TaggedError` (`_tag: 'UnifiApiError'`) with an optional
  `cause`; `code`, `traceId` and `retryAfter` are unchanged
- new runtime dependency: `better-result`

## 0.2.0
_2026-12-15_

- Source moved into the conex workspace; no API changes

## 0.1.0
_unreleased_

- Initial release
- generated SDK for UniFi Site Manager API 1.0.0
- `createUnifiClient` / `UnifiClient` facade with `hosts`, `sites`, `devices`, `ispMetrics`, `sdWan` and `connector`
