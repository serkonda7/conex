import { SegmentedControl, type SegmentedControlOption } from '@serkonda7/solid-components'
import { IconCircleCheck, IconCircleDashed } from '@tabler/icons-solidjs'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import type {
	IntegrationJson,
	IntegrationProvider,
	LinkBoardExternal,
	LinkBoardLocal,
} from '../../api/integrations'
import { Combobox } from '../../components/combobox'
import { Empty, Loading } from '../../components/feedback'
import { useSort } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { compareFieldLabel, providerLabel } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { can, canGlobal } from '../../lib/session'
import {
	type Column,
	columnOf,
	IGNORE,
	isTopLevel,
	type Kind,
	kindNoun,
	linkedName,
	linkOptions,
	linkValue,
	loadBoards,
	rowKey,
	stateOf,
	suggestionOf,
} from './boards'
import { setLinkValue, type Writer } from './link_writes'

type Filter = 'all' | 'open' | 'done'

/** Sort column: the conex object, or an integration by its linked object. */
type SortKey = 'name' | IntegrationProvider

/** One conex object with its row on every board. */
interface LinkRow {
	key: string
	object: LinkBoardLocal
}

const collator = new Intl.Collator(undefined, { numeric: true })

/**
 * Every conex object of one level (all tenants or sites, or the devices or
 * employees of one tenant) with its counterpart in each integration as plain
 * text. Clicking a cell opens its picker; a pick saves at once.
 */
export function AllLinks(props: {
	integrations: IntegrationJson[]
	kind: Kind
	tenant: number | null
	/** Lower-case search text. */
	search: string
	writer: Writer
	setError: (message: string | null) => void
}): JSX.Element {
	const [filter, setFilter] = createSignal<Filter>('all')
	/** Cell with the open picker (`provider:row`). */
	const [editing, setEditing] = createSignal('')

	const source = createMemo(() => {
		const { kind, tenant } = props
		const providers = props.integrations
			.filter((i) =>
				kind === 'employee'
					? i.capabilities.employees
					: kind === 'device' || i.capabilities.link_level === kind,
			)
			.map((i) => i.provider)
		if (providers.length === 0 || (!isTopLevel(kind) && tenant === null)) {
			return null
		}
		return { providers, kind, tenant: isTopLevel(kind) ? null : tenant }
	})
	const [boards] = createRecord(source, loadBoards, props.setError)
	const columns = createMemo(() => (boards() ?? []).map(columnOf))
	const editable = (): boolean =>
		isTopLevel(props.kind) ? canGlobal('integrations.write') : can('integrations.write')

	/** Union of the active conex objects of all boards. */
	const rows = createMemo((): LinkRow[] => {
		const byKey = new Map<string, LinkRow>()
		for (const column of columns()) {
			for (const local of column.board.local) {
				const key = rowKey(local.id, local.vm)
				if (local.active && !byKey.has(key)) {
					byKey.set(key, { key, object: local })
				}
			}
		}
		return [...byKey.values()]
	})

	const openCount = (row: LinkRow): number =>
		columns().filter((c) => {
			const local = c.usable ? c.local.get(row.key) : undefined
			return local !== undefined && linkValue(local) === ''
		}).length

	const searched = createMemo(() =>
		rows().filter((row) =>
			[
				row.object.name,
				row.object.detail,
				row.object.serial,
				...columns().map((c) => {
					const local = c.local.get(row.key)
					return local?.external_id ? linkedName(c, local) : null
				}),
			].some((v) => (v ?? '').toLowerCase().includes(props.search)),
		),
	)

	const { sort, order, handleSort } = useSort<SortKey>('matching', 'name')
	/** Remembered integration column that is gone falls back to the name. */
	const sortColumn = (): Column | undefined => columns().find((c) => c.provider === sort())
	/**
	 * Integration columns group the rows: linked, suggested, open, ignored, not
	 * on this board. The direction flips the names, not the groups.
	 */
	const visible = createMemo((): LinkRow[] => {
		const column = sortColumn()
		const dir = order() === 'asc' ? 1 : -1
		const key = (row: LinkRow): { rank: number; name: string } => {
			const local = column?.local.get(row.key)
			if (!column || !local) {
				return { rank: 4, name: '' }
			}
			const suggested = suggestionOf(column, local)
			if (suggested) {
				return { rank: 1, name: suggested.external.name }
			}
			const state = stateOf(linkValue(local))
			return state === 'linked'
				? { rank: 0, name: linkedName(column, local) }
				: { rank: state === 'open' ? 2 : 3, name: '' }
		}
		return searched()
			.filter((row) => filter() === 'all' || (filter() === 'done') === (openCount(row) === 0))
			.sort((a, b) => {
				const byName = collator.compare(a.object.name, b.object.name)
				if (!column) {
					return dir * byName
				}
				const ka = key(a)
				const kb = key(b)
				return ka.rank - kb.rank || dir * collator.compare(ka.name, kb.name) || byName
			})
	})

	const suggestions = createMemo(() =>
		columns().flatMap((column) =>
			column.usable
				? visible().flatMap((row) => {
						const local = column.local.get(row.key)
						const suggested = suggestionOf(column, local)
						return local && suggested
							? [{ column, local, external: suggested.external }]
							: []
					})
				: [],
		),
	)

	const write = (
		column: Column,
		local: LinkBoardLocal,
		to: string,
	): ReturnType<typeof setLinkValue> =>
		setLinkValue(
			{
				provider: column.provider,
				type: local.vm ? 'virtual_machine' : props.kind,
				id: local.id,
				from: linkValue(local),
				link_id: local.link_id,
			},
			to,
		)

	function pick(column: Column, local: LinkBoardLocal, to: string): void {
		setEditing('')
		if (to === linkValue(local)) {
			return
		}
		const params = { name: local.name, provider: providerLabel(column.provider) }
		const message =
			to === ''
				? t('integration.doneUnlinked', params)
				: to === IGNORE
					? t('integration.doneIgnored', params)
					: t('integration.doneLinked', params)
		void props.writer.run(message, () => write(column, local, to))
	}

	const filterOptions = createMemo((): SegmentedControlOption<Filter>[] => {
		const shown = searched()
		const done = shown.filter((row) => openCount(row) === 0).length
		return [
			{ value: 'all', label: t('matching.filterAll'), badge: shown.length },
			{ value: 'open', label: t('matching.filterOpen'), badge: shown.length - done },
			{ value: 'done', label: t('matching.filterDone'), badge: done },
		]
	})

	function head(key: SortKey, label: string, note?: JSX.Element): JSX.Element {
		const active = (): boolean => (key === 'name' ? sortColumn() === undefined : sort() === key)
		return (
			<th
				classList={{ 'matching-object': key === 'name' }}
				scope="col"
				aria-sort={active() ? (order() === 'asc' ? 'ascending' : 'descending') : 'none'}
			>
				<button type="button" class="data-table-sort" onClick={() => handleSort(key)}>
					{label}
					<span class="data-table-sort-indicator" aria-hidden="true">
						{active() ? (order() === 'asc' ? '▲' : '▼') : ''}
					</span>
				</button>
				{note}
			</th>
		)
	}

	function picker(column: Column, local: LinkBoardLocal): JSX.Element {
		return (
			<fieldset
				class="link-picker"
				onFocusOut={(e: FocusEvent & { currentTarget: HTMLFieldSetElement }) => {
					const next = e.relatedTarget
					if (next instanceof Node && !e.currentTarget.contains(next)) {
						setEditing('')
					}
				}}
				onKeyDown={(e: KeyboardEvent) => {
					if (e.key === 'Escape') {
						setEditing('')
					}
				}}
			>
				<Combobox
					autofocus
					value={linkValue(local)}
					onChange={(next: string) => pick(column, local, next)}
					options={linkOptions(column, local)}
					ariaLabel={t('matching.pickLabel', {
						name: local.name,
						provider: providerLabel(column.provider),
					})}
					placeholder={t('common.selectPlaceholder')}
				/>
				<Show when={local.link_id !== null}>
					<button type="button" class="btn-small" onClick={() => pick(column, local, '')}>
						{local.ignored ? t('integration.restore') : t('integration.unlink')}
					</button>
				</Show>
			</fieldset>
		)
	}

	function cell(column: Column, row: LinkRow): JSX.Element {
		const local = column.usable ? column.local.get(row.key) : undefined
		if (!local) {
			return (
				<td
					class="text-muted"
					title={column.usable ? t('matching.outOfScope') : t('matching.tenantNotLinked')}
				>
					—
				</td>
			)
		}
		const key = `${column.provider}:${row.key}`
		const state = stateOf(linkValue(local))
		const suggested = suggestionOf(column, local)
		const text =
			state === 'linked'
				? linkedName(column, local)
				: state === 'ignored'
					? t('matching.ignore')
					: suggested
						? suggested.external.name
						: t('matching.notLinked')
		return (
			<td>
				<Show
					when={editing() === key}
					fallback={
						<div class="link-cell">
							<button
								type="button"
								class="link-cell-value"
								classList={{
									'text-muted': state === 'ignored' || suggested !== null,
									'text-warning': state === 'open' && suggested === null,
								}}
								disabled={!editable() || props.writer.pending()}
								title={
									suggested
										? t('integration.matchVia', {
												field: compareFieldLabel(suggested.via),
											})
										: undefined
								}
								onClick={() => setEditing(key)}
							>
								{text}
								{suggested ? '?' : ''}
							</button>
							<Show when={suggested && editable()}>
								<button
									type="button"
									class="btn-small"
									disabled={props.writer.pending()}
									title={t('matching.acceptSuggestion')}
									onClick={() =>
										pick(
											column,
											local,
											(suggested as { external: LinkBoardExternal }).external
												.external_id,
										)
									}
								>
									{t('integration.confirmLink')}
								</button>
							</Show>
						</div>
					}
				>
					{picker(column, local)}
				</Show>
			</td>
		)
	}

	function object(row: LinkRow): JSX.Element {
		const { object: local } = row
		const open = openCount(row)
		const label = open === 0 ? t('matching.rowDone') : tp('matching.rowOpen', open)
		return (
			<th class="matching-object" scope="row">
				<div class="matching-object-line">
					<span
						class="matching-status"
						classList={{ done: open === 0, open: open > 0 }}
						title={label}
					>
						{open === 0 ? (
							<IconCircleCheck size={16} />
						) : (
							<IconCircleDashed size={16} />
						)}
						<span class="visually-hidden">{label}</span>
					</span>
					<a href={local.vm ? `/devices/vm/${local.id}` : `/${props.kind}s/${local.id}`}>
						{local.name}
					</a>
					<Show when={local.vm}>
						<span class="badge">{t('matching.vmBadge')}</span>
					</Show>
				</div>
				<Show when={local.detail || local.serial}>
					<small class="link-board-detail">
						{[local.detail, local.serial].filter(Boolean).join(' · ')}
					</small>
				</Show>
			</th>
		)
	}

	return (
		<Show
			when={source() !== null}
			fallback={
				<Empty
					message={
						!isTopLevel(props.kind) && props.tenant === null
							? t('matching.pickTenant')
							: t('integration.noRows')
					}
				/>
			}
		>
			<div class="toolbar-row">
				<SegmentedControl
					ariaLabel={t('integration.boardFilter')}
					options={filterOptions()}
					value={filter()}
					onChange={setFilter}
				/>
				<Show when={editable() && suggestions().length > 0}>
					<button
						type="button"
						class="btn-small"
						disabled={props.writer.pending()}
						onClick={() =>
							void props.writer.runAll(
								(count) => tp('integration.doneLinkedAll', count),
								suggestions().map(
									(s) => () => write(s.column, s.local, s.external.external_id),
								),
							)
						}
					>
						{tp('matching.acceptAll', suggestions().length)}
					</button>
				</Show>
			</div>
			<Show
				when={boards()}
				fallback={
					<Show when={boards.loading}>
						<Loading message={t('integration.loadingBoard')} />
					</Show>
				}
			>
				<div class="matching-scroll">
					<table class="matching-table link-table">
						<thead>
							<tr>
								{head('name', kindNoun(props.kind, 1))}
								<For each={columns()}>
									{(column: Column) =>
										head(
											column.provider,
											providerLabel(column.provider),
											column.usable ? undefined : (
												<span class="badge badge-warning">
													{t('matching.tenantNotLinked')}
												</span>
											),
										)
									}
								</For>
							</tr>
						</thead>
						<tbody>
							<For
								each={visible()}
								fallback={
									<tr>
										<td class="text-muted" colspan={columns().length + 1}>
											{t('integration.noRows')}
										</td>
									</tr>
								}
							>
								{(row: LinkRow) => (
									<tr>
										{object(row)}
										<For each={columns()}>
											{(column: Column) => cell(column, row)}
										</For>
									</tr>
								)}
							</For>
						</tbody>
					</table>
				</div>
			</Show>
		</Show>
	)
}
