import {
	Combobox,
	type ComboboxOption,
	SegmentedControl,
	type SegmentedControlOption,
} from '@serkonda7/solid-components'
import {
	IconAlertCircle,
	IconBan,
	IconCircleCheck,
	IconCircleDashed,
	IconDeviceFloppy,
	IconDownload,
	IconInfoCircle,
	IconSparkles,
	IconX,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { Accessor, JSX } from 'solid-js'
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import {
	fetch_integrations,
	fetch_link_board,
	type IntegrationProvider,
	ignore_external,
	ignore_local,
	import_external_employees,
	type LinkBoard,
	type LinkBoardExternal,
	type LinkBoardLocal,
	link_external,
	start_sync,
	unlink_external,
} from '../../api/integrations'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { useSort } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { compareFieldLabel, providerLabel } from '../../i18n/labels'
import { createRecord, createRows, useAction } from '../../lib/resource'
import { replaceAnchor, routeAnchor, usePageMeta } from '../../lib/router'
import { can, canGlobal, isScoped } from '../../lib/session'
import { contextTenantRows, newObjectTenantId } from '../../lib/tenant_context'
import { ImportDeviceDialog } from './import_device_dialog'
import { DataAsOf } from './integration_card'

type Kind = LinkBoard['entity_type']

/** Tenants and sites: linked to external tenants, listed in full for global users. */
function isTopLevel(kind: Kind): boolean {
	return kind === 'tenant' || kind === 'site'
}

/** Status filter of the rows. */
type Filter = 'all' | 'open' | 'done'

/** Combobox value of "missing in the external system" (devices, employees). */
const IGNORE = '__ignore'

/** One integration's board, with lookups the cells need. */
interface Column {
	provider: IntegrationProvider
	board: LinkBoard
	/** False while the tenant of a device/employee board is not linked there. */
	usable: boolean
	/** Device board limited to the integration's device roles (Settings). */
	scoped: boolean
	local: Map<string, LinkBoardLocal>
	external: Map<string, LinkBoardExternal>
	options: ComboboxOption[]
}

/** One conex object with its row on every board. */
interface MatchRow {
	key: string
	vm: boolean
	id: number
	name: string
	detail: string | null
	serial: string | null
}

interface Change {
	column: Column
	local: LinkBoardLocal
	from: string
	to: string
}

type CellState = 'linked' | 'ignored' | 'open'

/** External device of one column, being imported into conex. */
interface ImportTarget {
	column: Column
	row: LinkBoardExternal
}

/** URL anchor of a level's tab (`#devices`). */
function kindAnchor(kind: Kind): string {
	return `${kind}s`
}

/** Anchor suffix that scrolls to the external objects section (`#devices/external`). */
const EXTERNAL_ANCHOR = 'external'

function parseKind(anchor: string): Kind {
	const raw = anchor.split('/')[0]
	return raw === 'devices'
		? 'device'
		: raw === 'employees'
			? 'employee'
			: raw === 'sites'
				? 'site'
				: 'tenant'
}

function kindNoun(kind: Kind, count: number): string {
	switch (kind) {
		case 'tenant':
			return tp('entity.tenant', count)
		case 'site':
			return tp('entity.site', count)
		case 'device':
			return tp('entity.device', count)
		case 'employee':
			return tp('entity.employee', count)
	}
}

function rowKey(id: number, vm?: boolean): string {
	return vm ? `vm-${id}` : String(id)
}

function cellKey(provider: IntegrationProvider, id: string): string {
	return `${provider}:${id}`
}

/** Value of a cell as stored on the server. */
function serverValue(local: LinkBoardLocal | undefined): string {
	if (local === undefined) {
		return ''
	}
	return local.ignored ? IGNORE : (local.external_id ?? '')
}

function stateOf(value: string): CellState {
	return value === IGNORE ? 'ignored' : value === '' ? 'open' : 'linked'
}

const collator = new Intl.Collator(undefined, { numeric: true })

/** Sort column: the conex object, or an integration by its linked object. */
type SortKey = 'name' | IntegrationProvider

function matchesSearch(needle: string, ...values: (string | null | undefined)[]): boolean {
	return needle === '' || values.some((v) => (v ?? '').toLowerCase().includes(needle))
}

function detailText(...values: (string | null)[]): string {
	return values.filter((v) => v !== null && v !== '').join(' · ')
}

/** Boards of one level from every given integration, in the given order. */
async function fetchBoards(source: {
	providers: IntegrationProvider[]
	kind: Kind
	tenant: number | null
}): Promise<Result<LinkBoard[], Error>> {
	const results = await Promise.all(
		source.providers.map((p) => fetch_link_board(p, source.kind, source.tenant ?? undefined)),
	)
	const boards: LinkBoard[] = []
	for (const res of results) {
		if (Result.isError(res)) {
			return Result.err(res.error)
		}
		boards.push(res.value)
	}
	return Result.ok(boards)
}

function externalOptions(board: LinkBoard): ComboboxOption[] {
	// Built-in first entry: the object does not exist in this system.
	const options: ComboboxOption[] = [
		{ value: IGNORE, label: t('matching.ignore'), icon: IconBan },
	]
	for (const row of board.external) {
		if (row.state === 'ignored') {
			continue
		}
		const detail = [row.detail, row.serial, row.active ? null : t('integration.inactive')]
			.filter((part) => part !== null && part !== '')
			.join(' · ')
		options.push({
			value: row.external_id,
			label: row.name,
			detail: detail === '' ? undefined : detail,
		})
	}
	// Links to objects gone from the external system stay readable.
	const known = new Set(board.external.map((r) => r.external_id))
	for (const local of board.local) {
		if (local.external_id !== null && !local.ignored && !known.has(local.external_id)) {
			options.push({
				value: local.external_id,
				label:
					local.external_name ??
					t('integration.staleExternal', { id: local.external_id }),
			})
		}
	}
	return options
}

/** Viewport gap kept below or above a dropdown, in pixels. */
const LIST_MARGIN = 8
/** Tallest dropdown list (16rem), in pixels. */
const LIST_MAX = 256

/**
 * Pins the open dropdown of `box` to the viewport (see `.matching-scroll
 * .combobox-list`), so it overflows the scrolling table instead of being
 * clipped: below the field, or above it when there is more room there.
 */
function placeList(box: HTMLElement): void {
	const r = box.getBoundingClientRect()
	const below = window.innerHeight - r.bottom - LIST_MARGIN
	const above = r.top - LIST_MARGIN
	const up = below < LIST_MAX && above > below
	box.style.setProperty('--list-left', `${r.left}px`)
	box.style.setProperty('--list-width', `${r.width}px`)
	box.style.setProperty('--list-top', up ? 'auto' : `${r.bottom + 3}px`)
	box.style.setProperty('--list-bottom', up ? `${window.innerHeight - r.top + 3}px` : 'auto')
	box.style.setProperty('--list-max', `${Math.min(LIST_MAX, up ? above : below)}px`)
}

/** Repositions the dropdown of the focused combobox, if any. */
function placeFocusedList(): void {
	const box = document.activeElement?.closest<HTMLElement>('.matching-scroll .combobox')
	if (box) {
		placeList(box)
	}
}

/**
 * /integrations/matching#<level>[/external] — every conex object of one level (tenants, sites
 * for integrations that link sites (UniFi), or the devices or employees of
 * one tenant) as a row, with one column per enabled integration. Each cell picks the object's counterpart in that system
 * (searchable; picking one linked to another row moves it there), shows an
 * unambiguous suggestion to accept with one click, or marks the object as
 * missing there (the built-in "ignore" entry atop every dropdown).
 *
 * Edits are drafts until "Save matches"; the sticky footer counts the fully
 * matched rows and the unsaved changes. External objects without a conex
 * counterpart stay visible below the table, where they can be ignored,
 * restored or imported into conex (employees all at once, devices one by
 * one: each needs a device type and role); `/external` scrolls there.
 */
export function MatchingPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const initialAnchor = routeAnchor()
	const initialKind = parseKind(initialAnchor)
	const [kind, setKind] = createSignal<Kind>(
		isScoped() && isTopLevel(initialKind) ? 'device' : initialKind,
	)
	// Devices and employees are matched for the tenant of the global selection.
	const tenant = newObjectTenantId
	const tenantName = (): string | undefined =>
		contextTenantRows().find((row) => row.id === tenant())?.name
	const [filter, setFilter] = createSignal<Filter>('all')
	const [search, setSearch] = createSignal('')
	const [drafts, setDrafts] = createSignal(new Map<string, string>())
	// Suggestions rejected as "not a match" in this visit (cell keys).
	const [dismissed, setDismissed] = createSignal(new Set<string>())
	const [saving, setSaving] = createSignal(false)
	// Drafts written by "Save" whose boards have not reloaded yet (key → value).
	const [saved, setSaved] = createSignal(new Map<string, string>())
	// External-only objects have no cell to draft: their actions write at once.
	const write = useAction(setError)
	// External device whose import dialog is open.
	const [importing, setImporting] = createSignal<ImportTarget | null>(null)

	usePageMeta(() => ({ name: t('matching.title') }))

	const [integrations] = createRows(fetch_integrations, setError)

	const enabled = createMemo(() =>
		(integrations() ?? []).filter(
			(i) =>
				i.enabled &&
				(kind() === 'employee'
					? i.capabilities.employees
					: kind() === 'device' || i.capabilities.link_level === kind()),
		),
	)
	// Sites are a level of their own only while an integration links them.
	const hasSiteLevel = createMemo(() =>
		(integrations() ?? []).some((i) => i.enabled && i.capabilities.link_level === 'site'),
	)

	const source = createMemo(() => {
		const providers = enabled().map((i) => i.provider)
		if (providers.length === 0 || (!isTopLevel(kind()) && tenant() === null)) {
			return null
		}
		return { providers, kind: kind(), tenant: isTopLevel(kind()) ? null : tenant() }
	})
	const [boards] = createRecord(source, fetchBoards, setError)
	/** Oldest sync among the shown boards: the data is only as fresh as that. */
	const syncedAt = (): number | null | undefined => {
		const loaded = boards()
		if (loaded == null) {
			return undefined
		}
		const times = loaded.flatMap((b) => (b.synced_at === null ? [] : [b.synced_at]))
		return times.length > 0 ? Math.min(...times) : null
	}

	const editable = (): boolean =>
		isTopLevel(kind()) ? canGlobal('integrations.write') : can('integrations.write')

	const columns = createMemo((): Column[] => {
		const loaded = boards() ?? []
		return loaded.flatMap((board) => {
			const integration = enabled().find((i) => i.provider === board.provider)
			if (!integration) {
				return []
			}
			return [
				{
					provider: board.provider,
					board,
					usable: isTopLevel(board.entity_type) || board.external_tenants.length > 0,
					scoped: board.entity_type === 'device',
					local: new Map(board.local.map((r) => [rowKey(r.id, r.vm), r])),
					external: new Map(board.external.map((r) => [r.external_id, r])),
					options: externalOptions(board),
				},
			]
		})
	})
	const usableColumns = createMemo(() => columns().filter((c) => c.usable))

	// Fresh boards: drop drafts (and saved marks) the server now agrees with.
	createEffect(
		on(
			boards,
			() => {
				const byProvider = new Map(columns().map((c) => [c.provider, c]))
				const prune = (prev: Map<string, string>): Map<string, string> => {
					const out = new Map<string, string>()
					for (const [key, v] of prev) {
						const [provider, id] = key.split(':')
						const column = byProvider.get(provider as IntegrationProvider)
						const local = id ? column?.local.get(id) : undefined
						if (local && serverValue(local) !== v) {
							out.set(key, v)
						}
					}
					return out
				}
				setDrafts(prune)
				setSaved(prune)
			},
			{ defer: true },
		),
	)

	/** Union of the active conex rows of all boards, by name. */
	const rows = createMemo((): MatchRow[] => {
		const byId = new Map<string, MatchRow>()
		for (const column of columns()) {
			for (const local of column.board.local) {
				const key = rowKey(local.id, local.vm)
				if (local.active && !byId.has(key)) {
					byId.set(key, {
						key,
						vm: local.vm === true,
						id: local.id,
						name: local.name,
						detail: local.detail,
						serial: local.serial,
					})
				}
			}
		}
		return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
	})

	function value(column: Column, rowId: string): string {
		return drafts().get(cellKey(column.provider, rowId)) ?? serverValue(column.local.get(rowId))
	}

	/** External ids taken per provider, drafts applied. */
	const taken = createMemo(() => {
		const out = new Map<IntegrationProvider, Map<string, string>>()
		for (const column of usableColumns()) {
			const used = new Map<string, string>()
			for (const row of rows()) {
				const v = value(column, row.key)
				if (v !== '' && v !== IGNORE) {
					used.set(v, row.key)
				}
			}
			out.set(column.provider, used)
		}
		return out
	})

	/** Unambiguous suggestion of an open cell whose partner is still free. */
	function suggestion(
		column: Column,
		rowId: string,
	): { external: LinkBoardExternal; via: string } | null {
		const local = column.local.get(rowId)
		const s = local?.suggestion
		if (
			!s ||
			value(column, rowId) !== '' ||
			dismissed().has(cellKey(column.provider, rowId)) ||
			taken().get(column.provider)?.has(s.external_id) === true
		) {
			return null
		}
		const external = column.external.get(s.external_id)
		return external ? { external, via: s.via } : null
	}

	/** A cell offers its own value and the external objects no other row has taken. */
	function cellOptions(column: Column, rowId: string): ComboboxOption[] {
		const current = value(column, rowId)
		const used = taken().get(column.provider)
		return column.options.filter((o) => {
			const id = String(o.value)
			if (id === IGNORE || id === current) {
				return true
			}
			if (used?.has(id) === true) {
				return false
			}
			// Linked to a conex object outside this board (another tenant).
			const e = column.external.get(id)
			return !(
				e?.state === 'linked' &&
				e.entity_id !== null &&
				!column.local.has(rowKey(e.entity_id, e.vm))
			)
		})
	}

	function setCell(column: Column, rowId: string, next: string): void {
		setDrafts((prev) => {
			const out = new Map(prev)
			const put = (id: string, v: string): void => {
				const key = cellKey(column.provider, id)
				if (v === serverValue(column.local.get(id))) {
					out.delete(key)
				} else {
					out.set(key, v)
				}
			}
			// One-to-one per integration: taking an object frees its previous row.
			if (next !== '' && next !== IGNORE) {
				const holder = taken().get(column.provider)?.get(next)
				if (holder !== undefined && holder !== rowId) {
					put(holder, '')
				}
			}
			put(rowId, next)
			return out
		})
	}

	function acceptSuggestions(targets: Column[]): void {
		for (const column of targets) {
			for (const row of visibleRows()) {
				const s = suggestion(column, row.key)
				if (s) {
					setCell(column, row.key, s.external.external_id)
				}
			}
		}
	}

	function rowStates(rowId: string): CellState[] {
		return usableColumns()
			.filter((c) => c.local.has(rowId))
			.map((c) => stateOf(value(c, rowId)))
	}
	function rowDone(rowId: string): boolean {
		return rowStates(rowId).every((s) => s !== 'open')
	}

	const needle = (): string => search().trim().toLowerCase()
	const searchedRows = createMemo(() =>
		rows().filter((row) =>
			matchesSearch(
				needle(),
				row.name,
				row.detail,
				row.serial,
				...usableColumns().map((c) => c.external.get(value(c, row.key))?.name),
			),
		),
	)
	const visibleRows = createMemo(() =>
		searchedRows().filter((row) =>
			filter() === 'all' ? true : (filter() === 'done') === rowDone(row.key),
		),
	)
	const { sort, order, handleSort } = useSort<SortKey>('matching', 'name')
	/** Remembered integration column that is gone falls back to the name. */
	const sortColumn = (): Column | undefined => columns().find((c) => c.provider === sort())
	/**
	 * Rows in the chosen order. Integration columns group the rows: linked
	 * (by external name), suggested (by suggested name), then unmatched,
	 * ignored and not on this board (by object name); the direction flips the
	 * names, not the groups.
	 * Saved state decides, not drafts, so a row does not jump away while it is
	 * being edited.
	 */
	const sortedRows = createMemo((): MatchRow[] => {
		const column = sortColumn()
		const dir = order() === 'asc' ? 1 : -1
		const byName = (a: MatchRow, b: MatchRow): number => collator.compare(a.name, b.name)
		if (!column) {
			return [...visibleRows()].sort((a, b) => dir * byName(a, b))
		}
		const key = (row: MatchRow): { rank: number; name: string } => {
			const local = column.local.get(row.key)
			if (!local) {
				return { rank: 4, name: '' }
			}
			const v = serverValue(local)
			const state = stateOf(v)
			if (state === 'linked') {
				return { rank: 0, name: column.external.get(v)?.name ?? v }
			}
			const suggested = local?.suggestion && column.external.get(local.suggestion.external_id)
			if (state === 'open' && suggested) {
				return { rank: 1, name: suggested.name }
			}
			return { rank: state === 'open' ? 2 : 3, name: '' }
		}
		return [...visibleRows()].sort((a, b) => {
			const ka = key(a)
			const kb = key(b)
			return ka.rank - kb.rank || dir * collator.compare(ka.name, kb.name) || byName(a, b)
		})
	})
	function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
		const active = key === 'name' ? sortColumn() === undefined : sort() === key
		return active ? (order() === 'asc' ? 'ascending' : 'descending') : 'none'
	}
	function sortButton(key: SortKey, label: JSX.Element): JSX.Element {
		return (
			<button type="button" class="data-table-sort" onClick={(): void => handleSort(key)}>
				{label}
				<span class="data-table-sort-indicator" aria-hidden="true">
					{ariaSort(key) === 'none' ? '' : order() === 'asc' ? '▲' : '▼'}
				</span>
			</button>
		)
	}
	const doneCount = createMemo(() => rows().filter((row) => rowDone(row.key)).length)
	// Freshly loaded boards open on "Incomplete" while any row is, until the
	// user picks a filter themselves.
	const [filterChosen, setFilterChosen] = createSignal(false)
	createEffect(
		on(boards, (loaded) => {
			if (loaded && !filterChosen()) {
				setFilter(doneCount() < rows().length ? 'open' : 'all')
			}
		}),
	)

	// Declared after `visibleRows`: memos evaluate at once, and with cached
	// boards (a revisit) the columns are already there.
	function suggestionCount(column: Column): number {
		return visibleRows().filter((row) => suggestion(column, row.key) !== null).length
	}
	const totalSuggestions = createMemo(() =>
		usableColumns().reduce((sum, c) => sum + suggestionCount(c), 0),
	)

	function columnProgress(column: Column): { done: number; total: number } {
		const ids = rows().filter((row) => column.local.has(row.key))
		return {
			done: ids.filter((row) => stateOf(value(column, row.key)) !== 'open').length,
			total: ids.length,
		}
	}

	/** Active external objects no row has taken (drafts applied). */
	function leftoverRows(column: Column): LinkBoardExternal[] {
		const used = taken().get(column.provider)
		return column.board.external.filter(
			(e) =>
				e.active &&
				e.state !== 'ignored' &&
				used?.has(e.external_id) !== true &&
				// Linked to a conex object outside this board (another tenant).
				!(
					e.state === 'linked' &&
					e.entity_id !== null &&
					!column.local.has(rowKey(e.entity_id, e.vm))
				),
		)
	}
	function leftover(column: Column): number {
		return leftoverRows(column).length
	}
	/**
	 * Ignored external objects are hidden in the cells but can be restored here.
	 * Inactive ones are left out: they are ignored by default and stay so.
	 */
	function ignoredExternal(column: Column): LinkBoardExternal[] {
		return column.board.external.filter((e) => e.state === 'ignored' && e.active)
	}
	/** External devices and employees with a suggested counterpart are linked, not imported. */
	function importable(column: Column): LinkBoardExternal[] {
		if (kind() !== 'employee' && kind() !== 'device') {
			return []
		}
		const suggested = new Set(
			column.board.local
				.map((l) => l.suggestion?.external_id)
				.filter((id): id is string => id !== undefined && id !== ''),
		)
		return leftoverRows(column).filter((e) => !suggested.has(e.external_id))
	}
	const canImport = (): boolean => can('edit') && tenant() !== null
	function canImportRow(column: Column, row: LinkBoardExternal): boolean {
		return canImport() && importable(column).some((e) => e.external_id === row.external_id)
	}
	const columnsWithExternal = createMemo(() =>
		usableColumns().filter((c) => leftoverRows(c).length > 0 || ignoredExternal(c).length > 0),
	)
	// `#<level>/external`: scroll to the external objects once they are shown.
	let scrollToExternal = initialAnchor.split('/')[1] === EXTERNAL_ANCHOR
	createEffect(() => {
		if (scrollToExternal && columnsWithExternal().length > 0) {
			scrollToExternal = false
			queueMicrotask(() =>
				document.querySelector('#matching-external')?.scrollIntoView({ block: 'start' }),
			)
		}
	})

	// External-only objects have no cell to draft: these actions write at once.
	async function ignoreExternal(column: Column, externalId: string): Promise<void> {
		await write.run(() => ignore_external(column.provider, kind(), externalId))
	}
	async function restoreExternal(column: Column, row: LinkBoardExternal): Promise<void> {
		const linkId = row.link_id
		if (linkId === null) {
			return
		}
		await write.run(() => unlink_external(column.provider, linkId))
	}
	/** Devices open the import dialog; employees have nothing to choose and import at once. */
	async function importExternal(column: Column, row: LinkBoardExternal): Promise<void> {
		const tenantId = tenant()
		if (tenantId === null) {
			return
		}
		if (kind() === 'device') {
			setImporting({ column, row })
			return
		}
		await write.run(() =>
			import_external_employees(column.provider, tenantId, [row.external_id]),
		)
	}

	const changes = createMemo((): Change[] => {
		const out: Change[] = []
		for (const column of usableColumns()) {
			for (const row of rows()) {
				const local = column.local.get(row.key)
				const key = cellKey(column.provider, row.key)
				const to = drafts().get(key)
				if (local && to !== undefined && saved().get(key) !== to) {
					out.push({ column, local, from: serverValue(local), to })
				}
			}
		}
		return out
	})

	function confirmDiscard(): boolean {
		const count = changes().length
		return count === 0 || window.confirm(tp('matching.confirmDiscard', count))
	}

	function discard(): void {
		setDrafts((prev) => new Map([...prev].filter(([key, v]) => saved().get(key) === v)))
		setDismissed(new Set<string>())
	}

	function switchKind(next: Kind): void {
		if (next === kind() || !confirmDiscard()) {
			return
		}
		discard()
		setKind(next)
		replaceAnchor(kindAnchor(next))
	}

	// The global tenant selection changes outside this page: drop its drafts.
	createEffect(on(tenant, discard, { defer: true }))

	/**
	 * Removals first, so an object moved between rows is free before it is
	 * linked again; stops at the first failure and keeps the rest as drafts.
	 * Newly linked tenants and sites get their devices fetched right away.
	 */
	async function save(): Promise<void> {
		const pending = changes()
		if (pending.length === 0 || saving()) {
			return
		}
		setError(null)
		setSaving(true)
		const ordered = [
			...pending.filter((c) => c.to === ''),
			...pending.filter((c) => c.to !== ''),
		]
		const done: Change[] = []
		for (const change of ordered) {
			const { provider } = change.column
			const linkId = change.local.link_id
			let res: Result<unknown, Error>
			if (change.to === '') {
				if (linkId === null) {
					done.push(change)
					continue
				}
				res = await unlink_external(provider, linkId)
			} else if (change.to === IGNORE) {
				res = await ignore_local(
					provider,
					change.local.vm ? 'virtual_machine' : kind(),
					change.local.id,
				)
			} else {
				res = await link_external(
					provider,
					change.local.vm ? 'virtual_machine' : kind(),
					change.local.id,
					change.to,
				)
			}
			if (Result.isError(res)) {
				setError(res.error.message)
				break
			}
			done.push(change)
		}
		// Drafts stay until the boards reload (the writes refetch them), so
		// cells do not flash back to their old values meanwhile.
		setSaved((prev) => {
			const out = new Map(prev)
			for (const change of done) {
				out.set(
					cellKey(change.column.provider, rowKey(change.local.id, change.local.vm)),
					change.to,
				)
			}
			return out
		})
		if (isTopLevel(kind())) {
			const linkedBy = new Map<IntegrationProvider, number[]>()
			for (const change of done) {
				if (change.to !== '' && change.to !== IGNORE) {
					const ids = linkedBy.get(change.column.provider) ?? []
					ids.push(change.local.id)
					linkedBy.set(change.column.provider, ids)
				}
			}
			// A run already in progress answers 409; the next sync covers them.
			// Site ids are no tenant filter: those sync everything.
			for (const [provider, ids] of linkedBy) {
				void start_sync(
					provider,
					kind() === 'tenant' && ids.length === 1 ? ids[0] : undefined,
				)
			}
		}
		setSaving(false)
	}

	// Rendering -------------------------------------------------------------------

	const kindOptions = createMemo((): SegmentedControlOption<Kind>[] =>
		[
			...(isScoped() ? [] : (['tenant'] as const)),
			...(!isScoped() && hasSiteLevel() ? (['site'] as const) : []),
			'device' as const,
			'employee' as const,
		].map((k: Kind) => ({ value: k, label: kindNoun(k, 2) })),
	)

	const filterOptions = createMemo((): SegmentedControlOption<Filter>[] => {
		const shown = searchedRows()
		const done = shown.filter((r) => rowDone(r.key)).length
		return [
			{ value: 'all', label: t('matching.filterAll'), badge: shown.length },
			{ value: 'open', label: t('matching.filterOpen'), badge: shown.length - done },
			{ value: 'done', label: t('matching.filterDone'), badge: done },
		]
	})

	function columnHead(column: Column): JSX.Element {
		const progress = (): { done: number; total: number } => columnProgress(column)
		const label = providerLabel(column.provider)
		return (
			<th class="matching-col" scope="col" aria-sort={ariaSort(column.provider)}>
				<div class="matching-col-head">
					<span
						class="matching-col-title"
						title={column.scoped ? t('matching.scopedColumn') : undefined}
					>
						{sortButton(column.provider, label)}
					</span>
					<Show
						when={column.usable}
						fallback={
							<span class="badge badge-warning">{t('matching.tenantNotLinked')}</span>
						}
					>
						<span class="matching-col-count">
							{t('matching.columnProgress', {
								done: progress().done,
								total: progress().total,
							})}
						</span>
						<Show when={editable() && suggestionCount(column) > 0}>
							<button
								type="button"
								class="matching-suggest-all"
								title={t('matching.acceptColumn', { provider: label })}
								onClick={(): void => acceptSuggestions([column])}
							>
								<IconSparkles size={14} />
								{tp('matching.suggestedCount', suggestionCount(column))}
							</button>
						</Show>
					</Show>
				</div>
				<Show when={column.usable}>
					<div class="matching-col-bar" aria-hidden="true">
						<div
							style={{
								width: `${progress().total === 0 ? 0 : (100 * progress().done) / progress().total}%`,
							}}
						/>
					</div>
				</Show>
			</th>
		)
	}

	function cell(column: Column, row: MatchRow): JSX.Element {
		const local = (): LinkBoardLocal | undefined => column.local.get(row.key)
		const current = (): string => value(column, row.key)
		const changed = (): boolean => {
			const key = cellKey(column.provider, row.key)
			return drafts().has(key) && saved().get(key) !== drafts().get(key)
		}
		const label = providerLabel(column.provider)
		return (
			<td class="matching-cell" classList={{ changed: changed() }}>
				<Show
					when={column.usable && local()}
					fallback={
						<span
							class="text-muted"
							title={
								column.usable
									? t('matching.outOfScope')
									: t('matching.tenantNotLinked')
							}
						>
							—
						</span>
					}
				>
					<div class="matching-pick" classList={{ ignored: current() === IGNORE }}>
						<Combobox
							class="combobox-fit"
							value={current()}
							onChange={
								editable()
									? (next: string): void => setCell(column, row.key, next)
									: undefined
							}
							options={cellOptions(column, row.key)}
							ariaLabel={t('matching.pickLabel', { name: row.name, provider: label })}
							placeholder={t('matching.select')}
							searchLabel={t('common.search')}
							noMatchesLabel={t('common.noMatchingObjects')}
						/>
					</div>
					<Show when={suggestion(column, row.key)}>
						{(s: () => { external: LinkBoardExternal; via: string }): JSX.Element => (
							<div class="matching-suggestion">
								<button
									type="button"
									class="matching-suggestion-accept"
									disabled={!editable()}
									title={t('matching.acceptSuggestion')}
									onClick={(): void =>
										setCell(column, row.key, s().external.external_id)
									}
								>
									<IconSparkles size={14} />
									<span class="matching-suggestion-name">
										{s().external.name}
									</span>
									<span class="matching-suggestion-via">
										{t('integration.matchVia', {
											field: compareFieldLabel(s().via),
										})}
									</span>
								</button>
								<Show when={editable()}>
									<button
										type="button"
										class="icon-btn"
										title={t('integration.dismissSuggestion')}
										aria-label={t('integration.dismissSuggestion')}
										onClick={(): void => {
											setDismissed((prev) =>
												new Set(prev).add(
													cellKey(column.provider, row.key),
												),
											)
										}}
									>
										<IconX size={14} />
									</button>
								</Show>
							</div>
						)}
					</Show>
				</Show>
			</td>
		)
	}

	function rowStatus(row: MatchRow): JSX.Element {
		const open = (): number => rowStates(row.key).filter((s) => s === 'open').length
		return (
			<Show
				when={open() === 0}
				fallback={
					<span class="matching-status open" title={tp('matching.rowOpen', open())}>
						<IconCircleDashed size={16} />
						<span class="visually-hidden">{tp('matching.rowOpen', open())}</span>
					</span>
				}
			>
				<span class="matching-status done" title={t('matching.rowDone')}>
					<IconCircleCheck size={16} />
					<span class="visually-hidden">{t('matching.rowDone')}</span>
				</span>
			</Show>
		)
	}

	const objectPath = (id: number): string => `/${kind()}s/${id}`

	// Fixed dropdowns follow their field while anything scrolls or resizes.
	document.addEventListener('scroll', placeFocusedList, true)
	window.addEventListener('resize', placeFocusedList)
	onCleanup(() => {
		document.removeEventListener('scroll', placeFocusedList, true)
		window.removeEventListener('resize', placeFocusedList)
	})

	const table = (): JSX.Element => (
		<div
			class="matching-scroll"
			onFocusIn={(e: FocusEvent): void => {
				const box = (e.target as Element).closest<HTMLElement>('.combobox')
				if (box) {
					placeList(box)
				}
			}}
		>
			<table class="matching-table">
				<thead>
					<tr>
						<th class="matching-object" scope="col" aria-sort={ariaSort('name')}>
							{sortButton('name', kindNoun(kind(), 1))}
						</th>
						<For each={columns()}>
							{(column: Column): JSX.Element => columnHead(column)}
						</For>
					</tr>
				</thead>
				<tbody>
					<For
						each={sortedRows()}
						fallback={
							<tr>
								<td class="text-muted" colspan={columns().length + 1}>
									{t('integration.noRows')}
								</td>
							</tr>
						}
					>
						{(row: MatchRow): JSX.Element => (
							<tr>
								<th class="matching-object" scope="row">
									<div class="matching-object-line">
										{rowStatus(row)}
										<a
											href={
												row.vm
													? `/devices/vm/${row.id}`
													: objectPath(row.id)
											}
										>
											{row.name}
										</a>
										<Show when={row.vm}>
											<span class="badge">{t('matching.vmBadge')}</span>
										</Show>
									</div>
									<Show when={row.detail || row.serial}>
										<small class="link-board-detail">
											{[row.detail, row.serial].filter(Boolean).join(' · ')}
										</small>
									</Show>
								</th>
								<For each={columns()}>
									{(column: Column): JSX.Element => cell(column, row)}
								</For>
							</tr>
						)}
					</For>
				</tbody>
				<Show when={usableColumns().some((c) => leftover(c) > 0)}>
					<tfoot>
						<tr>
							<td class="text-muted">{t('matching.leftoverLabel')}</td>
							<For each={columns()}>
								{(column: Column): JSX.Element => (
									<td>
										<Show when={column.usable && leftover(column) > 0}>
											<span>{tp('matching.leftover', leftover(column))}</span>
										</Show>
									</td>
								)}
							</For>
						</tr>
					</tfoot>
				</Show>
			</table>
		</div>
	)

	/** External-only objects of each integration: ignore, restore or import. */
	function externalSection(): JSX.Element {
		return (
			<Show when={columnsWithExternal().length > 0}>
				<section
					id="matching-external"
					class="matching-external"
					aria-labelledby="matching-external-title"
				>
					<h3 id="matching-external-title">{t('matching.externalSection')}</h3>
					<p class="link-board-hint">{t('matching.externalHint')}</p>
					<div class="matching-external-grid">
						<For each={columnsWithExternal()}>
							{(column: Column): JSX.Element => (
								<div class="matching-external-col">
									<h4>
										{providerLabel(column.provider)}{' '}
										<span class="badge">
											{leftoverRows(column).length +
												ignoredExternal(column).length}
										</span>
									</h4>
									<For each={leftoverRows(column)}>
										{(row: LinkBoardExternal): JSX.Element => (
											<div
												class="matching-external-item"
												classList={{ inactive: !row.active }}
											>
												<span class="matching-external-name">
													{row.name}
													<small class="link-board-detail">
														{detailText(row.detail, row.serial)}
													</small>
												</span>
												<Show when={!row.active}>
													<span class="badge">
														{t('integration.inactive')}
													</span>
												</Show>
												<Show
													when={editable() && canImportRow(column, row)}
												>
													<button
														type="button"
														class="icon-btn"
														title={t('integration.importToConex')}
														aria-label={t('integration.importToConex')}
														disabled={write.pending()}
														onClick={(): void =>
															void importExternal(column, row)
														}
													>
														<IconDownload size={18} />
													</button>
												</Show>
												<Show when={editable()}>
													<button
														type="button"
														class="icon-btn"
														title={t('integration.ignore')}
														aria-label={t('integration.ignore')}
														disabled={write.pending()}
														onClick={(): void =>
															void ignoreExternal(
																column,
																row.external_id,
															)
														}
													>
														<IconBan size={18} />
													</button>
												</Show>
											</div>
										)}
									</For>
									<For each={ignoredExternal(column)}>
										{(row: LinkBoardExternal): JSX.Element => (
											<div class="matching-external-item">
												<span class="matching-external-name">
													{row.name}
												</span>
												<Show when={editable() && row.link_id !== null}>
													<button
														type="button"
														class="btn-small"
														disabled={write.pending()}
														onClick={(): void =>
															void restoreExternal(column, row)
														}
													>
														{t('integration.restore')}
													</button>
												</Show>
											</div>
										)}
									</For>
								</div>
							)}
						</For>
					</div>
				</section>
			</Show>
		)
	}

	return (
		<div class="matching-page">
			<div class="integrations-header">
				<div class="matching-heading">
					<h2>{t('matching.title')}</h2>
					<p class="link-board-hint matching-tenant-hint">
						<Show when={!isTopLevel(kind()) && tenantName()}>
							{(name: Accessor<string>): JSX.Element => (
								<IconLabel icon={IconInfoCircle}>
									{t(
										kind() === 'device'
											? 'matching.tenantScopeDevices'
											: 'matching.tenantScopeEmployees',
										{ tenant: name() },
									)}
								</IconLabel>
							)}
						</Show>
					</p>
				</div>
				<DataAsOf at={boards.loading ? undefined : syncedAt()} />
			</div>

			<div class="toolbar-row matching-toolbar">
				<SegmentedControl
					ariaLabel={t('matching.kind')}
					options={kindOptions()}
					value={kind()}
					onChange={switchKind}
				/>
				<input
					type="search"
					class="toolbar-search-input link-board-search"
					aria-label={t('common.search')}
					placeholder={t('common.search')}
					value={search()}
					onInput={(e: InputEvent & { currentTarget: HTMLInputElement }): void => {
						setSearch(e.currentTarget.value)
					}}
				/>
				<SegmentedControl
					ariaLabel={t('integration.boardFilter')}
					options={filterOptions()}
					value={filter()}
					onChange={(next: Filter): void => {
						setFilter(next)
						setFilterChosen(true)
					}}
				/>
				<Show when={editable() && totalSuggestions() > 0}>
					<button
						type="button"
						class="btn-outline"
						onClick={(): void => acceptSuggestions(usableColumns())}
					>
						<IconLabel icon={IconSparkles}>
							{tp('matching.acceptAll', totalSuggestions())}
						</IconLabel>
					</button>
				</Show>
			</div>

			<InlineError message={error()} />

			<Show
				when={integrations() === undefined || integrations.loading || enabled().length > 0}
				fallback={<Empty message={t('matching.noIntegrations')} />}
			>
				<Show
					when={isTopLevel(kind()) || tenant() !== null}
					fallback={<Empty message={t('matching.pickTenant')} />}
				>
					<Show
						when={boards()}
						fallback={
							<Show when={boards.loading || integrations.loading}>
								<Loading message={t('integration.loadingBoard')} />
							</Show>
						}
					>
						{table()}
					</Show>
				</Show>
			</Show>

			{externalSection()}

			<Show when={importing()}>
				{(target: () => ImportTarget): JSX.Element => (
					<ImportDeviceDialog
						provider={target().column.provider}
						tenant_id={tenant() ?? 0}
						row={target().row}
						on_imported={(): void => {
							setImporting(null)
						}}
						on_close={(): void => {
							setImporting(null)
						}}
					/>
				)}
			</Show>

			<Show when={boards() && rows().length > 0}>
				<div class="matching-footer">
					<span
						class="matching-summary"
						classList={{ complete: doneCount() === rows().length }}
					>
						<Show
							when={doneCount() === rows().length}
							fallback={<IconAlertCircle size={16} />}
						>
							<IconCircleCheck size={16} />
						</Show>
						{t('matching.progress', {
							done: doneCount(),
							total: rows().length,
							noun: kindNoun(kind(), rows().length),
						})}
					</span>
					<Show when={editable()}>
						<span class="matching-footer-actions">
							<Show when={changes().length > 0}>
								<span class="text-muted">
									{tp('matching.changes', changes().length)}
								</span>
							</Show>
							<button
								type="submit"
								disabled={changes().length === 0 || saving()}
								onClick={(): void => void save()}
							>
								<IconLabel icon={IconDeviceFloppy}>
									{saving() ? t('common.saving') : t('matching.save')}
								</IconLabel>
							</button>
							<button
								type="button"
								disabled={changes().length === 0 || saving()}
								onClick={discard}
							>
								{t('matching.discard')}
							</button>
						</span>
					</Show>
				</div>
			</Show>
		</div>
	)
}
