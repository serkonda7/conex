import type { TocBlock } from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import { type TocEntry, useDocument } from '../context'
import { documentText } from '../text'

/** Page numbers are filled in by `target-counter()` in print.css. */
export function TocBlockView(props: { block: TocBlock }): JSX.Element {
	const context = useDocument()
	return (
		<nav class="print-contents">
			<h2>{documentText(props.block.heading)}</h2>
			<ol>
				<For each={context?.toc}>
					{(entry: TocEntry) => (
						<li class={`print-contents-level-${entry.level}`}>
							<a href={`#${entry.id}`}>
								<span>{documentText(entry.heading)}</span>
							</a>
						</li>
					)}
				</For>
			</ol>
		</nav>
	)
}
