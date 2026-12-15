// Packs the API client package in the current directory for npm.
// Usage (from packages/<name>): bun ../../scripts/pack-api.ts <name>.tgz
//
// Inside the workspace the `bun` export condition points at `src/` so conex
// runs, tests and bundles the clients without building them first. `src/` is
// not published, so the condition is dropped from the packed package.json.

import { $ } from 'bun'

const filename: string | undefined = process.argv[2]
if (!filename) {
	console.error('usage: bun ../../scripts/pack-api.ts <name>.tgz')
	process.exit(1)
}

const manifest: Bun.BunFile = Bun.file('package.json')
const original: string = await manifest.text()
const pkg: { exports?: Record<string, unknown> } = JSON.parse(original)
for (const entry of Object.values<unknown>(pkg.exports ?? {})) {
	if (entry && typeof entry === 'object' && 'bun' in entry) {
		delete (entry as Record<string, unknown>).bun
	}
}

await Bun.write(manifest, `${JSON.stringify(pkg, null, 2)}\n`)
try {
	await $`bun pm pack --filename ${filename}`
} finally {
	await Bun.write(manifest, original)
}
