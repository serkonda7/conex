import type { ContactsBlock } from 'shared/src/documents'
import { For, type JSX, Show } from 'solid-js'

export function ContactsBlockView(props: { block: ContactsBlock }): JSX.Element {
	return (
		<ul class="print-contacts">
			<For each={props.block.contacts}>
				{(contact: ContactsBlock['contacts'][number]) => (
					<li>
						<strong>{contact.name}</strong>
						<Show when={contact.role}>
							<span> · {contact.role}</span>
						</Show>
						<div>{[...contact.phones, ...contact.emails].join(' · ')}</div>
					</li>
				)}
			</For>
		</ul>
	)
}
