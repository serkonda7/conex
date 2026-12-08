import type { AiSourceJson } from 'shared/src/types'
import { For, type JSX, Show } from 'solid-js'
import { t } from '../i18n'

/** The web pages an AI proposal rests on; nothing without any. */
export function AiSources(props: { sources: AiSourceJson[] }): JSX.Element {
	return (
		<Show when={props.sources.length > 0}>
			<h3>{t('aiUpdate.sources')}</h3>
			<ul class="template-sync-list">
				<For each={props.sources}>
					{(source: AiSourceJson): JSX.Element => (
						<li>
							<a
								href={source.url}
								target="_blank"
								rel="noopener noreferrer"
								title={source.url}
							>
								{source.title || source.url}
							</a>
						</li>
					)}
				</For>
			</ul>
		</Show>
	)
}
