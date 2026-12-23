import DOMPurify from 'dompurify'
import { Marked, type Token, type TokenizerAndRendererExtension, type Tokens } from 'marked'
import { OPEN_FIELD_PATTERN } from 'shared/src/documents/templates'
import { createMemo, type JSX, Show } from 'solid-js'

const ALLOWED_TAGS: string[] = [
	'p',
	'br',
	'strong',
	'em',
	'del',
	'code',
	'pre',
	'blockquote',
	'ul',
	'ol',
	'li',
	'a',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'table',
	'thead',
	'tbody',
	'tr',
	'th',
	'td',
]

/**
 * `\\server\share` as typed. Ends at whitespace and characters Windows
 * forbids in names; highlighted fill-in fields are part of the path.
 */
const PLAIN_PATH =
	/^\\\\(?=[\p{L}\p{N}.?{&]|<mark>)(?:<mark>[^<]*<\/mark>|[^\s\\*<>|"`])+(?:\\(?:<mark>[^<]*<\/mark>|[^\s\\*<>|"`])*)*/u
/** The same path with its backslashes escaped: `\\\\server\\share`. */
const ESCAPED_PATH = /^\\{4}(?!\\)(?:<mark>[^<]*<\/mark>|\\\S|[^\s\\*<>|"`])+/u
/** What a typed path can follow; not the drive of an escaped `C:\\dir\\file`. */
const PATH_BOUNDARY = /(?:^|[\s("'„“»«=,;/–]|(?:[^\p{L}\p{N}]|[\p{L}\p{N}]{2}):)$/u

/**
 * Network paths print with both leading backslashes and every separator.
 * Markdown alone reads `\\` as an escaped `\` and drops the one in `\_dir`.
 */
const networkPath: TokenizerAndRendererExtension = {
	name: 'networkPath',
	level: 'inline',
	start: (src: string): number | undefined => {
		const at = src.indexOf('\\\\')
		return at === -1 ? undefined : at
	},
	tokenizer: (src: string, before: Token[]): Tokens.Generic | undefined => {
		const escaped = ESCAPED_PATH.exec(src)?.[0]
		if (escaped !== undefined) {
			const html = escaped.replace(/\\([!-/:-@[-`{-~])/g, (_, char: string) =>
				char === '<' ? '&lt;' : char === '&' ? '&amp;' : char,
			)
			return { type: 'networkPath', raw: escaped, html }
		}
		const plain = PLAIN_PATH.exec(src)?.[0]
		if (plain === undefined || !PATH_BOUNDARY.test(before.at(-1)?.raw ?? '')) {
			return undefined
		}
		return { type: 'networkPath', raw: plain, html: plain }
	},
	// Sanitized with the rest of the output.
	renderer: (token: Tokens.Generic): string => String(token.html),
}

const markdown = new Marked({ extensions: [networkPath] })

// In-app and `mailto:`/`tel:` links stay plain (decision 0001).
const NON_EXTERNAL_HREF = /^(\/(?!\/)|(mailto|tel):)/i

// Other links leave the app: open them in a new tab without exposing `window.opener`.
DOMPurify.addHook('afterSanitizeAttributes', (node: Element): void => {
	if (node.tagName === 'A' && !NON_EXTERNAL_HREF.test(node.getAttribute('href') ?? '')) {
		node.setAttribute('target', '_blank')
		node.setAttribute('rel', 'noopener noreferrer')
	}
})

/**
 * Sanitized GitHub-flavored markdown of user-written text; `fallback` when empty.
 * `inline` renders a single-line preview (inline formatting only) for table cells.
 */
export function Markdown(props: {
	text: string | null | undefined
	fallback?: JSX.Element
	inline?: boolean
	/** Highlights fill-in fields `[[…]]` (document texts). */
	openFields?: boolean
}): JSX.Element {
	const html = createMemo((): string => {
		const trimmed = props.text?.trim()
		if (!trimmed) {
			return ''
		}
		const text = props.openFields
			? trimmed.replace(OPEN_FIELD_PATTERN, '<mark>$1</mark>')
			: trimmed
		const raw = props.inline
			? markdown.parseInline(text.replace(/\s+/g, ' '), { async: false, gfm: true })
			: markdown.parse(text, { async: false, breaks: true, gfm: true })
		return DOMPurify.sanitize(raw, {
			ALLOWED_TAGS: props.openFields ? [...ALLOWED_TAGS, 'mark'] : ALLOWED_TAGS,
			ALLOWED_ATTR: ['href', 'title'],
		})
	})
	return (
		<Show when={html()} fallback={props.fallback ?? '—'}>
			<Show when={props.inline} fallback={<div class="markdown" innerHTML={html()} />}>
				<span class="markdown" title={props.text ?? ''} innerHTML={html()} />
			</Show>
		</Show>
	)
}
