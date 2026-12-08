import { IconCpu, IconDevices, IconSparkles, IconTemplate } from '@tabler/icons-solidjs'
import { createSignal, type JSX, Show } from 'solid-js'
import { delete_manufacturer, fetch_manufacturer } from '../../api/templates'
import {
	DetailHeader,
	DetailShell,
	type DetailStat,
	DetailStats,
	DetailSubtitle,
	SpecSheetComments,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { createAssistant } from '../../lib/assistant'
import { createRecord } from '../../lib/resource'
import { SpecLink } from '../device_types/spec_link'
import { ManufacturerAiUpdateDialog } from './ai_update_dialog'

/**
 * /manufacturers/:id — manufacturer detail: cards linking its device types,
 * rack types and devices, and a spec sheet (contact, usage, comments).
 */
export function ManufacturerDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [manufacturer] = createRecord(id, fetch_manufacturer, setError)
	const assistant = createAssistant()
	const [updatingWithAi, setUpdatingWithAi] = createSignal(false)

	const handleDelete = useDetailDelete({
		noun: 'noun.manufacturer',
		name: () => manufacturer()?.name,
		id: props.id,
		remove: delete_manufacturer,
		setError,
		listRoute: '/manufacturers',
	})

	const stats = (): DetailStat[] => {
		const m = manufacturer()
		if (!m) {
			return []
		}
		const relatedStats: DetailStat[] = [
			{
				key: 'device-types',
				count: m.device_type_count,
				noun: 'entity.deviceType',
				icon: IconCpu,
				href: `/device-types?manufacturer=${props.id}`,
			},
			{
				key: 'rack-types',
				count: m.rack_type_count,
				noun: 'entity.rackType',
				icon: IconTemplate,
				href: `/rack-types?manufacturer=${props.id}`,
			},
			{
				key: 'devices',
				count: m.device_count,
				noun: 'entity.device',
				icon: IconDevices,
				href: `/devices?manufacturer=${props.id}&kind=device`,
			},
		]
		return relatedStats.filter((stat: DetailStat) => stat.count > 0)
	}

	return (
		<div>
			<DetailShell
				name={manufacturer()?.name}
				record={manufacturer}
				loadingText={t('manufacturer.loadingOne')}
				emptyText={t('manufacturer.notFound')}
			>
				<DetailHeader
					name={manufacturer()?.name}
					editHref={`/manufacturers/${props.id}/edit`}
					onDelete={handleDelete}
					actions={
						<Show when={assistant.available()}>
							<button type="button" onClick={() => setUpdatingWithAi(true)}>
								<IconLabel icon={IconSparkles}>{t('aiUpdate.button')}</IconLabel>
							</button>
						</Show>
					}
				/>
				<DetailSubtitle description={manufacturer()?.description} />
				<DetailStats label={t('manufacturer.related')} stats={stats()} />

				<section class="spec-sheet" aria-label={t('manufacturer.details')}>
					<section>
						<h4>{t('manufacturer.section.contact')}</h4>
						<dl>
							<dt>{t('manufacturer.website')}</dt>
							<dd>
								<Show when={manufacturer()?.website} fallback="—">
									{(url: () => string): JSX.Element => <SpecLink url={url()} />}
								</Show>
							</dd>
							<dt>{t('manufacturer.supportUrl')}</dt>
							<dd>
								<Show when={manufacturer()?.support_url} fallback="—">
									{(url: () => string): JSX.Element => <SpecLink url={url()} />}
								</Show>
							</dd>
						</dl>
					</section>
					<section>
						<h4>{t('deviceType.section.usage')}</h4>
						<dl>
							<dt>{t('manufacturer.pastEol')}</dt>
							<dd>
								<Show when={(manufacturer()?.past_eol_count ?? 0) > 0} fallback="0">
									<a
										class="badge badge-warning"
										href={`/devices?manufacturer=${props.id}&past_eol=true`}
									>
										{tp(
											'manufacturer.pastEolDevices',
											manufacturer()?.past_eol_count ?? 0,
										)}
									</a>
								</Show>
							</dd>
						</dl>
					</section>
					<SpecSheetComments text={manufacturer()?.comments} />
				</section>
			</DetailShell>

			<Show when={updatingWithAi()}>
				<ManufacturerAiUpdateDialog
					manufacturer_id={props.id}
					name={manufacturer()?.name ?? ''}
					on_applied={() => setUpdatingWithAi(false)}
					on_close={() => setUpdatingWithAi(false)}
				/>
			</Show>

			<InlineError message={error()} />
		</div>
	)
}
