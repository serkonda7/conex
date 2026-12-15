import { join } from 'node:path'
import { type DocTarget, defaultProperty, generateDocs } from '../../../scripts/api-docs'

const TARGETS: DocTarget[] = [
	{
		dir: 'erp',
		varName: 'erp',
		factoryFn: 'createErpClient',
		optionsInterface: 'CreateErpClientOptions',
		title: 'ERP client',
		outFile: 'erp-client.html',
		placeholder: 'Filter methods, e.g. companies, upload, POST /api/erp/v1/...',
		usage: `import { createErpClient } from 'tanss-api'

const erp = createErpClient({
  baseUrl: 'https://tanss.example.com',
  token: process.env.TANSS_ERP_TOKEN!, // ERP/CENTRON/SYSTEMHAUS_ONE role, incl. Bearer prefix
})

const company = await erp.companies.get(42)
if (company.isOk()) console.log(company.value.content)
else console.error(company.error.status, company.error.body)
erp.setToken(nextToken) // rotate without rebuilding`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton, so user tokens cannot leak into ERP requests).',
		property: (factory) =>
			factory === 'createCompanyTypesResource' ? 'types' : defaultProperty(factory),
		note: '<p><strong>Note:</strong> <code>/api/v1/...</code> routes that need a normal user session token (devices, employees, tickets, tags, supports, offer ERP selections) live on <code>createTanssClient</code> (<a href="./tanss-client.html">reference</a>).</p>',
	},
	{
		dir: 'tanss',
		varName: 'tanss',
		factoryFn: 'createTanssClient',
		optionsInterface: 'CreateTanssClientOptions',
		title: 'TANSS client',
		outFile: 'tanss-client.html',
		placeholder: 'Filter methods, e.g. devices, update, PUT /api/v1/pcs/...',
		usage: `import { createTanssClient } from 'tanss-api'

const tanss = createTanssClient({
  baseUrl: 'https://tanss.example.com',
  token: apiKey, // user session token from postApiV1Login, incl. Bearer prefix
})

const pc = await tanss.devices.pcs.get(123)
if (pc.isOk()) {
  await tanss.devices.pcs.update(123, { ...pc.value.content, description: 'Updated' })
}
tanss.setToken(nextToken) // re-login without rebuilding`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton, so ERP tokens cannot leak into user requests).',
		note: '<p><strong>Note:</strong> <code>/api/erp/v1/...</code> routes need an ERP-role token and live on <code>createErpClient</code> (<a href="./erp-client.html">reference</a>).</p>',
	},
]

generateDocs({
	root: join(import.meta.dir, '..'),
	resultType: 'TanssResult',
	errorClass: 'TanssApiError',
	targets: TARGETS,
})
