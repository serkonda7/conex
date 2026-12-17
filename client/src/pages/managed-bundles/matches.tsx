import { IconCube, IconDevices, IconUser } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { BundleRules } from 'shared/src/schemas'
import type { Page } from 'shared/src/types'
import { type Accessor, createEffect, createSignal, type JSX, onCleanup, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { type BundleMatchJson, preview_managed_bundle_rules } from '../../api/service_catalog'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import { emptyListText, ListLoading } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { bundleRuleKindLabel } from '../../i18n/labels'
import { usePagedList } from '../../lib/paged_list'

/** Delay between the last rule or search change and the preview request. */
const DEBOUNCE_MS = 300

/** `source`, following its changes only after `ms` without another change. */
function createDebounced<T>(source: Accessor<T>, ms: number): Accessor<T> {
	const [value, setValue] = createSignal<T>(source())
	let timer: ReturnType<typeof setTimeout> | undefined
	createEffect(() => {
		const next = source()
		clearTimeout(timer)
		timer = setTimeout(() => setValue(() => next), ms)
	})
	onCleanup(() => clearTimeout(timer))
	return value
}

type Query = { device_rules: BundleRules; search: string }

/** Matching objects of the rules; no rules match nothing, so they ask no server. */
function fetchMatches(
	q: Query & { page: number; limit: number },
): Promise<Result<Page<BundleMatchJson>, Error>> {
	if (q.device_rules.length === 0) {
		return Promise.resolve(Result.ok({ items: [], total: 0, page: 1, limit: q.limit }))
	}
	return preview_managed_bundle_rules(q)
}

const MATCH_HREFS: Record<BundleMatchJson['kind'], string> = {
	device: '/devices',
	vm: '/devices/vm',
	employee: '/employees',
}

const MATCH_ICONS: Record<BundleMatchJson['kind'], typeof IconDevices> = {
	device: IconDevices,
	vm: IconCube,
	employee: IconUser,
}

function matchHref(m: BundleMatchJson): string {
	return `${MATCH_HREFS[m.kind]}/${m.id}`
}

/**
 * Billable (active) devices and VMs and active employees that `rules` match, as a
 * searchable table paged on the server: "N matching objects". The bundle
 * form passes its unsaved rules (complete conditions only) and debounces
 * them; `incomplete` notes that conditions were left out.
 */
export function BundleMatches(props: {
	id: string
	rules: Accessor<BundleRules>
	/** Debounce rule changes (form); the detail page shows stored rules at once. */
	live?: boolean
	incomplete?: boolean
	/** Localized role name by id (built-in roles), falling back to the row's name. */
	roleLabel?: (id: number) => string | undefined
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [search, setSearch] = createSignal('')
	const rules = props.live ? createDebounced(props.rules, DEBOUNCE_MS) : props.rules
	const searched = createDebounced(search, DEBOUNCE_MS)
	const matches = usePagedList({
		query: (): Query => ({ device_rules: rules(), search: searched().trim() }),
		fetch: fetchMatches,
		setError,
	})
	const total = (): number => matches.page()?.total ?? 0
	const nouns = (): string => tp('noun.object', 2)

	const columns: DataTableColumn<BundleMatchJson>[] = [
		{
			key: 'name',
			label: t('common.name'),
			getValue: (m: BundleMatchJson): JSX.Element => (
				<>
					<span
						class="app-nav-icon icon-label-icon"
						role="img"
						aria-label={bundleRuleKindLabel(m.kind)}
						title={bundleRuleKindLabel(m.kind)}
					>
						<Dynamic component={MATCH_ICONS[m.kind]} size={16} />
					</span>{' '}
					<a href={matchHref(m)}>{m.name}</a>
				</>
			),
		},
		{
			key: 'role',
			label: tp('entity.deviceRole', 1),
			getValue: (m: BundleMatchJson): JSX.Element => (
				<Show when={m.device_role_id} fallback="—">
					{(id: () => number) => (
						<a href={`/device-roles/${id()}`}>
							{props.roleLabel?.(id()) ?? m.device_role_name}
						</a>
					)}
				</Show>
			),
		},
		{
			key: 'device_type',
			label: tp('entity.deviceType', 1),
			getValue: (m: BundleMatchJson): string => m.device_type ?? '—',
		},
		{
			key: 'site',
			label: tp('entity.site', 1),
			getValue: (m: BundleMatchJson): string => m.site_name ?? '—',
		},
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			getValue: (m: BundleMatchJson): JSX.Element => (
				<Show when={m.tenant_id} fallback="—">
					{(id: () => number) => <a href={`/tenants/${id()}`}>{m.tenant_name}</a>}
				</Show>
			),
		},
	]

	return (
		<section class="bundle-matches" aria-labelledby={`${props.id}-title`}>
			<div class="card-header">
				<h3 id={`${props.id}-title`}>{tp('managedBundle.matchCount', total())}</h3>
				<input
					type="search"
					class="bundle-matches-search"
					placeholder={t('common.search')}
					aria-label={t('list.searchLabel', { noun: nouns() })}
					value={search()}
					onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
						setSearch(e.currentTarget.value)
					}
				/>
			</div>
			<p class="field-hint">{t('managedBundle.matchesHint')}</p>
			<Show when={props.incomplete}>
				<p class="field-hint">{t('managedBundle.previewIncomplete')}</p>
			</Show>
			<DataTable
				rows={matches.rows}
				getRowId={(m: BundleMatchJson): string => `${m.kind}:${m.id}`}
				columns={columns}
				pagination={matches.pagination}
				onPaginationChange={matches.onPaginationChange}
				loading={() => matches.page.loading}
				loadingContent={<ListLoading rows={matches.rows()} noun={nouns()} />}
				emptyContent={
					<Empty
						message={emptyListText({
							noun: nouns(),
							search: searched().trim(),
							filtered: false,
							empty: t('managedBundle.matchesEmpty'),
						})}
					/>
				}
			/>
			<InlineError message={error()} />
		</section>
	)
}
