import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const SDK_GEN = join(ROOT, 'src', 'generated', 'sdk.gen.ts')
const CONNECTOR_URL = '/v1/connector/consoles/{consoleId}/{path}'

interface DocTarget {
	/** Directory below `src/` holding `client.ts` and `resources/`. */
	dir: string
	/** Variable name used in signatures and anchors, e.g. `unifi`. */
	varName: string
	factoryFn: string
	optionsInterface: string
	title: string
	outFile: string
	placeholder: string
	usage: string
	optionsNote: string
	note: string
	propertyByFactory: Record<string, string>
}

const TARGETS: DocTarget[] = [
	{
		dir: 'site-manager',
		varName: 'unifi',
		factoryFn: 'createUnifiClient',
		optionsInterface: 'CreateUnifiClientOptions',
		title: 'UniFi Site Manager client',
		outFile: 'unifi-client.html',
		placeholder: 'Filter methods, e.g. hosts, iterate, GET /v1/sites',
		usage: `import { createUnifiClient } from '@serkonda7/unifi-api'

const unifi = createUnifiClient({
  apiKey: process.env.UNIFI_API_KEY!, // created at unifi.ui.com → API
})

const hosts = await unifi.hosts.listAll()
unifi.setApiKey(nextKey) // rotate without rebuilding`,
		optionsNote:
			'Isolated hey-api instance (no shared <code>client</code> singleton). <code>baseUrl</code> defaults to <code>https://api.ui.com</code>.',
		note: '<p><strong>Note:</strong> methods return the envelope <code>data</code> directly and throw <code>UnifiApiError</code> on non-2xx responses. The <code>connector</code> passes upstream Network/Protect responses through unchanged.</p>',
		propertyByFactory: {
			createHostsResource: 'hosts',
			createSitesResource: 'sites',
			createDevicesResource: 'devices',
			createIspMetricsResource: 'ispMetrics',
			createSdWanResource: 'sdWan',
			createConnectorResource: 'connector',
		},
	},
]

interface SdkEndpoint {
	method: string
	url: string
}

interface InnerFn {
	/** Parameter list and return type, without the function name. */
	signatureBody: string
	body: string
}

interface ResourceMethod {
	name: string
	signature: string
	doc: string
	sdkFn: string | null
	/** Method this one delegates to (`iterate`/`list`), when there is no direct SDK call. */
	delegatesTo: string | null
	body: string
}

interface Resource {
	factory: string
	property: string
	doc: string
	file: string
	methods: ResourceMethod[]
}

function cleanDoc(raw: string): string {
	return raw
		.split('\n')
		.map((l) => l.replace(/^\s*\*\s?/, '').trimEnd())
		.join('\n')
		.trim()
		.replace(/^\n+|\n+$/g, '')
}

function normalizeParams(raw: string): string {
	return raw
		.replace(/\s+/g, ' ')
		.replace(/,(\s*\))/g, '$1')
		.replace(/,\s*$/, '')
		.trim()
}

/** Index of the `}` matching the `{` at `open` (or `src.length` if unbalanced). */
function scanBrace(src: string, open: number): number {
	let depth = 0
	for (let j = open; j < src.length; j++) {
		if (src[j] === '{') {
			depth++
		} else if (src[j] === '}') {
			depth--
			if (depth === 0) {
				return j
			}
		}
	}
	return src.length
}

function parseSdkEndpoints(): Map<string, SdkEndpoint> {
	const src = readFileSync(SDK_GEN, 'utf8')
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

/**
 * Parse the JSDoc'd members of the factory's returned object literal. Some
 * resources declare the implementation as an inner function (`async function
 * list(...)`, `function iterate(...)`) and only reference it by shorthand in
 * the object literal, so the JSDoc and the signature live in different places:
 * the doc is on the shorthand property, the signature on the inner function.
 */
function parseMembers(obj: string, fns: Map<string, InnerFn>): ResourceMethod[] {
	const methods: ResourceMethod[] = []
	let cursor = 0
	while (cursor < obj.length) {
		const docStart = obj.indexOf('/**', cursor)
		if (docStart === -1) {
			break
		}
		const docEnd = obj.indexOf('*/', docStart)
		if (docEnd === -1) {
			break
		}
		const doc = cleanDoc(obj.slice(docStart + 3, docEnd))
		let pos = docEnd + 2
		while (pos < obj.length && /\s/.test(obj[pos] ?? '')) {
			pos++
		}
		const tail = obj.slice(pos)
		let name = ''
		let signature = ''
		let body = ''

		// `async listAll(...): Promise<...> {` / `network(...) {` (method definition).
		let match = tail.match(/^async\s+(\w+)\s*\(([\s\S]*?)\)\s*(?::\s*([^{]+?))?\s*\{/)
		if (!match) {
			match = tail.match(/^(\w+)(?:<[^<>]*>)?\s*\(([\s\S]*?)\)\s*(?::\s*([^{]+?))?\s*\{/)
		}
		if (match) {
			name = match[1]
			const params = normalizeParams(match[2])
			const ret = (match[3] ?? 'unknown').replace(/\s+/g, ' ').trim()
			signature = `${name}(${params}): ${ret}`
			const open = pos + match[0].length - 1
			const close = scanBrace(obj, open)
			body = obj.slice(open, close)
			cursor = close + 1
		} else {
			// `delete: remove,` (alias to an inner function) or `list,` (shorthand).
			const alias = tail.match(/^(\w+)\s*:\s*(\w+)\s*,/)
			const shorthand = alias ? null : tail.match(/^(\w+)\s*,/)
			const ref = alias?.[2] ?? shorthand?.[1]
			if (ref === undefined) {
				cursor = docEnd + 2
				continue
			}
			name = alias?.[1] ?? shorthand?.[1] ?? ref
			const inner = fns.get(ref)
			signature = `${name}${inner?.signatureBody ?? '(): unknown'}`
			body = inner?.body ?? ''
			cursor = pos + (alias?.[0] ?? shorthand?.[0] ?? '').length
		}

		const sdkCall = body.match(/await (\w+)\(/)
		const sdkFn = sdkCall ? sdkCall[1] : null
		const delegate = sdkFn ? null : body.match(/\b(list|iterate)\(/)
		methods.push({
			name,
			signature,
			doc,
			sdkFn,
			delegatesTo: delegate ? delegate[1] : null,
			body,
		})
	}
	return methods
}

function parseResourceFile(target: DocTarget, file: string): Resource[] {
	const src = readFileSync(join(ROOT, 'src', target.dir, 'resources', file), 'utf8')
	// One file may export multiple factories.
	const factoryStarts: { factory: string; index: number; doc: string }[] = []
	const factoryRe = /\/\*\*((?:[^*]|\*(?!\/))*)\*\/\s*export function (\w+)\(client: Client\)/g
	for (const fm of src.matchAll(factoryRe)) {
		const index = fm.index ?? 0
		factoryStarts.push({ factory: fm[2], index, doc: cleanDoc(fm[1]) })
	}
	if (factoryStarts.length === 0) {
		return []
	}
	return factoryStarts.map((f, i) => {
		const span = src.slice(f.index, factoryStarts[i + 1]?.index ?? src.length)

		// Inner functions carry the real signatures (and bodies) of shorthand members.
		const fns = new Map<string, InnerFn>()
		const funcRe =
			/(?:async\s+)?function\s+(\w+)(?:<[^<>]*>)?\s*\(([\s\S]*?)\)\s*(?::\s*([^{}]+?))?\s*\{/g
		for (const fm of span.matchAll(funcRe)) {
			const open = (fm.index ?? 0) + fm[0].length - 1
			const close = scanBrace(span, open)
			const params = normalizeParams(fm[2])
			const ret = (fm[3] ?? 'unknown').replace(/\s+/g, ' ').trim()
			fns.set(fm[1], {
				signatureBody: `(${params}): ${ret}`,
				body: span.slice(open, close),
			})
		}

		// Only members of the factory's own returned object count; parsing that
		// region also avoids picking up the methods nested inside `forConsole`.
		const returnIdx = span.lastIndexOf('return {')
		const objOpen = returnIdx + 'return '.length
		const objClose = scanBrace(span, objOpen)
		const methods = parseMembers(span.slice(objOpen + 1, objClose), fns)

		return {
			factory: f.factory,
			property: target.propertyByFactory[f.factory] ?? f.factory,
			doc: f.doc,
			file: `src/${target.dir}/resources/${file}`,
			methods,
		}
	})
}

function parseClientOptions(target: DocTarget): string {
	const src = readFileSync(join(ROOT, 'src', target.dir, 'client.ts'), 'utf8')
	const match = src.match(
		new RegExp(`export interface ${target.optionsInterface} \\{([\\s\\S]*?)\\n\\}`),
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
	ANY: 'other',
}

function resolveEndpoint(
	r: Resource,
	m: ResourceMethod,
	endpoints: Map<string, SdkEndpoint>,
	byName: Map<string, ResourceMethod>,
): { endpoint?: SdkEndpoint; note?: string } {
	if (r.property === 'connector') {
		let http: string | null = null
		if (m.name === 'request') {
			http = 'ANY'
		} else {
			const direct = m.body.match(/request(?:<[^>]*>)?\(\s*'(GET|POST|PUT|PATCH|DELETE)'/)
			if (direct) {
				http = direct[1]
			} else if (['forConsole', 'network', 'protect'].includes(m.name)) {
				http = 'ANY'
			}
		}
		const note =
			m.name === 'forConsole'
				? 'returns a console-bound connector (pass a <code>prefix</code> for custom paths)'
				: m.name === 'network'
					? 'returns a console-bound connector (prefix <code>network/integration</code>)'
					: m.name === 'protect'
						? 'returns a console-bound connector (prefix <code>protect/integration</code>)'
						: undefined
		return { endpoint: http ? { method: http, url: CONNECTOR_URL } : undefined, note }
	}

	let sdkFn = m.sdkFn
	if (!sdkFn && m.delegatesTo) {
		// `iterate` -> `list` and `listAll` -> `iterate` -> `list`.
		const first = byName.get(m.delegatesTo)
		const second = first?.delegatesTo ? byName.get(first.delegatesTo) : undefined
		sdkFn = first?.sdkFn ?? second?.sdkFn ?? null
	}
	return {
		endpoint: sdkFn ? endpoints.get(sdkFn) : undefined,
		note: m.delegatesTo ? `paginates <code>${m.delegatesTo}</code>` : undefined,
	}
}

function generate(target: DocTarget, endpoints: Map<string, SdkEndpoint>): void {
	const v = target.varName
	const files = readdirSync(join(ROOT, 'src', target.dir, 'resources'))
		.filter((f) => f.endsWith('.ts'))
		.sort()
	const resources: Resource[] = files.flatMap((file) => parseResourceFile(target, file))
	const totalMethods = resources.reduce((n, r) => n + r.methods.length, 0)
	const optionsBlock = parseClientOptions(target)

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
					const { endpoint: ep, note } = resolveEndpoint(r, m, endpoints, byName)
					const methodClass = ep ? (METHOD_CLASS[ep.method] ?? 'other') : 'other'
					const search =
						`${v}.${r.property}.${m.signature} ${m.doc} ${m.sdkFn ?? ''} ${ep ? `${ep.method} ${ep.url}` : ''}`
							.toLowerCase()
							.replace(/"/g, '')
					const endpoint = ep
						? `<span class="ep"><span class="badge ${methodClass}">${ep.method}</span><code>${escapeHtml(ep.url)}</code></span><span class="sr-only">${ep.method} ${escapeHtml(ep.url)}</span>`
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
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
#empty { padding: 2rem 1rem; color: var(--muted); }
footer { padding: 1rem; color: var(--muted); font-size: 0.85rem; border-top: 1px solid var(--border); }
code { font-family: ui-monospace, monospace; }
</style>
</head>
<body>
<header class="top">
<h1>${target.title} (<code>${target.factoryFn}</code>)</h1>
<p class="sub">${resources.length} resources, ${totalMethods} methods. All methods return the envelope <code>data</code> directly and throw <code>UnifiApiError</code> on non-2xx. Regenerate with <code>bun run docs</code>.</p>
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
<a class="nav-link" href="#errors" data-target="errors">UnifiApiError</a>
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
<h2 id="errors">UnifiApiError</h2>
<p>Thrown on any non-2xx response. Fields: <code>message</code>, <code>status?</code>, <code>body</code>, <code>request?</code>, <code>response?</code>, <code>code?</code>, <code>traceId?</code>, <code>retryAfter?</code>. Catch with <code>error instanceof UnifiApiError</code>.</p>
${target.note}
<h2 id="resources">Resources</h2>
${sections}
<p id="empty" hidden>No methods match the current filter.</p>
</main>
</div>
<footer>DO NOT EDIT — generated by <code>bun run docs</code>. Edit JSDoc in <code>src/${target.dir}/**/*.ts</code> instead. Raw generated SDK (<code>src/generated/sdk.gen.ts</code>) is documented via JSDoc/OpenAPI, not here.</footer>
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
	mkdirSync(join(ROOT, 'docs'), { recursive: true })
	const outFile = join(ROOT, 'docs', target.outFile)
	writeFileSync(outFile, `${html.trimEnd()}\n`)
	console.log(`Wrote ${outFile}: ${resources.length} resources, ${totalMethods} methods`)
}

function main(): void {
	const endpoints = parseSdkEndpoints()
	for (const target of TARGETS) {
		generate(target, endpoints)
	}
}

main()
