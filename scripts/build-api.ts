import { build } from 'bun'

// Run from the API package directory. Keep npm dependencies external.
await build({
	entrypoints: ['src/index.ts'],
	outdir: 'dist',
	target: 'node',
	packages: 'external',
	minify: true,
	dts: true,
})
