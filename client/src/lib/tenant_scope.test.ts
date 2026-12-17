import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import * as schemas from 'shared/src/schemas'

/**
 * Guards against pickers and filters that offer rows of every tenant.
 *
 * Regression class: option lists (filter selects, form pickers) loaded with
 * `createRows(fetch_sites)` and the like show sites, racks, employees, … of
 * all tenants, while the page works on one tenant (the global tenant
 * context, or the tenant of the record being edited). Load such rows with
 * `createRowsFor(<tenant filters>, fetch_x)` instead (see
 * `lib/tenant_context.ts`: `tenantContextFilters`, `newObjectTenantId`).
 *
 * A fetcher counts as tenant-bearing when its list query schema takes a
 * `tenant` filter, so new endpoints are covered without touching this test.
 * Tenant filtering is the server's job: list requests return one page, so
 * filtering loaded rows by `tenant_id` in the browser drops rows past it.
 * Callbacks like `.filter((row) => row.tenant_id === tenant)` count as
 * findings too.
 *
 * A load that is meant to cover every tenant (e.g. a name lookup on a page
 * that ignores the context) states so in a `// tenant-scope: <reason>`
 * comment on the line or up to three lines above it.
 */

const SRC = join(import.meta.dir, '..')
const MARKER = /\/\/\s*tenant-scope:\s*\S/

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name)
		if (entry.isDirectory()) {
			return sourceFiles(path)
		}
		return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : []
	})
}

/** `fetch_x` of `client/src/api` whose `filters` query schema has a `tenant` entry. */
function tenantFetchers(): Set<string> {
	const found = new Set<string>()
	const decl = /export\s+async\s+function\s+(fetch_\w+)\s*\(\s*\w+\??\s*:\s*Partial<(\w+)>/g
	for (const file of sourceFiles(join(SRC, 'api'))) {
		for (const match of readFileSync(file, 'utf8').matchAll(decl)) {
			const schema = (schemas as Record<string, unknown>)[`${match[2]}Schema`] as
				| { entries?: Record<string, unknown> }
				| undefined
			if (schema?.entries && 'tenant' in schema.entries) {
				found.add(match[1])
			}
		}
	}
	return found
}

/** The argument list of the call whose `(` is at `open`. */
function callArgs(text: string, open: number): string {
	let depth = 0
	for (let i = open; i < text.length; i++) {
		if (text[i] === '(') {
			depth++
		} else if (text[i] === ')') {
			depth--
			if (depth === 0) {
				return text.slice(open + 1, i)
			}
		}
	}
	return text.slice(open + 1)
}

/** First argument of an argument list (top-level comma split). */
function firstArg(args: string): string {
	let depth = 0
	for (let i = 0; i < args.length; i++) {
		const c = args[i]
		if ('([{'.includes(c)) {
			depth++
		} else if (')]}'.includes(c)) {
			depth--
		} else if (c === ',' && depth === 0) {
			return args.slice(0, i)
		}
	}
	return args
}

function lineOf(text: string, index: number): number {
	return text.slice(0, index).split('\n').length
}

function marked(lines: string[], line: number): boolean {
	return lines.slice(Math.max(0, line - 4), line).some((l) => MARKER.test(l))
}

/**
 * Names of the file that load tenant-bearing rows without a `tenant`
 * filter: the fetchers themselves and local wrappers such as
 * `const fetch_desks = () => fetch_locations({ type: ['desk'] })`.
 */
function unscopedLoaders(text: string, fetchers: Set<string>): Set<string> {
	const names = new Set(fetchers)
	// A declaration up to the next blank line or declaration.
	const decl =
		/(?:const|function)\s+(\w+)\s*(?:=|\()(?:(?!\n\s*\n|\bconst\b|\bfunction\b)[\s\S])*/g
	for (const match of text.matchAll(decl)) {
		const body = match[0]
		for (const call of body.matchAll(/\b(fetch_\w+)\s*\(/g)) {
			const open = (call.index ?? 0) + call[0].length - 1
			if (fetchers.has(call[1]) && !/\btenant\b/.test(callArgs(body, open))) {
				names.add(match[1])
			}
		}
	}
	return names
}

interface Finding {
	at: string
	code: string
}

function findings(): Finding[] {
	const fetchers = tenantFetchers()
	const out: Finding[] = []
	for (const file of sourceFiles(SRC)) {
		if (file.startsWith(join(SRC, 'api'))) {
			continue
		}
		const text = readFileSync(file, 'utf8')
		const lines = text.split('\n')
		const loaders = unscopedLoaders(text, fetchers)
		for (const match of text.matchAll(/\bcreateRows\s*\(/g)) {
			const open = (match.index ?? 0) + match[0].length - 1
			const load = firstArg(callArgs(text, open))
			const names = load.match(/\b\w+\b/g) ?? []
			if (!names.some((name) => loaders.has(name)) || /\btenant\b/.test(load)) {
				continue
			}
			const line = lineOf(text, match.index ?? 0)
			if (!marked(lines, line)) {
				out.push({ at: `${relative(SRC, file)}:${line}`, code: lines[line - 1].trim() })
			}
		}
	}
	return out
}

/** `.filter(` callbacks that test their row's `tenant_id`: filtering the server should do. */
function clientFilters(): Finding[] {
	const out: Finding[] = []
	const filter = /\.filter\(\s*\(?\s*(\w+)[^=]*=>/g
	for (const file of sourceFiles(SRC)) {
		const text = readFileSync(file, 'utf8')
		const lines = text.split('\n')
		for (const match of text.matchAll(filter)) {
			const open = (match.index ?? 0) + '.filter'.length
			const body = callArgs(text, open)
			if (!new RegExp(`(?<![\\w.])${match[1]}\\.tenant_id\\b`).test(body)) {
				continue
			}
			const line = lineOf(text, match.index ?? 0)
			if (!marked(lines, line)) {
				out.push({ at: `${relative(SRC, file)}:${line}`, code: lines[line - 1].trim() })
			}
		}
	}
	return out
}

describe('tenant scope of option lists', () => {
	test('finds the tenant-bearing fetchers', () => {
		const fetchers = tenantFetchers()
		for (const name of [
			'fetch_sites',
			'fetch_locations',
			'fetch_racks',
			'fetch_all_employees',
		]) {
			expect(fetchers.has(name)).toBe(true)
		}
		expect(fetchers.has('fetch_manufacturers')).toBe(false)
	})

	test('tenant-bearing rows load with a tenant filter or a tenant-scope note', () => {
		const found = findings()
		if (found.length > 0) {
			console.error(
				'Unscoped loads of tenant-bearing rows. Use createRowsFor(<tenant filters>, fetch_x),\n' +
					'or add `// tenant-scope: <reason>` when every tenant is meant:\n' +
					found.map((f) => `  ${f.at}  ${f.code}`).join('\n'),
			)
		}
		expect(found).toEqual([])
	})

	test('rows are not filtered by tenant in the browser', () => {
		const found = clientFilters()
		if (found.length > 0) {
			console.error(
				'Tenant filtering in the browser. Pass `tenant` / `tenant_group` to the request,\n' +
					'or add `// tenant-scope: <reason>` when it is no scope filter:\n' +
					found.map((f) => `  ${f.at}  ${f.code}`).join('\n'),
			)
		}
		expect(found).toEqual([])
	})
})
