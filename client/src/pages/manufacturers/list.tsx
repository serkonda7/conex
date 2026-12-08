import { type JSX, Show } from 'solid-js'
import {
	delete_manufacturer,
	fetch_manufacturers,
	type ManufacturerListRow,
	type ManufacturerSort,
} from '../../api/templates'
import { BulkAiActions, BulkAiDialog, createBulkAi } from '../../components/bulk_ai'
import { CountLink, descriptionColumn, nameColumn } from '../../components/data_table'
import { EntityListPage, useEntityList } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { SpecLink } from '../device_types/spec_link'
import { manufacturerBulkAi } from './bulk_ai'

/**
 * /manufacturers — manufacturer list: search, sortable columns with the
 * catalog and usage counts, and icon actions with delete in a row menu.
 * Checked rows can be updated with the AI in one run.
 */
export function ManufacturersPage(): JSX.Element {
	const list = useEntityList({
		noun: 'noun.manufacturer',
		sort: 'name' as ManufacturerSort,
		fetch: fetch_manufacturers,
		remove: delete_manufacturer,
	})
	const bulk = createBulkAi(list.setError)

	return (
		<>
			<EntityListPage
				list={list}
				selection={bulk.selection}
				headerActions={<BulkAiActions bulk={bulk} />}
				title={tp('entity.manufacturer', 2)}
				addHref="/manufacturers/add"
				columns={[
					nameColumn<ManufacturerListRow>(t('common.name'), '/manufacturers', {
						sortable: true,
					}),
					descriptionColumn({ sortable: true }),
					{
						key: 'website',
						label: t('manufacturer.website'),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element =>
							m.website ? <SpecLink url={m.website} /> : <span>—</span>,
					},
					{
						key: 'support_url',
						label: t('manufacturer.supportUrl'),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element =>
							m.support_url ? <SpecLink url={m.support_url} /> : <span>—</span>,
					},
					{
						key: 'device_types',
						label: tp('entity.deviceType', 2),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element => (
							<CountLink
								count={m.device_type_count}
								href={`/device-types?manufacturer=${m.id}`}
							/>
						),
					},
					{
						key: 'rack_types',
						label: tp('entity.rackType', 2),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element => (
							<CountLink
								count={m.rack_type_count}
								href={`/rack-types?manufacturer=${m.id}`}
							/>
						),
					},
					{
						key: 'devices',
						label: tp('entity.device', 2),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element => (
							<CountLink
								count={m.device_count}
								href={`/devices?manufacturer=${m.id}&kind=device`}
							/>
						),
					},
					{
						key: 'past_eol',
						label: t('manufacturer.pastEol'),
						sortable: true,
						getValue: (m: ManufacturerListRow): JSX.Element => (
							<Show when={m.past_eol_count > 0} fallback="0">
								<a
									class="badge badge-warning"
									href={`/devices?manufacturer=${m.id}&past_eol=true`}
								>
									{m.past_eol_count}
								</a>
							</Show>
						),
					},
				]}
				columnsKey="manufacturers"
				defaultColumns={[
					'name',
					'website',
					'device_types',
					'rack_types',
					'devices',
					'past_eol',
				]}
				rowName={(m: ManufacturerListRow): string => m.name}
				editHref={(m: ManufacturerListRow): string => `/manufacturers/${m.id}/edit`}
				emptyText={t('manufacturer.empty')}
			/>
			<BulkAiDialog bulk={bulk} kind={manufacturerBulkAi} />
		</>
	)
}
