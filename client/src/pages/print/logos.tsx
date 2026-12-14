/** Customer and MSP logo side by side; nothing when neither is set. */
import { For, type JSX, Show } from 'solid-js'
import { logo_file_url } from '../../api/attachments'
import { useDocument } from './context'

export function DocumentLogos(props: { class: string }): JSX.Element {
	const context = useDocument()
	const ids = (): number[] =>
		[context?.header.logos?.tenant, context?.header.logos?.msp].filter(
			(id): id is number => typeof id === 'number',
		)
	return (
		<Show when={ids().length > 0}>
			<div class={props.class}>
				{/* Paged.js moves the outer element into the margin, so the row is inside. */}
				<div class="print-logo-row">
					<For each={ids()}>{(id: number) => <img src={logo_file_url(id)} alt="" />}</For>
				</div>
			</div>
		</Show>
	)
}
