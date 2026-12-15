import { join } from 'node:path'
import {
	type DocTarget,
	generateDocs,
	type ResourceMethod,
	type SdkEndpoint,
} from '../../../scripts/api-docs'

const CONNECTOR_URL = '/v1/connector/consoles/{consoleId}/{path}'

const CONSOLE_NOTES: Record<string, string> = {
	forConsole: 'returns a console-bound connector (pass a <code>prefix</code> for custom paths)',
	network: 'returns a console-bound connector (prefix <code>network/integration</code>)',
	protect: 'returns a console-bound connector (prefix <code>protect/integration</code>)',
}

/** Connector methods call `client.request()` directly, not a generated SDK function. */
function resolveConnector(m: ResourceMethod): { endpoint?: SdkEndpoint; note?: string } {
	const direct = m.body.match(/request(?:<[^>]*>)?\(\s*'(GET|POST|PUT|PATCH|DELETE)'/)
	const any = m.name === 'request' || m.name in CONSOLE_NOTES
	const method = direct?.[1] ?? (any ? 'ANY' : null)
	return {
		endpoint: method ? { method, url: CONNECTOR_URL } : undefined,
		note: CONSOLE_NOTES[m.name],
	}
}

const TARGETS: DocTarget[] = [
	{
		dir: 'site-manager',
		varName: 'unifi',
		factoryFn: 'createUnifiClient',
		optionsInterface: 'CreateUnifiClientOptions',
		title: 'UniFi Site Manager client',
		outFile: 'unifi-client.html',
		placeholder: 'Filter methods, e.g. hosts, iterate, GET /v1/sites',
		usage: `import { createUnifiClient } from '@serkonda7/unifi-api'

const unifi = createUnifiClient({
  apiKey: process.env.UNIFI_API_KEY!, // created at unifi.ui.com → API
})

const hosts = await unifi.hosts.listAll()
if (hosts.isOk()) console.log(hosts.value)
else console.error(hosts.error.status, hosts.error.code)
unifi.setApiKey(nextKey) // rotate without rebuilding`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton). <code>baseUrl</code> defaults to <code>https://api.ui.com</code>.',
		note: '<p><strong>Note:</strong> methods resolve to the envelope <code>data</code>. <code>iterate</code> yields one <code>UnifiResult</code> per item and ends after the first <code>Err</code>. The <code>connector</code> passes upstream Network/Protect responses through unchanged.</p>',
		resolve: (r, m) => (r.property === 'connector' ? resolveConnector(m) : undefined),
	},
]

generateDocs({
	root: join(import.meta.dir, '..'),
	resultType: 'UnifiResult',
	errorClass: 'UnifiApiError',
	extraErrorFields: ['code?', 'traceId?', 'retryAfter?'],
	targets: TARGETS,
})
