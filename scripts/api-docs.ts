// Shared HTML reference generator for the API client packages
// (packages/{tanss,octoja,unifi}-api). Each package keeps a small
// `scripts/generate-docs.ts` with its targets and calls `generateDocs`.
//
// The facades are parsed with regular expressions, not the TypeScript
// compiler: every JSDoc'd member of a factory's returned object literal
// (`export function createXResource(client: Client) { ... return { ... } }`)
// becomes one documented method. Nested object literals (`pcs: { ... }`)
// prefix their members (`pcs.list`).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface SdkEndpoint {
	method: string
	url: string
}

export interface ResourceMethod {
	name: string
	signature: string
	doc: string
	/** Generated SDK function called by the method, if any. */
	sdkFn: string | null
	/** Inner function this one calls instead of the SDK (e.g. `iterate` -> `list`). */
	delegatesTo: string | null
	body: string
}

export interface Resource {
	factory: string
	property: string
	doc: string
	file: string
	methods: ResourceMethod[]
}

export interface DocTarget {
	/** Directory below `src/` holding `resources/`. */
	dir: string
	/** Variable name used in signatures and anchors, e.g. `erp`. */
	varName: string
	factoryFn: string
	/** Interface name shown in the options section. */
	optionsInterface: string
	/** Where the options interface is declared; defaults to `src/<dir>/client.ts` + `optionsInterface`. */
	optionsSource?: { file: string; interface: string }
	title: string
	outFile: string
	placeholder: string
	usage: string
	optionsNote: string
	/** Extra HTML after the error section. */
	note?: string
	/** Facade property path of a resource factory, e.g. `createTicketsResource` -> `tickets`. */
	property?: (factory: string) => string
	/** Override the endpoint (and add a note) for methods without a plain SDK call. */
	resolve?: (
		resource: Resource,
		method: ResourceMethod,
	) => { endpoint?: SdkEndpoint; note?: string } | undefined
}

export interface DocsConfig {
	/** Package root (the folder holding `src/` and `docs/`). */
	root: string
	/** Result type every facade method resolves to, e.g. `TanssResult`. */
	resultType: string
	/** Error class of the `Err` branch, e.g. `TanssApiError`. */
	errorClass: string
	/** Fields of the error class beyond the common ones. */
	extraErrorFields?: string[]
	targets: DocTarget[]
}

export const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1)

/** Default facade property: `createTicketsResource` -> `tickets`. */
export function defaultProperty(factory: string): string {
	return lowerFirst(factory.replace(/^create/, '').replace(/Resource$/, ''))
}

function cleanDoc(raw: string): string {
	return raw
		.split('\n')
		.map((l) => l.replace(/^\s*\*\s?/, '').trimEnd())
		.join('\n')
		.trim()
		.replace(/^\n+|\n+$/g, '')
}

function normalize(raw: string): string {
	return raw
		.replace(/\s+/g, ' ')
		.replace(/,(\s*\))/g, '$1')
		.replace(/,\s*$/, '')
		.replace(/([(<])\s+/g, '$1')
		.replace(/\s+>/g, '>')
		.trim()
}

/** Index of the bracket matching the one at `open` (or `src.length` if unbalanced). */
function scanBrace(src: string, open: number, a = '{', b = '}'): number {
	let depth = 0
	for (let j = open; j < src.length; j++) {
		if (src[j] === a) {
			depth++
		} else if (src[j] === b) {
			depth--
			if (depth === 0) {
				return j
			}
		}
	}
	return src.length
}

/**
 * A callable head starting at `start`: `name<T>(params): Ret {`. Parameter
 * lists may contain braces (`{ a }: Opts = {}`), so they are bracket-matched.
 */
function parseHead(
	src: string,
	start: number,
	name: string,
): { signature: string; open: number } | null {
	let pos = start
	if (src[pos] === '<') {
		pos = scanBrace(src, pos, '<', '>') + 1
	}
	if (src[pos] !== '(') {
		return null
	}
	const close = scanBrace(src, pos, '(', ')')
	const params = normalize(src.slice(pos + 1, close))
	const rest = src.slice(close + 1).match(/^\s*(?::\s*([^{]+?))?\s*\{/)
	if (!rest) {
		return null
	}
	const ret = normalize(rest[1] ?? 'unknown')
	return { signature: `${name}(${params}): ${ret}`, open: close + 1 + rest[0].length - 1 }
}

function sdkCall(body: string): string | null {
	const wrapped = body.match(/\bto\w*Result\(\s*(\w+)\(/)
	if (wrapped) {
		return wrapped[1]
	}
	const awaited = body.match(/await (\w+)\(\s*\{/)
	return awaited ? awaited[1] : null
}

/**
 * Parse the JSDoc'd members of an object literal. Some resources declare the
 * implementation as an inner function and only reference it by shorthand
 * (`list,`) or alias (`delete: remove,`), so the doc and the signature live in
 * different places.
 */
function parseMembers(
	obj: string,
	fns: Map<string, { signature: string; body: string }>,
	prefix: string,
): ResourceMethod[] {
	const methods: ResourceMethod[] = []
	let cursor = 0
	const nestedAt = (name: string, braceIdx: number): void => {
		const close = scanBrace(obj, braceIdx)
		methods.push(...parseMembers(obj.slice(braceIdx + 1, close), fns, `${prefix}${name}.`))
		cursor = close + 1
	}
	while (cursor < obj.length) {
		const docStart = obj.indexOf('/**', cursor)
		if (docStart === -1) {
			break
		}
		// An undocumented nested object (`pcs: {`) before the next doc.
		const gap = obj.slice(cursor, docStart).match(/(\w+)\s*:\s*\{/)
		if (gap) {
			nestedAt(gap[1], cursor + (gap.index ?? 0) + gap[0].length - 1)
			continue
		}
		const docEnd = obj.indexOf('*/', docStart)
		const doc = cleanDoc(obj.slice(docStart + 3, docEnd))
		let pos = docEnd + 2
		while (/\s/.test(obj[pos] ?? '')) {
			pos++
		}
		const tail = obj.slice(pos)

		const nested = tail.match(/^(\w+)\s*:\s*\{/)
		if (nested) {
			nestedAt(nested[1], pos + nested[0].length - 1)
			continue
		}
		const getter = tail.match(/^get\s+\w+\s*\(\)[^{]*\{/)
		if (getter) {
			cursor = scanBrace(obj, pos + getter[0].length - 1) + 1
			continue
		}
		const method = tail.match(/^(?:async\s+)?(\w+)\s*(?=[<(])/)
		const head = method ? parseHead(obj, pos + method[0].length, method[1]) : null
		let name: string
		let signature: string
		let body: string
		if (method && head) {
			name = method[1]
			signature = head.signature
			const close = scanBrace(obj, head.open)
			body = obj.slice(head.open, close)
			cursor = close + 1
		} else {
			// `delete: remove,` (alias to an inner function) or `list,` (shorthand).
			const ref = tail.match(/^(\w+)\s*:\s*(\w+)\s*,/) ?? tail.match(/^(\w+)\s*(),/)
			if (!ref) {
				cursor = pos
				continue
			}
			name = ref[1]
			const inner = fns.get(ref[2] || ref[1])
			signature = (inner?.signature ?? '(): unknown').replace(/^\w+/, name)
			body = inner?.body ?? ''
			cursor = pos + ref[0].length
		}
		const sdkFn = sdkCall(body)
		const delegate = sdkFn
			? null
			: ([...body.matchAll(/\b(\w+)\(/g)].map((m) => m[1]).find((n) => fns.has(n)) ?? null)
		methods.push({
			name: `${prefix}${name}`,
			signature: `${prefix}${signature}`,
			doc,
			sdkFn,
			delegatesTo: delegate,
			body,
		})
	}
	return methods
}

function parseResourceFile(root: string, target: DocTarget, file: string): Resource[] {
	const src = readFileSync(join(root, 'src', target.dir, 'resources', file), 'utf8')
	// One file may export multiple factories.
	const factoryRe = /\/\*\*((?:[^*]|\*(?!\/))*)\*\/\s*export function (\w+)\(client: Client\)/g
	const starts = [...src.matchAll(factoryRe)].map((m) => ({
		factory: m[2],
		index: m.index ?? 0,
		doc: cleanDoc(m[1]),
	}))
	const property = target.property ?? defaultProperty
	return starts.map((f, i) => {
		const span = src.slice(f.index, starts[i + 1]?.index ?? src.length)
		// Inner functions carry the real signatures (and bodies) of shorthand members.
		const fns = new Map<string, { signature: string; body: string }>()
		for (const m of span.matchAll(/\n\t(?:async\s+)?function\s+(\w+)/g)) {
			const head = parseHead(span, (m.index ?? 0) + m[0].length, m[1])
			if (head) {
				fns.set(m[1], {
					signature: head.signature,
					body: span.slice(head.open, scanBrace(span, head.open)),
				})
			}
		}
		// The factory's own `return {` sits at one tab of indentation.
		const ret = span.search(/\n\treturn \{/)
		const methods: ResourceMethod[] = []
		if (ret !== -1) {
			const open = span.indexOf('{', ret)
			methods.push(...parseMembers(span.slice(open + 1, scanBrace(span, open)), fns, ''))
		}
		return {
			factory: f.factory,
			property: property(f.factory),
			doc: f.doc,
			file: `src/${target.dir}/resources/${file}`,
			methods,
		}
	})
}

function parseSdkEndpoints(root: string): Map<string, SdkEndpoint> {
	const src = readFileSync(join(root, 'src', 'generated', 'sdk.gen.ts'), 'utf8')
	const map = new Map<string, SdkEndpoint>()
	// export const <name> = ... (options?.client ?? client).<method><...>({
	//   url: '<url>',
	const re =
		/export const (\w+)\s*=[\s\S]*?\(options(?:\?\.client|\.client) ??\?{0,1}.*?\)\.(get|post|put|delete|patch|head|options)<[\s\S]*?url:\s*'([^']+)'/g
	for (const m of src.matchAll(re)) {
		map.set(m[1], { method: m[2].toUpperCase(), url: m[3] })
	}
	return map
}

function parseClientOptions(root: string, target: DocTarget): string {
	const source = target.optionsSource ?? {
		file: join(target.dir, 'client.ts'),
		interface: target.optionsInterface,
	}
	const src = readFileSync(join(root, 'src', source.file), 'utf8')
	const match = src.match(
		new RegExp(`export interface ${source.interface} \\{([\\s\\S]*?)\\n\\}`),
	)
	if (!match) {
		return ''
	}
	return match[1]
		.split('\n')
		.map((l) => l.trimEnd())
		.join('\n')
		.trim()
}

function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
}

function renderDoc(doc: string): string {
	return doc
		.split(/\n\s*\n/)
		.map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
		.join('\n')
}

const METHOD_CLASS: Record<string, string> = {
	GET: 'get',
	POST: 'post',
	PUT: 'put',
	DELETE: 'del',
	PATCH: 'patch',
}

/** SDK endpoint of a method, following delegation (`listAll` -> `iterate` -> `list`). */
function resolveEndpoint(
	target: DocTarget,
	r: Resource,
	m: ResourceMethod,
	endpoints: Map<string, SdkEndpoint>,
	byName: Map<string, ResourceMethod>,
): { endpoint?: SdkEndpoint; note?: string } {
	const custom = target.resolve?.(r, m)
	if (custom) {
		return custom
	}
	let current: ResourceMethod | undefined = m
	for (let hop = 0; current && !current.sdkFn && current.delegatesTo && hop < 3; hop++) {
		current = byName.get(current.delegatesTo)
	}
	return {
		endpoint: current?.sdkFn ? endpoints.get(current.sdkFn) : undefined,
		note: m.delegatesTo ? `paginates <code>${m.delegatesTo}</code>` : undefined,
	}
}

function generate(
	config: DocsConfig,
	target: DocTarget,
	endpoints: Map<string, SdkEndpoint>,
): void {
	const { root, resultType, errorClass } = config
	const v = target.varName
	const files = readdirSync(join(root, 'src', target.dir, 'resources'), { recursive: true })
		.map(String)
		.filter((f) => f.endsWith('.ts'))
		.sort()
	const resources = files
		.flatMap((file) => parseResourceFile(root, target, file))
		.filter((r) => r.methods.length > 0)
	const totalMethods = resources.reduce((n, r) => n + r.methods.length, 0)
	const optionsBlock = parseClientOptions(root, target)
	const errorFields = [
		'message',
		'status?',
		'body',
		'request?',
		'response?',
		'cause?',
		...(config.extraErrorFields ?? []),
	]
		.map((f) => `<code>${f}</code>`)
		.join(', ')

	const nav = resources
		.map(
			(r) =>
				`<a class="nav-link" href="#${v}-${r.property}" data-target="${v}-${r.property}"><code>${v}.${r.property}</code><span>${r.methods.length}</span></a>`,
		)
		.join('\n')

	const sections = resources
		.map((r) => {
			const byName = new Map(r.methods.map((m) => [m.name, m]))
			const cards = r.methods
				.map((m) => {
					const { endpoint: ep, note } = resolveEndpoint(target, r, m, endpoints, byName)
					const methodClass = ep ? (METHOD_CLASS[ep.method] ?? 'other') : 'other'
					const search =
						`${v}.${r.property}.${m.signature} ${m.doc} ${m.sdkFn ?? ''} ${ep ? `${ep.method} ${ep.url}` : ''}`
							.toLowerCase()
							.replace(/"/g, '')
					const endpoint = ep
						? `<span class="ep"><span class="badge ${methodClass}">${ep.method}</span><code>${escapeHtml(ep.url)}</code></span>`
						: ''
					const sdk = m.sdkFn
						? `<span class="sdk">SDK: <code>${m.sdkFn}</code></span>`
						: ''
					const noteHtml = note ? `<span class="note">${note}</span>` : ''
					const fullSig = `${v}.${r.property}.${m.signature}`
					return `<article class="method" data-search="${escapeHtml(search)}">
<h4><code>${escapeHtml(fullSig)}</code></h4>
${m.doc ? renderDoc(m.doc) : ''}
<div class="meta">${endpoint}${sdk}${noteHtml}</div>
</article>`
				})
				.join('\n')
			return `<details class="resource" id="${v}-${r.property}" open>
<summary><code>${v}.${r.property}</code><span class="count">${r.methods.length} methods</span><span class="src">${r.file}</span></summary>
${r.doc ? renderDoc(r.doc) : ''}
${cards}
</details>`
		})
		.join('\n')

	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${target.title} (${target.factoryFn}) — API reference</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --fg: #1a1a1a; --muted: #666; --card: #f6f6f4; --border: #ddd; --accent: #0b5fff; }
@media (prefers-color-scheme: dark) { :root { --bg: #141414; --fg: #e8e8e8; --muted: #aaa; --card: #1e1e1e; --border: #333; --accent: #7aa5ff; } }
* { box-sizing: border-box; }
body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); margin: 0; line-height: 1.5; }
header.top { position: sticky; top: 0; background: var(--bg); border-bottom: 1px solid var(--border); padding: 1rem; z-index: 10; }
header.top h1 { margin: 0 0 0.25rem; font-size: 1.4rem; }
header.top p.sub { margin: 0 0 0.75rem; color: var(--muted); }
.controls { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
.controls input[type="search"] { flex: 1; min-width: 200px; padding: 0.5rem; font-size: 1rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); }
.controls button { padding: 0.5rem 0.75rem; cursor: pointer; border: 1px solid var(--border); border-radius: 6px; background: var(--card); color: var(--fg); }
.controls #count { color: var(--muted); font-size: 0.9rem; }
.layout { display: grid; grid-template-columns: 260px minmax(0, 1fr); align-items: start; }
aside.sidebar { position: sticky; top: var(--top, 170px); max-height: calc(100vh - var(--top, 170px)); overflow-y: auto; border-right: 1px solid var(--border); padding: 1rem 0.75rem 2rem 1rem; }
aside.sidebar nav { display: flex; flex-direction: column; gap: 0.15rem; }
.side-label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin: 0.75rem 0 0.25rem; }
.side-label:first-child { margin-top: 0; }
.nav-link { display: flex; justify-content: space-between; gap: 0.5rem; text-decoration: none; color: var(--fg); padding: 0.3rem 0.6rem; border-radius: 6px; font-size: 0.9rem; }
.nav-link:hover { background: var(--card); }
.nav-link.active { background: var(--card); outline: 1px solid var(--accent); }
.nav-link span { color: var(--muted); }
main { padding: 1rem; max-width: 960px; min-width: 0; }
main h2, details.resource { scroll-margin-top: calc(var(--top, 170px) + 12px); }
@media (max-width: 860px) {
  .layout { display: block; }
  aside.sidebar { position: static; max-height: none; border-right: none; border-bottom: 1px solid var(--border); padding: 0.75rem 1rem; }
  aside.sidebar nav { flex-direction: row; overflow-x: auto; gap: 0.4rem; align-items: center; }
  .side-label { display: none; }
  .nav-link { white-space: nowrap; border: 1px solid var(--border); }
}
pre { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 0.75rem; overflow-x: auto; }
details.resource { border: 1px solid var(--border); border-radius: 8px; margin: 1rem 0; padding: 0 1rem 1rem; }
details.resource summary { cursor: pointer; padding: 0.75rem 0; font-size: 1.1rem; }
details.resource summary .count { color: var(--muted); margin-left: 0.5rem; font-size: 0.9rem; }
details.resource summary .src { display: block; font-size: 0.8rem; color: var(--muted); }
article.method { border-top: 1px solid var(--border); padding: 0.75rem 0; }
article.method h4 { margin: 0 0 0.4rem; display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
article.method h4 code { overflow-wrap: anywhere; }
.meta { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center; font-size: 0.85rem; color: var(--muted); margin-top: 0.4rem; }
.badge { font-weight: 700; font-size: 0.75rem; padding: 0.1rem 0.4rem; border-radius: 4px; color: #fff; }
.badge.get { background: #2a7f3f; } .badge.post { background: #0b5fff; } .badge.put { background: #b26a00; }
.badge.del { background: #c0392b; } .badge.patch { background: #6c3483; } .badge.other { background: #666; }
.note { font-style: italic; }
#empty { padding: 2rem 1rem; color: var(--muted); }
footer { padding: 1rem; color: var(--muted); font-size: 0.85rem; border-top: 1px solid var(--border); }
code { font-family: ui-monospace, monospace; }
</style>
</head>
<body>
<header class="top">
<h1>${target.title} (<code>${target.factoryFn}</code>)</h1>
<p class="sub">${resources.length} resources, ${totalMethods} methods. All methods resolve to <code>${resultType}&lt;T&gt;</code> (a <code>better-result</code> <code>Result</code>) holding the success body or the error (<code>${errorClass}</code>); they never throw. Regenerate with <code>bun run docs</code>.</p>
<div class="controls">
<input id="q" type="search" placeholder="${target.placeholder}" autocomplete="off">
<button type="button" id="expand">Expand all</button>
<button type="button" id="collapse">Collapse all</button>
<span id="count" aria-live="polite"></span>
</div>
</header>
<div class="layout">
<aside class="sidebar"><nav aria-label="Page navigation">
<div class="side-label">Guide</div>
<a class="nav-link" href="#usage" data-target="usage">Usage</a>
<a class="nav-link" href="#options" data-target="options">${target.factoryFn}(options)</a>
<a class="nav-link" href="#errors" data-target="errors">${errorClass}</a>
<div class="side-label">Resources</div>
${nav}</nav></aside>
<main>
<h2 id="usage">Usage</h2>
<pre><code>${escapeHtml(target.usage)}</code></pre>
<h2 id="options">${target.factoryFn}(options)</h2>
<p>${target.optionsNote}</p>
<pre><code>interface ${target.optionsInterface} {
${escapeHtml(optionsBlock)}
}</code></pre>
<h2 id="errors">${errorClass}</h2>
<p>Error branch of every <code>${resultType}</code>: returned (never thrown) on any non-2xx response or failed request. A <code>better-result</code> <code>TaggedError</code> with <code>_tag: '${errorClass}'</code>. Fields: ${errorFields} (<code>status</code> is unset for network errors). Check with <code>result.isErr()</code>, then read <code>result.error</code>; chain calls with <code>Result.gen</code>.</p>
${target.note ?? ''}
<h2 id="resources">Resources</h2>
${sections}
<p id="empty" hidden>No methods match the current filter.</p>
</main>
</div>
<footer>DO NOT EDIT — generated by <code>bun run docs</code>. Edit JSDoc in <code>src/${target.dir}/**/*.ts</code> instead. Raw generated SDK (<code>src/generated/sdk.gen.ts</code>, ${endpoints.size} functions) is documented via JSDoc/OpenAPI, not here.</footer>
<script>
const q = document.getElementById('q');
const methods = Array.from(document.querySelectorAll('.method'));
const sections = Array.from(document.querySelectorAll('details.resource'));
const empty = document.getElementById('empty');
const count = document.getElementById('count');
function apply() {
  const needle = q.value.trim().toLowerCase();
  let visible = 0;
  for (const m of methods) {
    const hay = m.getAttribute('data-search') || '';
    const hit = !needle || hay.includes(needle);
    m.hidden = !hit;
    if (hit) visible++;
  }
  for (const s of sections) {
    const cards = Array.from(s.querySelectorAll('.method'));
    const any = cards.some((m) => !m.hidden);
    s.hidden = !any;
    if (needle && any) s.open = true;
  }
  count.textContent = visible + ' of ' + methods.length + ' methods';
  empty.hidden = visible !== 0;
}
q.addEventListener('input', apply);
apply();
function setTop() {
  const h = document.querySelector('header.top');
  if (h) document.documentElement.style.setProperty('--top', h.offsetHeight + 8 + 'px');
}
setTop();
window.addEventListener('resize', setTop);
const links = Array.from(document.querySelectorAll('.nav-link'));
const targets = links
  .map((a) => document.getElementById(a.getAttribute('data-target') || ''))
  .filter((el) => el);
function spy() {
  const top = (document.querySelector('header.top') || { offsetHeight: 170 }).offsetHeight + 24;
  let current = '';
  for (const el of targets) {
    if (el.getBoundingClientRect().top <= top) current = el.id;
  }
  for (const a of links) {
    const on = a.getAttribute('data-target') === current;
    if (on) a.classList.add('active');
    else a.classList.remove('active');
  }
}
document.addEventListener('scroll', spy, { passive: true });
spy();
document.getElementById('expand').addEventListener('click', () => {
  for (const s of sections) {
    if (!s.hidden) s.open = true;
  }
});
document.getElementById('collapse').addEventListener('click', () => {
  for (const s of sections) s.open = false;
});
</script>
</body>
</html>
`
	mkdirSync(join(root, 'docs'), { recursive: true })
	const outFile = join(root, 'docs', target.outFile)
	writeFileSync(outFile, `${html.trimEnd()}\n`)
	console.log(`Wrote ${outFile}: ${resources.length} resources, ${totalMethods} methods`)
}

/** Write one HTML reference per target into `<root>/docs/`. */
export function generateDocs(config: DocsConfig): void {
	const endpoints = parseSdkEndpoints(config.root)
	for (const target of config.targets) {
		generate(config, target, endpoints)
	}
}
