import DOMPurify from 'dompurify'
import { marked } from 'marked'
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
			? marked.parseInline(text.replace(/\s+/g, ' '), { async: false, gfm: true })
			: marked.parse(text, { async: false, breaks: true, gfm: true })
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
