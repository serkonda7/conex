import { Result } from 'better-result'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { autoBillingSnapshot } from './billing/store'
import { runCalendarSyncIfEnabled } from './calendar_sync/run'
import { failInterruptedCalendarSyncs } from './calendar_sync/store'
import { initConfig, load_config_file } from './config'
import { sweepAttachmentFiles } from './db/attachments'
import { initDb } from './db/connection'
import { failInterruptedSyncs, runDueSyncs } from './integrations/sync'
import { aiApp } from './routes/ai'
import { apiTokensApp } from './routes/api_tokens'
import { attachmentsApp } from './routes/attachments'
import { auditLogApp } from './routes/audit_log'
import { authApp } from './routes/auth'
import { billingApp } from './routes/billing'
import { cablesApp } from './routes/cables'
import { calendarSyncApp } from './routes/calendar_sync'
import { changelogApp } from './routes/changelog'
import { clustersApp } from './routes/clusters'
import { deviceRolesApp } from './routes/device_roles'
import { deviceTypesApp } from './routes/device_types'
import { devicesApp } from './routes/devices'
import { directoryApp } from './routes/directory'
import { documentTemplatesApp } from './routes/document_templates'
import { documentsApp } from './routes/documents'
import { employeesApp } from './routes/employees'
import { externalApp } from './routes/external'
import { floorplanDrawingsApp } from './routes/floorplan_drawings'
import { globalSettingsApp } from './routes/global_settings'
import { healthApp } from './routes/health'
import { integrationsApp } from './routes/integrations'
import { interfacesApp } from './routes/interfaces'
import { locationsApp } from './routes/locations'
import { m365ConsentApp } from './routes/m365_consent'
import { manufacturersApp } from './routes/manufacturers'
import { notificationsApp } from './routes/notifications'
import { outletsApp } from './routes/outlets'
import { rackTypesApp } from './routes/rack_types'
import { racksApp } from './routes/racks'
import { rolesApp } from './routes/roles'
import { savedFiltersApp } from './routes/saved_filters'
import { savedLayoutsApp } from './routes/saved_layouts'
import { searchApp } from './routes/search'
import { managedBundlesApp, prioritiesApp, serviceLevelsApp } from './routes/service_catalog'
import { shelvesApp } from './routes/shelves'
import { siteGroupsApp } from './routes/site_groups'
import { sitesApp } from './routes/sites'
import { subnetsApp } from './routes/subnets'
import { tenantGroupsApp } from './routes/tenant_groups'
import { tenantsApp } from './routes/tenants'
import { usersApp } from './routes/users'
import { virtualMachinesApp } from './routes/virtual_machines'
import { vlansApp } from './routes/vlans'
import { wirelessNetworksApp } from './routes/wireless_networks'
import { SESSION_SWEEP_INTERVAL_MS, sweepExpired } from './sessions'
import { initStorage } from './storage'
import { jsonError } from './util/http'
import { start_sweep } from './util/periodic'
import { requestTimingMiddleware } from './util/profiling'
import { get_server_root, getTrimmedEnv, resolveInDataDir } from './util/server_root'

// Precedence for the config path:
// 1. CONEX_CONFIG_PATH env var (absolute, or relative to the data dir)
// 2. config.toml
function resolve_config_path(serverRoot: string): string {
	return resolveInDataDir(serverRoot, getTrimmedEnv('CONEX_CONFIG_PATH') ?? 'config.toml')
}

/**
 * Builds a fresh Hono application. No module-scope singleton: callers
 * (production startup, tests) get a clean instance with no shared state.
 * `AppType` stays derived from here so `client/src/api/client.ts` RPC typing is stable.
 */
// Naming it `: Hono` erases the chained-route generics that `hc<AppType>` depends on
export function createApp() {
	return (
		new Hono()
			// Aborted requests (e.g. a malformed JSON body rejected by a validator) must
			// answer with the same `{ error }` shape as the handlers, because that is the
			// only field the client reads.
			.onError((err, c) => {
				if (err instanceof HTTPException) {
					return jsonError(c, err.message, err.status)
				}

				console.error(err)
				return jsonError(c, 'Internal server error', 500)
			})
			.use(requestTimingMiddleware)
			.route('/health', healthApp)
			.route('/auth', authApp)
			.route('/users', usersApp)
			.route('/roles', rolesApp)
			.route('/api-tokens', apiTokensApp)
			.route('/audit-log', auditLogApp)
			.route('/changelog', changelogApp)
			.route('/tenants', tenantsApp)
			.route('/tenant-groups', tenantGroupsApp)
			.route('/employees', employeesApp)
			.route('/sites', sitesApp)
			.route('/site-groups', siteGroupsApp)
			.route('/locations', locationsApp)
			.route('/racks', racksApp)
			.route('/shelves', shelvesApp)
			.route('/manufacturers', manufacturersApp)
			.route('/rack-types', rackTypesApp)
			.route('/device-types', deviceTypesApp)
			.route('/device-roles', deviceRolesApp)
			.route('/priorities', prioritiesApp)
			.route('/document-templates', documentTemplatesApp)
			.route('/service-levels', serviceLevelsApp)
			.route('/managed-bundles', managedBundlesApp)
			.route('/devices', devicesApp)
			.route('/virtual-machines', virtualMachinesApp)
			.route('/interfaces', interfacesApp)
			.route('/outlets', outletsApp)
			.route('/cables', cablesApp)
			.route('/wireless-networks', wirelessNetworksApp)
			.route('/vlans', vlansApp)
			.route('/subnets', subnetsApp)
			.route('/clusters', clustersApp)
			.route('/search', searchApp)
			// Public (no session) and therefore ahead of `integrationsApp`'s auth.
			.route('/integrations/m365/consent', m365ConsentApp)
			.route('/integrations', integrationsApp)
			.route('/calendar-sync', calendarSyncApp)
			.route('/directory', directoryApp)
			.route('/attachments', attachmentsApp)
			.route('/floorplan-drawings', floorplanDrawingsApp)
			.route('/saved-filters', savedFiltersApp)
			.route('/saved-layouts', savedLayoutsApp)
			.route('/ai', aiApp)
			.route('/global-settings', globalSettingsApp)
			.route('/billing', billingApp)
			.route('/documents', documentsApp)
			.route('/notifications', notificationsApp)
			// API-token auth for external systems, no session.
			.route('/external', externalApp)
	)
}

export type AppType = ReturnType<typeof createApp>

if (import.meta.main) {
	const rootRes = get_server_root()
	if (Result.isError(rootRes)) {
		console.error(`Failed to start server: ${rootRes.error.message}`)
		process.exit(1)
	}
	const serverRoot = Result.unwrap(rootRes)

	// Load and set
	const configResult = load_config_file(resolve_config_path(serverRoot))
	if (Result.isError(configResult)) {
		console.error(`Failed to start server: ${configResult.error.message}`)
		process.exit(1)
	}
	initConfig(configResult.value)

	try {
		await initDb({ serverRoot })
		await initStorage(serverRoot)
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err)
		console.error(`Failed to start server: ${msg}`)
		process.exit(1)
	}

	const app = createApp()

	// Drop timed out sessions even while nobody tries to use them.
	// Scheduled here and not at module scope, so it never keeps a test process alive.
	await sweepExpired()
	start_sweep(sweepExpired, SESSION_SWEEP_INTERVAL_MS)
	// Files left behind by interrupted uploads or deletes; only at startup,
	// while no upload can be in flight.
	const swept = await sweepAttachmentFiles()
	if (Result.isError(swept)) {
		console.error('Attachment sweep failed:', swept.error)
	} else if (swept.value.removed > 0) {
		console.log(`Removed ${swept.value.removed} orphaned attachment file(s)`)
	}
	if (Result.isOk(swept) && swept.value.resized > 0) {
		console.log(`Corrected the size of ${swept.value.resized} rotated JPEG attachment(s)`)
	}
	await failInterruptedSyncs()
	await failInterruptedCalendarSyncs()
	// Ticks every minute; runs only when enabled and its interval has passed.
	start_sweep(runCalendarSyncIfEnabled, 60_000)
	// Full sync of each enabled integration every 30 minutes; checked every minute.
	start_sweep(runDueSyncs, 60_000)
	// Snapshots the billing period whose cutoff passed; a no-op once stored.
	await autoBillingSnapshot().catch((err: unknown) =>
		console.error('Billing snapshot failed:', err),
	)
	start_sweep(autoBillingSnapshot, 60 * 60_000)

	const server = Bun.serve({
		hostname: '0.0.0.0',
		port: Number(process.env.CONEX_SERVER_PORT ?? 3000),
		fetch: app.fetch,
	})

	console.log(`API running on ${server.url}`)
}
