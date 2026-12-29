import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tablerIcons } from '@serkonda7/solid-components/vite'
import { defineConfig, type Plugin } from 'vite'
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

const APP_COMMIT = gitCommit()
const BUILD_TIME = Math.floor(Date.now() / 1000)
/** Identifies this build; the client compares it with `version.json` to detect updates. */
const BUILD_ID = [rootPackage.version, APP_COMMIT, BUILD_TIME].filter(Boolean).join('+')

/** Emits `version.json` next to `index.html`, polled by the running client. */
function versionFile(): Plugin {
	return {
		name: 'conex-version-file',
		apply: 'build',
		generateBundle(): void {
			this.emitFile({
				type: 'asset',
				fileName: 'version.json',
				source: JSON.stringify({ build: BUILD_ID }),
			})
		},
	}
}

export default defineConfig({
	plugins: [tablerIcons(), solidPlugin(), versionFile()],
	define: {
		__APP_VERSION__: JSON.stringify(rootPackage.version),
		__APP_COMMIT__: JSON.stringify(APP_COMMIT),
		__BUILD_TIME__: JSON.stringify(BUILD_TIME),
		__BUILD_ID__: JSON.stringify(BUILD_ID),
	},
	resolve: {
		// CSS reference data of Paged.js' css-tree; only its unused validation reads it.
		alias: [
			{
				find: /^mdn-data\/.*/,
				replacement: resolve(import.meta.dirname, 'src/lib/empty.json'),
			},
		],
	},
	// A second dev server runs next to the default one during the e2e tests, so
	// port, API target and dep cache have to be overridable.
	cacheDir: `node_modules/.vite-${CLIENT_PORT}`,
	server: {
		host: CLIENT_HOST,
		port: CLIENT_PORT,
		proxy: {
			// Only below `/api/`: a plain `/api` prefix would also catch the `/api-tokens` page.
			'^/api/': {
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
