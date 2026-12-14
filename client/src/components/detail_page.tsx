/**
 * Shared building blocks for the entity detail pages (tenant, site,
 * location, …): the document title and breadcrumb report, the loading/empty
 * gate, the header with edit/delete actions, the detail card grid, the
 * foreign-key link pattern, the related-object sections and tabs, and the
 * confirm-then-delete flow.
 */
import { IconChevronDown, IconCopy, IconPencil } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { type Component, createSignal, For, type JSX, type Setter, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { type PluralKey, t, tp } from '../i18n'
import { type RemoveFn, removeConfirmingFloorplan } from '../lib/floorplan_delete'
import type { QueryResource } from '../lib/resource'
import { type Crumb, forgetDeleted, navigate, usePageMeta } from '../lib/router'
import { can } from '../lib/session'
import { DataTable, type DataTableColumn } from './data_table'
import { type ExternalPage, ExternalPageLinks } from './external_system_link'
import { Empty, Loading } from './feedback'
import { IconLabel } from './icon_label'
import { RowMenu, type RowMenuAction, type RowMenuAnchor, useRowMenu } from './list_page'
import { Markdown } from './markdown'
import { MoreActionsButton } from './more_actions_button'
import { ScrollLink } from './scroll_link'

/**
 * Detail page shell: reports the object's name and ancestors to the document
 * title and breadcrumb bar, and gates the header block on loading/empty.
 * Related sections and the terminal error render after the shell, outside
 * the gate.
 */
export function DetailShell(props: {
	name: string | undefined
	crumbs?: readonly Crumb[]
	record: QueryResource<unknown>
	loadingText: string
	emptyText: string
	children: JSX.Element
}): JSX.Element {
	usePageMeta(() => ({ name: props.name, crumbs: props.crumbs }))
	return (
		<Show when={!props.record.loading} fallback={<Loading message={props.loadingText} />}>
			<Show when={props.record()} fallback={<Empty message={props.emptyText} />}>
				{props.children}
			</Show>
		</Show>
	)
}

/**
 * Title header with the Edit / Clone / Delete actions, each shown only with
 * the matching permission.
 * `extra` follows the name inside the heading (e.g. the rack height).
 */
export function DetailHeader(props: {
	name: string | undefined
	extra?: JSX.Element
	testId?: string
	editHref: string
	/** Add form pre-filled from this record; omitted hides "Clone". */
	cloneHref?: string
	onDelete: () => void
	/** False hides "Delete" (e.g. built-in records). */
	deletable?: boolean
	/** Leading buttons before Edit; the caller gates them on permissions. */
	actions?: JSX.Element
	/** Items of the ⋯ menu before Delete; the caller gates them on permissions. */
	menuActions?: readonly RowMenuAction[]
	/** Buttons right before Edit, after `actions`; shown even without edit permission. */
	viewActions?: JSX.Element
	/** Dropdown buttons after Edit; one without items is hidden. */
	dropdowns?: readonly DetailDropdown[]
	/** "Clone" goes into the ⋯ menu instead of its own button. */
	cloneInMenu?: boolean
}): JSX.Element {
	const { openMenu, closeMenu, toggleMenu } = useRowMenu()
	const canDelete = (): boolean => can('delete') && props.deletable !== false
	const menuClone = (): string | undefined =>
		props.cloneInMenu && can('edit') ? props.cloneHref : undefined
	const hasMenu = (): boolean =>
		canDelete() || menuClone() !== undefined || (props.menuActions ?? []).length > 0
	const dropdowns = (): DetailDropdown[] =>
		(props.dropdowns ?? []).filter((d) => d.actions.length > 0)
	const isMoreMenu = (menu: RowMenuAnchor): boolean => menu.key === MORE_MENU
	return (
		<div class="page-header detail-header">
			<h2 data-testid={props.testId}>
				{props.name}
				<Show when={props.extra}> {props.extra}</Show>
			</h2>
			<Show when={can('edit') || hasMenu() || props.viewActions || dropdowns().length > 0}>
				<div class="form-actions">
					{props.actions}
					{props.viewActions}
					<Show when={can('edit')}>
						<button type="button" onClick={() => navigate(props.editHref)}>
							<IconLabel icon={IconPencil}>{t('common.edit')}</IconLabel>
						</button>
					</Show>
					<For each={dropdowns()}>
						{(dropdown: DetailDropdown) => (
							<div class="row-menu-wrap">
								<button
									type="button"
									aria-haspopup="menu"
									aria-expanded={openMenu()?.key === dropdown.key}
									onClick={(
										e: MouseEvent & { currentTarget: HTMLButtonElement },
									) => toggleMenu(e, dropdown.key, dropdown.label)}
									onKeyDown={(e: KeyboardEvent): void => {
										if (e.key === 'Escape') {
											closeMenu()
										}
									}}
								>
									<IconLabel icon={dropdown.icon}>{dropdown.label}</IconLabel>
									<IconChevronDown class="dropdown-caret" size={14} />
								</button>
							</div>
						)}
					</For>
					<Show when={can('edit') && !props.cloneInMenu && props.cloneHref}>
						{(href: () => string) => (
							<button type="button" onClick={() => navigate(href())}>
								<IconLabel icon={IconCopy}>{t('common.clone')}</IconLabel>
							</button>
						)}
					</Show>
					<Show when={hasMenu()}>
						<MoreActionsButton
							name={props.name ?? ''}
							open={openMenu()?.key === MORE_MENU}
							onToggle={(e: MouseEvent & { currentTarget: HTMLButtonElement }) =>
								toggleMenu(e, MORE_MENU, props.name ?? '')
							}
							onClose={closeMenu}
						/>
					</Show>
				</div>
			</Show>
			<RowMenu
				menu={openMenu}
				onClose={closeMenu}
				cloneHref={(menu: RowMenuAnchor) => (isMoreMenu(menu) ? menuClone() : undefined)}
				actions={(menu: RowMenuAnchor) =>
					isMoreMenu(menu)
						? (props.menuActions ?? [])
						: (dropdowns().find((d) => d.key === menu.key)?.actions ?? [])
				}
				deletable={(menu: RowMenuAnchor) => isMoreMenu(menu) && canDelete()}
				onDelete={props.onDelete}
			/>
		</div>
	)
}

/** A labelled header button that opens a menu of `actions`. */
export interface DetailDropdown {
	key: string
	label: string
	icon: Component<{ size?: number }>
	actions: readonly RowMenuAction[]
}

/** Menu key of the header's ⋯ button. */
const MORE_MENU = 'detail'

/**
 * Muted one-liner under the header: optional leading parts (e.g. salutation,
 * title), the description, links to external pages, then `extra`. Without lead or
 * links an empty description shows a placeholder.
 */
export function DetailSubtitle(props: {
	description: string | null | undefined
	/** Parts shown before the description, each separated by a dot. */
	lead?: string[]
	/** Pages of the object in external systems, linked after the description. */
	externalPages?: ExternalPage[] | null
	/** Shown last, e.g. a status pill; render nothing (or an empty element) to hide it. */
	extra?: JSX.Element
}): JSX.Element {
	return (
		<Show
			when={props.lead?.length || props.externalPages?.length || props.extra}
			fallback={<p class="page-subtitle">{props.description || t('common.noDescription')}</p>}
		>
			<div class="detail-subheading">
				<For each={props.lead ?? []}>
					{(part: string): JSX.Element => <span class="page-subtitle">{part}</span>}
				</For>
				<span class="page-subtitle">{props.description}</span>
				<ExternalPageLinks pages={props.externalPages ?? []} />
				{props.extra}
			</div>
		</Show>
	)
}

/** Card wrapping the definition grid of scalar fields. */
export function DetailCard(props: { label: string; children: JSX.Element }): JSX.Element {
	return (
		<section class="card" aria-label={props.label}>
			<dl class="detail-grid">{props.children}</dl>
		</section>
	)
}

/** Comments section of a spec sheet, rendered as Markdown; nothing without comments. */
export function SpecSheetComments(props: { text: string | null | undefined }): JSX.Element {
	return (
		<Show when={props.text}>
			<section class="spec-sheet-notes">
				<h4>{t('common.comments')}</h4>
				<Markdown text={props.text} />
			</section>
		</Show>
	)
}

/**
 * Foreign-key cell: a missing id renders `—`, a pending fetch the `…`
 * skeleton, a dangling id the raw id, otherwise a link to the related
 * object. Omit `href` for FKs that render plain text.
 */
export function ForeignKeyLink(props: {
	id: number | null | undefined
	loading: boolean
	name: string | null | undefined
	href?: string
}): JSX.Element {
	const link = (name: string): JSX.Element =>
		props.href === undefined ? name : <a href={props.href}>{name}</a>
	return (
		<Show when={props.id !== null && props.id !== undefined} fallback="—">
			<Show when={!props.loading} fallback={<span class="skeleton">…</span>}>
				<Show when={props.name} fallback={String(props.id)}>
					{(name: () => string) => link(name())}
				</Show>
			</Show>
		</Show>
	)
}

/** {@link ForeignKeyLink} for a record resource: links `<base>/<id>` by name. */
export function RecordLink<T extends { name: string }>(props: {
	id: number | null | undefined
	record: QueryResource<T | null>
	base: string
	/** Display name; defaults to `name`. */
	label?: (record: T) => string
}): JSX.Element {
	return (
		<ForeignKeyLink
			id={props.id}
			loading={props.record.loading}
			name={(() => {
				const record = props.record()
				return record ? (props.label ?? ((r: T): string => r.name))(record) : undefined
			})()}
			href={`${props.base}/${props.id ?? ''}`}
		/>
	)
}

/**
 * Related-object section: `h3` with a count badge, the loading/empty gate
 * around a table of `rows` (or custom `children`), and an optional
 * "View in … →" link and `actions` after the heading.
 */
export function RelatedSection<Row extends { id: number }>(props: {
	id: string
	title: string
	rows: QueryResource<Row[]>
	/** Plural `noun.<entity>` key for the default loading text. */
	noun?: PluralKey
	loadingText?: string
	emptyText: string
	columns?: DataTableColumn<Row>[]
	/** Rows to show and count, derived from `rows` (e.g. reordered or narrowed). */
	select?: (rows: Row[]) => Row[]
	/** Row key when ids are not unique within the rows (mixed kinds); defaults to `id`. */
	rowKey?: (row: Row) => string | number
	customizable?: boolean
	viewAllHref?: string
	/** Buttons after the heading (e.g. "Add VM"). */
	actions?: JSX.Element
	children?: JSX.Element
}): JSX.Element {
	const shown = (): Row[] => {
		const rows = props.rows() ?? []
		return props.select ? props.select(rows) : rows
	}
	const count = (): number => shown().length
	const loadingText = (): string =>
		props.loadingText ??
		t('list.loading', { noun: props.noun ? tp(props.noun, 2) : props.title })
	return (
		<>
			<div class="section-header">
				<h3 id={props.id}>
					{props.title} <span class="badge">{count()}</span>
				</h3>
				<Show when={props.viewAllHref}>
					{(href: () => string) => (
						<a href={href()}>{t('common.viewIn', { target: props.title })}</a>
					)}
				</Show>
				{props.actions}
			</div>
			<Show when={!props.rows.loading} fallback={<Loading message={loadingText()} />}>
				<Show when={count() > 0} fallback={<Empty message={props.emptyText} />}>
					<Show when={props.columns} fallback={props.children}>
						{(columns: () => DataTableColumn<Row>[]) => (
							<DataTable
								rows={shown}
								getRowId={(row: Row): string | number =>
									props.rowKey?.(row) ?? row.id
								}
								showColumnCustomizer={props.customizable}
								columns={columns()}
							/>
						)}
					</Show>
				</Show>
			</Show>
		</>
	)
}

/** One tile of {@link DetailStats}: links a list page or scrolls to a section. */
export type DetailStat = {
	key: string
	count: number
	/** Plural key of the objects (e.g. `entity.*`), counted by `count`. */
	noun: PluralKey
	/** The objects' sidebar icon. */
	icon: Component<{ size?: number }>
} & ({ href: string } | { target: string })

/** Strip of object counts below the header, each tile a link to those objects. */
export function DetailStats(props: { label: string; stats: DetailStat[] }): JSX.Element {
	return (
		<nav class="detail-stats" aria-label={props.label}>
			<For each={props.stats}>
				{(stat: DetailStat): JSX.Element => {
					const content = (
						<>
							<span class="detail-stat-icon" aria-hidden="true">
								<Dynamic component={stat.icon} size={18} />
							</span>
							<span class="detail-stat-label">{tp(stat.noun, stat.count)}</span>
							<span class="detail-stat-value">{stat.count}</span>
						</>
					)
					return 'target' in stat ? (
						<ScrollLink class="detail-stat" target={stat.target}>
							{content}
						</ScrollLink>
					) : (
						<a class="detail-stat" href={stat.href}>
							{content}
						</a>
					)
				}}
			</For>
		</nav>
	)
}

/**
 * "Open X" link under a truncated related-object list. No count: the target
 * list may be narrowed further (e.g. by the selected tenant).
 */
export function ViewAllLink(props: { href: string; target: string }): JSX.Element {
	return (
		<a class="related-tabs-all" href={props.href}>
			{t('common.openIn', { target: props.target })}
		</a>
	)
}

/** Rows a {@link RelatedPreview} shows before "Open X". */
const RELATED_PREVIEW_ROWS = 5

/** One tab of {@link RelatedTabs}. */
export interface RelatedTab {
	key: string
	label: string
	/** Total number of related objects (badge and "View all" link). */
	count: number
	viewAllHref?: string
	/** Panel content, usually a {@link RelatedPreview}. */
	content: () => JSX.Element
}

/**
 * Related-object tabs, each with a count badge, a preview panel and
 * a "View all N in …" link; the first tab starts active.
 */
export function RelatedTabs(props: {
	id: string
	label: string
	tabs: RelatedTab[]
	/** Active tab key, for pages that also switch tabs from outside. */
	active?: string | null
	onActiveChange?: (key: string) => void
	/** Extra classes of the section (e.g. `flat-table`). */
	class?: string
}): JSX.Element {
	const [ownActive, setOwnActive] = createSignal<string | null>(null)
	const active = (): string | null | undefined => props.active ?? ownActive()
	const setActive = (key: string): void => {
		setOwnActive(key)
		props.onActiveChange?.(key)
	}
	const current = (): RelatedTab | undefined =>
		props.tabs.find((tab: RelatedTab) => tab.key === active()) ?? props.tabs[0]
	const tabId = (tab: RelatedTab): string => `${props.id}-${tab.key}`
	return (
		<section
			class={props.class ? `related-tabs ${props.class}` : 'related-tabs'}
			id={props.id}
			aria-label={props.label}
		>
			<div class="related-tabs-bar" role="tablist" aria-label={props.label}>
				<For each={props.tabs}>
					{(tab: RelatedTab): JSX.Element => (
						<button
							type="button"
							role="tab"
							id={tabId(tab)}
							aria-selected={current()?.key === tab.key}
							onClick={() => setActive(tab.key)}
						>
							{tab.label} <span class="badge">{tab.count}</span>
						</button>
					)}
				</For>
			</div>
			<Show when={current()} keyed>
				{(tab: RelatedTab): JSX.Element => (
					<div role="tabpanel" aria-labelledby={tabId(tab)}>
						{tab.content()}
						<Show when={tab.viewAllHref}>
							{(href: () => string) => (
								<ViewAllLink href={href()} target={tab.label} />
							)}
						</Show>
					</div>
				)}
			</Show>
		</section>
	)
}

/** First rows of a related-object list as a table, for a {@link RelatedTab}. */
export function RelatedPreview<Row extends { id: number }>(props: {
	rows: Row[]
	loading: boolean
	/** Plural `noun.<entity>` key for the loading text. */
	noun: PluralKey
	emptyText: string
	columns: DataTableColumn<Row>[]
	/** Row key when ids are not unique within the rows; defaults to `id`. */
	rowKey?: (row: Row) => string | number
	/** Shows every row instead of the first few. */
	all?: boolean
	/** Draws a line between columns. */
	columnLines?: boolean
}): JSX.Element {
	return (
		<DataTable
			rows={() => (props.all ? props.rows : props.rows.slice(0, RELATED_PREVIEW_ROWS))}
			getRowId={(row: Row): string | number => props.rowKey?.(row) ?? row.id}
			columns={props.columns}
			columnLines={props.columnLines}
			loading={() => props.loading}
			loadingContent={<Loading message={t('list.loading', { noun: tp(props.noun, 2) })} />}
			emptyContent={<Empty message={props.emptyText} />}
		/>
	)
}

/**
 * Confirm-then-delete flow shared by every detail page: confirms with the
 * entity noun (a `noun.<entity>` plural key) and name, asks again when
 * floor-plan data goes with the object, reports through
 * `setError`, then drops the object from the open tabs and shows the
 * previous page or the refreshed list.
 */
export function useDetailDelete(opts: {
	noun: PluralKey
	name: () => string | undefined
	id: number
	/** Sites and locations answer with a floor-plan 409, which asks a second confirm. */
	remove: RemoveFn
	setError: Setter<string | null>
	listRoute: string
	/** Detail path prefix when it differs from the list (`/devices/vm`). */
	detailBase?: string
	/** Always go to `listRoute`, not back to the opener. */
	toList?: boolean
}): () => Promise<void> {
	return async (): Promise<void> => {
		const name = opts.name()
		if (!name || !window.confirm(t('list.confirmDelete', { noun: tp(opts.noun, 1), name }))) {
			return
		}
		opts.setError(null)
		const res = await removeConfirmingFloorplan(opts.remove, opts.id, name)
		if (Result.isError(res)) {
			opts.setError(res.error.message)
			return
		}
		if (!res.value) {
			return
		}
		forgetDeleted(
			`${opts.detailBase ?? opts.listRoute}/${opts.id}`,
			opts.listRoute,
			opts.toList,
		)
	}
}
