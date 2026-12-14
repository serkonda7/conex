import type { MarkdownBlock } from 'shared/src/documents'
import type { JSX } from 'solid-js'
import { Markdown } from '../../../components/markdown'

export function MarkdownBlockView(props: { block: MarkdownBlock }): JSX.Element {
	return <Markdown text={props.block.text} />
}
