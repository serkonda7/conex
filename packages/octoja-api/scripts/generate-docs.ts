import { join } from 'node:path'
import {
	type DocTarget,
	defaultProperty,
	generateDocs,
	lowerFirst,
} from '../../../scripts/api-docs'

/** Both clients share `ClientInstanceOptions`. */
const OPTIONS_SOURCE = { file: 'shared/client.ts', interface: 'ClientInstanceOptions' }

const TARGETS: DocTarget[] = [
	{
		dir: 'octoja',
		varName: 'octoja',
		factoryFn: 'createOctojaClient',
		optionsInterface: 'CreateOctojaClientOptions',
		optionsSource: OPTIONS_SOURCE,
		title: 'Octoja client',
		outFile: 'octoja-client.html',
		placeholder: 'Filter methods, e.g. customers, jira, POST /api/webhooks...',
		usage: `import { createOctojaClient } from 'octoja-api'

const octoja = createOctojaClient({ baseUrl: 'https://acme.eu1.octoja.cloud' })
const login = await octoja.auth.login({
  mailAddress: process.env.OCTOJA_USER!,
  password: process.env.OCTOJA_PASS!,
}) // access token is stored on the client
if (login.isErr()) throw login.error

const customers = await octoja.customers.list({ search: 'acme' })
if (customers.isOk()) console.log(customers.value)
else console.error(customers.error.status, customers.error.body)
await octoja.auth.refresh(login.value.refreshToken) // rotate without rebuilding`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton, so agent tokens cannot leak into technician requests).',
		note: '<p><strong>Note:</strong> <code>/api/agents/...</code> routes called by the installed device agent live on <code>createAgentClient</code> (<a href="./agent-client.html">reference</a>).</p>',
		property: (factory) => {
			const integration = factory.match(/^create(\w+)IntegrationResource$/)
			if (integration) {
				return `integrations.${lowerFirst(integration[1])}`
			}
			return defaultProperty(factory)
		},
	},
	{
		dir: 'agent',
		varName: 'agent',
		factoryFn: 'createAgentClient',
		optionsInterface: 'CreateAgentClientOptions',
		optionsSource: OPTIONS_SOURCE,
		title: 'Agent client',
		outFile: 'agent-client.html',
		placeholder: 'Filter methods, e.g. tickets, check-results, POST /api/agents/...',
		usage: `import { createAgentClient } from 'octoja-api'

const agent = createAgentClient({ baseUrl: 'https://acme.eu1.octoja.cloud' })
await agent.auth.login({ agentId, secret }) // device-agent credentials

const assignments = await agent.checkAssignments.list() // OctojaResult`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton, so technician tokens cannot leak into agent requests).',
		note: '<p><strong>Note:</strong> technician/admin routes live on <code>createOctojaClient</code> (<a href="./octoja-client.html">reference</a>).</p>',
		property: (factory) =>
			lowerFirst(factory.replace(/^createAgent/, '').replace(/Resource$/, '')),
	},
]

generateDocs({
	root: join(import.meta.dir, '..'),
	resultType: 'OctojaResult',
	errorClass: 'OctojaApiError',
	targets: TARGETS,
})
