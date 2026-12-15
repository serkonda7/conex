// Verifies every generated SDK function of the API client package in the
// current directory is wrapped by exactly one facade resource
// (`src/<dir>/resources/**`). Exits non-zero when an operation is missing,
// e.g. after `bun run generate` picked up new endpoints.
//
// Usage (from packages/<name>):
//   bun ../../scripts/api-coverage.ts <dir>... [--shared fn,fn] [--ignore fn,fn]
//
// --shared: SDK functions intentionally wrapped by more than one facade.
// --ignore: SDK functions intentionally not wrapped at all.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
	args: process.argv.slice(2),
	allowPositionals: true,
	options: { shared: { type: 'string' }, ignore: { type: 'string' } },
})
if (positionals.length === 0) {
	console.error(
		'usage: bun ../../scripts/api-coverage.ts <dir>... [--shared fn,fn] [--ignore fn,fn]',
	)
	process.exit(1)
}
const list = (value: string | undefined): Set<string> =>
	new Set((value ?? '').split(',').filter((fn) => fn !== ''))
const shared = list(values.shared)
const ignored = list(values.ignore)

const sdk = readFileSync(join('src', 'generated', 'sdk.gen.ts'), 'utf8')
const all = new Set([...sdk.matchAll(/^export const (\w+) = /gm)].map((m) => m[1]))

const usage = new Map<string, Set<string>>()
for (const dir of positionals) {
	const base = join('src', dir, 'resources')
	for (const file of readdirSync(base, { recursive: true }).map(String)) {
		if (!file.endsWith('.ts')) {
			continue
		}
		const src = readFileSync(join(base, file), 'utf8')
		for (const m of src.matchAll(/\b(\w+)\(\s*\{/g)) {
			if (all.has(m[1])) {
				usage.set(m[1], (usage.get(m[1]) ?? new Set()).add(`${dir}/${file}`))
			}
		}
	}
}

const missing = [...all].filter((fn) => !usage.has(fn) && !ignored.has(fn))
const duplicated = [...usage].filter(([fn, files]) => !shared.has(fn) && files.size > 1)

console.log(
	`${all.size - missing.length - ignored.size}/${all.size - ignored.size} SDK functions wrapped`,
)
for (const fn of missing) {
	console.log(`  missing: ${fn}`)
}
for (const [fn, files] of duplicated) {
	console.log(`  duplicated: ${fn} (${[...files].join(', ')})`)
}
if (missing.length > 0 || duplicated.length > 0) {
	process.exit(1)
}
