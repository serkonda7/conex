/** Last Terra Cloud Backup import: its card on the integrations page and the page header line. */
import { IconCloudUpload } from '@tabler/icons-solidjs'
import type { TerraLastImport } from 'shared/src/schemas'
import { type Accessor, createSignal, type JSX, Show } from 'solid-js'
import { fetch_terra_last_import } from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { t } from '../../i18n'
import { createRecord } from '../../lib/resource'
import { formatRelative, formatTime } from '../../lib/time'
import { IntegrationCard } from './integration_card'

/**
 * "Last import: …" of the newest stored report, with upload and file time on
 * hover (`detailed`: exact times written out). `at` undefined = still loading
 * (nothing shown), null = never imported.
 */
export function LastImport(props: {
	at: TerraLastImport | null | undefined
	detailed?: boolean
}): JSX.Element {
	return (
		<Show when={props.at !== undefined}>
			<span classList={{ 'integration-meta': !props.detailed }}>
				<Show when={props.at} fallback={t('terra.neverImported')}>
					{(at: Accessor<TerraLastImport>) => (
						<span
							title={[
								t('terra.uploaded', { time: formatTime(at().uploaded_at) }),
								at().file_modified !== null &&
									t('terra.fileModified', {
										time: formatTime(at().file_modified ?? 0),
									}),
							]
								.filter(Boolean)
								.join(' · ')}
						>
							{t('terra.lastImport', {
								time: props.detailed
									? formatTime(at().uploaded_at)
									: formatRelative(at().uploaded_at),
							})}
							<Show when={props.detailed && at().file_modified !== null}>
								{' · '}
								{t('terra.fileModified', {
									time: formatTime(at().file_modified ?? 0),
								})}
							</Show>
						</span>
					)}
				</Show>
			</span>
		</Show>
	)
}

/** Terra Cloud Backup CSV import, with the time of the latest stored report. */
export function TerraCard(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [last] = createRecord(() => true, fetch_terra_last_import, setError)
	return (
		<IntegrationCard
			name={t('module.backup')}
			description={t('terra.description')}
			icon={IconCloudUpload}
			href="/integrations/terra"
			status={<LastImport at={last.loading ? undefined : last()} />}
			details={<InlineError message={error()} />}
		/>
	)
}
