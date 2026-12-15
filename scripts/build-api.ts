// Bundles the API client package in the current directory into dist/.
// Usage (from packages/<name>): tsc -p tsconfig.build.json && bun ../../scripts/build-api.ts
//
// tsc emits only the declarations; Bun bundles src/index.ts with every
// dependency kept external.

import { type BuildConfig, build } from 'bun'

const cfg: BuildConfig = {
	entrypoints: ['src/index.ts'],
	outdir: 'dist',
	target: 'node',
	splitting: false,
	packages: 'external',
	minify: true,
}

await build(cfg)
