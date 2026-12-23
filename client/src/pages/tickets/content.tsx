import { type JSX, Show } from 'solid-js'
import { formatRelative, formatTime } from '../../lib/time'

/**
 * Ticket description or comment as plain text: the ticket system stores HTML, which is
 * never rendered here (it comes from outside); line breaks are kept.
 */
export function contentText(content: string): string {
	if (!/<[a-z!/][^>]*>/i.test(content)) {
		return content
	}
	const html = content
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|li|tr|h[1-6])>/gi, (tag: string) => `${tag}\n`)
	const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
	return text.replace(/\n{3,}/g, '\n\n').trim()
}

/** Time as "3 hours ago" with the exact time on hover; `—` when unknown. */
export function Time(props: { seconds: number | null }): JSX.Element {
	return (
		<Show when={props.seconds} fallback="—">
			{(seconds: () => number) => (
				<span title={formatTime(seconds())}>{formatRelative(seconds())}</span>
			)}
		</Show>
	)
}
