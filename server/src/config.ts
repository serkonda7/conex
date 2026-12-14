import fs from 'node:fs'
import { Result } from 'better-result'
import { formatValibotIssues, INTEGRATION_MODES } from 'shared/src/schemas'
import * as v from 'valibot'
import { getTrimmedEnv } from './util/server_root'

/**
 * Schema definition of config file structure and fields.
 */
const configSchema = v.strictObject({
	auth: v.strictObject({
		// Backs JWT signing via HKDF-derived subkeys (see `keys.ts`).
		appKey: v.pipe(v.string(), v.minLength(32)),
		jwtKeyVersion: v.optional(v.number(), 1),
		loginRateLimit: v.optional(
			v.strictObject({
				maxAttempts: v.optional(v.number(), 10),
				windowSeconds: v.optional(v.number(), 300),
			}),
			{},
		),
		secureCookies: v.optional(v.boolean(), true), // Only disable for plain-HTTP local development
	}),
	// AI through an `opencode serve` instance (free OpenCode Zen models);
	// absent = disabled. Password: `password`, else OPENCODE_SERVER_PASSWORD (preferred).
	ai: v.optional(
		v.strictObject({
			// Left over from the Claude integration; accepted (and ignored) so older configs load.
			provider: v.optional(v.string()),
			claude: v.optional(v.record(v.string(), v.unknown())),
			opencode: v.optional(
				v.strictObject({
					// Base URL of `opencode serve`.
					url: v.optional(v.pipe(v.string(), v.url()), 'http://127.0.0.1:4096'),
					password: v.optional(v.pipe(v.string(), v.minLength(1))),
					// Longest a generation (with its web research) may take.
					timeoutSeconds: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 600),
				}),
				{},
			),
			// AI requests per user and window.
			rateLimit: v.optional(
				v.strictObject({
					maxRequests: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 30),
					windowSeconds: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 300),
				}),
				{},
			),
		}),
	),
	// PDF export of the printable documents with a headless Chrome.
	documents: v.optional(
		v.strictObject({
			// Origin the server opens the client at; absent = no PDF export. The
			// headless browser sends the requester's session cookie there.
			appUrl: v.optional(v.pipe(v.string(), v.url(), v.regex(/^https?:\/\//i))),
			// Chrome/Chromium executable; else BUN_CHROME_PATH or auto-detected.
			chromePath: v.optional(v.pipe(v.string(), v.minLength(1))),
		}),
		{},
	),
	frontendUrl: v.optional(v.string()),
	integrations: v.optional(
		v.strictObject({
			// "offline" blocks every integration, "mock" serves captured snapshots instead.
			mode: v.optional(v.picklist(INTEGRATION_MODES), 'live'),
			// Snapshot files of the mock mode; relative to the data dir, or absolute.
			mockDir: v.optional(v.pipe(v.string(), v.minLength(1)), 'integrations-mock'),
		}),
		{},
	),
	storage: v.optional(
		v.strictObject({
			// Image attachments; relative to the data dir, or absolute.
			attachmentsDir: v.optional(v.pipe(v.string(), v.minLength(1)), 'attachments'),
		}),
		{},
	),
})

type RawConfig = v.InferOutput<typeof configSchema>

export type AppConfig = RawConfig

/** Loads and validates the configuration file from given path. */
export function load_config_file(path: string): Result<AppConfig, Error> {
	if (!fs.existsSync(path)) {
		return Result.err(new Error(`Configuration file missing at ${path}`))
	}

	// Parse TOML file content
	const content = fs.readFileSync(path, 'utf8')
	let parsed: Record<string, unknown>
	try {
		parsed = Bun.TOML.parse(content) as Record<string, unknown>
	} catch {
		return Result.err(new Error(`Failed to parse TOML configuration at ${path}`))
	}

	// CONEX_INTEGRATIONS_MODE overrides `[integrations] mode`; validated below like the file.
	const modeOverride = getTrimmedEnv('CONEX_INTEGRATIONS_MODE')
	if (modeOverride !== undefined) {
		const section = parsed.integrations
		parsed.integrations = {
			...(typeof section === 'object' && section !== null ? section : {}),
			mode: modeOverride,
		}
	}

	// Validate schema
	const config_res = v.safeParse(configSchema, parsed)
	if (!config_res.success) {
		return Result.err(
			new Error(
				`Invalid configuration at ${path}: ${formatValibotIssues(config_res.issues)}`,
			),
		)
	}

	return Result.ok(config_res.output as AppConfig)
}

// ---------------------------------------------------------------------------
// Getters and setters for global config object.
// ---------------------------------------------------------------------------

let config: AppConfig | null = null

export function initConfig(value: AppConfig): void {
	config = value
}

export function getConfig(): AppConfig {
	if (!config) {
		throw new Error('Config has not been initialized')
	}

	return config
}

/** True in `mock` mode: providers serve snapshots instead of contacting external systems. */
export function isMockMode(): boolean {
	return getConfig().integrations.mode === 'mock'
}

/**
 * Guards every outbound integration request: errs in `offline` and `mock` mode
 * so no request reaches `system`. Call it at each client's single network choke point.
 */
export function ensureIntegrationsLive(system: string): Result<void, Error> {
	const mode = getConfig().integrations.mode
	if (mode !== 'live') {
		const reason = mode === 'mock' ? 'mocked' : 'offline'
		return Result.err(
			new Error(
				`${system} is not contacted: integrations are ${reason} ([integrations] mode)`,
			),
		)
	}
	return Result.ok(undefined)
}
