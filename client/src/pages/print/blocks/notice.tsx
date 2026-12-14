import type { NoticeBlock } from 'shared/src/documents'
import type { JSX } from 'solid-js'
import { documentText } from '../text'

export function NoticeBlockView(props: { block: NoticeBlock }): JSX.Element {
	return (
		<p
			class="print-notice"
			classList={{ 'print-notice-warning': props.block.tone === 'warning' }}
		>
			{documentText(props.block.text)}
		</p>
	)
}
