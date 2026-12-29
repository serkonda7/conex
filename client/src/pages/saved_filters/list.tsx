import { Result } from 'better-result'
import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	delete_saved_filter,
	fetch_all_saved_filters,
	type SavedFilterEntryJson,
	type SavedFilterJson,
	update_saved_filter,
} from '../../api/saved_filters'
import { fetch_saved_layouts } from '../../api/saved_layouts'
import { FormSection, SelectField } from '../../components/form'
import { type PayloadFields, SavedListPage } from '../../components/saved_list_page'
import { t, tp } from '../../i18n'
import { FilterValueFields, type Values } from './fields'

/** `key = value` lines of a filter; lists join with commas. */
function FilterValues(props: { values: Values }): JSX.Element {
	const pairs = (): [string, string][] =>
		Object.entries(props.values).flatMap(([key, value]): [string, string][] => {
			const text = Array.isArray(value) ? value.join(', ') : value
			return text === '' ? [] : [[key, text]]
		})
	return (
		<Show
			when={pairs().length > 0}
			fallback={<span class="text-muted">{t('savedFilter.noValues')}</span>}
		>
			<span class="saved-filter-values">
				<For each={pairs()}>
					{([key, text]: [string, string]): JSX.Element => (
						<code>
							{key}={text}
						</code>
					)}
				</For>
			</span>
		</Show>
	)
}

/**
 * Names of each table's saved layouts, fetched once per table on first use;
 * `undefined` while loading or after a failed load (then nothing shows as
 * missing).
 */
function useLayoutNames(): (table: string) => string[] | undefined {
	const [names, setNames] = createSignal<Record<string, string[]>>({})
	const requested = new Set<string>()
	return (table: string): string[] | undefined => {
		if (!requested.has(table)) {
			requested.add(table)
			void fetch_saved_layouts(table).then((res) => {
				if (Result.isOk(res)) {
					setNames((all) => ({ ...all, [table]: res.value.map((layout) => layout.name) }))
				}
			})
		}
		return names()[table]
	}
}

/** A saved filter's layout reference, marked when no saved layout has that name. */
function LayoutRef(props: { name: string | undefined; names: string[] | undefined }): JSX.Element {
	const missing = (): boolean =>
		props.names !== undefined && !props.names.includes(props.name ?? '')
	return (
		<Show when={props.name} fallback={<span class="text-muted">—</span>}>
			{(name: () => string): JSX.Element => (
				<Show when={missing()} fallback={<span>{name()}</span>}>
					<span class="text-muted" title={t('savedFilter.layoutMissingHint')}>
						{t('savedFilter.layoutMissing', { name: name() })}
					</span>
				</Show>
			)}
		</Show>
	)
}

/**
 * The edit dialog's fields: the table's filters and a picker over its saved
 * layouts.
 */
function editFields(
	entry: SavedFilterEntryJson,
	names: (table: string) => string[] | undefined,
	onError: (message: string | null) => void,
): PayloadFields<Omit<SavedFilterJson, 'name'>> {
	const [values, setValues] = createSignal<Values>(entry.values)
	const [layout, setLayout] = createSignal(entry.layout ?? '')
	const layoutOptions = (): { value: string; label: string }[] => {
		const known = names(entry.table)
		const options = (known ?? []).map((name) => ({ value: name, label: name }))
		if (entry.layout !== undefined && !known?.includes(entry.layout)) {
			options.push({
				value: entry.layout,
				label: known
					? t('savedFilter.layoutMissing', { name: entry.layout })
					: entry.layout,
			})
		}
		return options
	}
	return {
		fields: (
			<>
				<SelectField
					id="saved-filter-layout"
					label={t('savedFilter.layout')}
					value={layout()}
					onChange={setLayout}
					options={layoutOptions()}
					emptyLabel={t('table.noLayout')}
				/>
				<FormSection title={t('table.filters')}>
					<FilterValueFields
						table={entry.table}
						values={values()}
						onChange={setValues}
						onError={onError}
					/>
				</FormSection>
			</>
		),
		value: () =>
			Result.ok(layout() ? { values: values(), layout: layout() } : { values: values() }),
	}
}

/**
 * /saved-filters — NetBox-style overview of the saved filters of every
 * list, shared by all users. Filters are created from a list's "Saved
 * filters" tab; here they are renamed, their filters and column layout
 * changed (also dropping values the list no longer offers), or deleted. A layout reference no
 * saved layout of the table matches anymore shows as missing.
 */
export function SavedFiltersPage(): JSX.Element {
	const layoutNames = useLayoutNames()
	return (
		<SavedListPage
			title={tp('entity.savedFilter', 2)}
			href="/saved-filters"
			noun={(n: number): string => tp('noun.savedFilter', n)}
			emptyText={t('savedFilter.empty')}
			fetch={fetch_all_saved_filters}
			remove={delete_saved_filter}
			payloadColumns={[
				{
					key: 'values',
					label: t('savedFilter.parameters'),
					render: (e: SavedFilterEntryJson): JSX.Element => (
						<FilterValues values={e.values} />
					),
				},
				{
					key: 'layout',
					label: t('savedFilter.layout'),
					render: (e: SavedFilterEntryJson): JSX.Element => (
						<LayoutRef name={e.layout} names={layoutNames(e.table)} />
					),
				},
			]}
			edit={{
				title: (name: string): string => t('savedFilter.editTitle', { name }),
				idPrefix: 'saved-filter',
				fields: (entry: SavedFilterEntryJson, onError: (message: string | null) => void) =>
					editFields(entry, layoutNames, onError),
				save: (
					entry: SavedFilterEntryJson,
					name: string,
					payload: Omit<SavedFilterJson, 'name'>,
				): Promise<Result<unknown, Error>> =>
					update_saved_filter(entry, { name, ...payload }),
			}}
		/>
	)
}
