import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tablerIcons } from '@serkonda7/solid-components/vite'
import devtools from 'solid-devtools/vite'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import solidPlugin from 'vite-plugin-solid'

const CLIENT_PORT = Number(process.env.CONEX_CLIENT_PORT ?? 5371)
// Vite defaults to `localhost`, which resolves to `::1` on some machines (and
// then only IPv6 loopback is bound), making the server unreachable via
// 127.0.0.1 for browsers and editor port forwarding. Bind all interfaces by
// default; set CONEX_CLIENT_HOST (e.g. 127.0.0.1) to narrow it.
const CLIENT_HOST: string | boolean = process.env.CONEX_CLIENT_HOST ?? true

const rootPackage = JSON.parse(
	readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
) as { version: string }

/**
 * Short hash of the checked-out commit; empty for release versions (package.json
 * version without `-dev`) and outside a git checkout. `CONEX_COMMIT` overrides it (e.g. Docker builds without .git).
 */
function gitCommit(): string {
	if (process.env.CONEX_COMMIT !== undefined) {
		return process.env.CONEX_COMMIT
	}
	const git = (args: string): string =>
		execSync(`git ${args}`, { encoding: 'utf8', stdio: 'pipe' }).trim()
	if (!rootPackage.version.includes('-dev')) {
		return ''
	}
	try {
		return git('rev-parse --short HEAD')
	} catch {
		return ''
	}
}

export default defineConfig({
	plugins: [devtools(), tablerIcons(), solidPlugin()],
	define: {
		__APP_VERSION__: JSON.stringify(rootPackage.version),
		__APP_COMMIT__: JSON.stringify(gitCommit()),
		__BUILD_TIME__: JSON.stringify(Math.floor(Date.now() / 1000)),
	},
	// A second dev server runs next to the default one during the e2e tests, so
	// port, API target and dep cache have to be overridable.
	cacheDir: `node_modules/.vite-${CLIENT_PORT}`,
	server: {
		host: CLIENT_HOST,
		port: CLIENT_PORT,
		// TEMP: serve the locally linked @serkonda7/solid-components; remove with the link.
		fs: {
			allow: [
				searchForWorkspaceRoot(process.cwd()),
				resolve(import.meta.dirname, '../../solid-components'),
			],
		},
		proxy: {
			'/api': {
				target: process.env.CONEX_API_URL ?? 'http://localhost:3000',
				changeOrigin: true,
				rewrite: (path: string) => path.replace(/^\/api/, ''),
			},
		},
	},
	build: {
		target: 'esnext',
	},
})
