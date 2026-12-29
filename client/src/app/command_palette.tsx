/**
 * Command palette (Ctrl+K / ⌘K, or the top-bar search button): one input
 * that jumps to pages, add/import forms and inventory objects. Pages and
 * actions are matched client-side from the route table; objects come from
 * the server's global search, debounced while typing. Queries naming device
 * filters (modules, roles, `status:active`, …) or installed software offer the
 * device list prefiltered, above all other hits; module data hits link to the object
 * having it. Tab completes a partly typed filter, shown greyed out behind the
 * cursor. Without a query, example searches show what can be found.
 */
import { IconDownload, IconFilter, IconPlus, IconSearch } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { formatDeviceId } from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import {
	type Component,
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	type JSX,
	on,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { fetch_device_roles } from '../api/device_roles'
import { type GlobalSearchResponse, search_objects } from '../api/search'
import { type PluralKey, t, tp } from '../i18n'
import { moduleLabel } from '../i18n/labels'
import { createRowsFor } from '../lib/resource'
import { goTo, navigate, opensInNewTab } from '../lib/router'
import { can } from '../lib/session'
import {
	completeQuery,
	deviceFacets,
	type FilterFacet,
	type FilterSuggestion,
	filteredDevicesHref,
	suggestFilters,
} from './palette_filters'
import { canAddInSection, canOpenSection, routeSection, SECTIONS, type Section } from './routes'

/** Delay after the last keystroke before the server is searched. */
const SEARCH_DELAY_MS = 150

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Label of the shortcut's modifier key. */
/** Modifier of the palette shortcut as shown to the user (⌘ or Ctrl). */
function modifierKey(): string {
	return IS_MAC ? '⌘' : t('palette.ctrl')
}

interface PaletteItem {
	key: string
	label: string
	/** Secondary text right of the label (e.g. a device's device ID). */
	detail?: string
	/** Owning tenant of an object hit, at the right end. */
	tenant?: string
	/** Target; absent for example searches. */
	href?: string
	/** Example search: choosing the item enters this query. */
	query?: string
	icon?: Component<{ size?: number }>
	/** Filters of a prefiltered list, preferred when completing the query. */
	facets?: readonly FilterFacet[]
	/** Extra words the item matches without showing them (`+` for add forms). */
	keywords?: string
	/** Server hit for an object: a plain click follows the new-tab preference. */
	isItem?: boolean
}

interface PaletteGroup {
	key: string
	label: string
	items: PaletteItem[]
}

/** A group's items with their position in the flat keyboard order. */
interface IndexedGroup extends PaletteGroup {
	items: (PaletteItem & { index: number })[]
}

/** Section icon, falling back to the parent section's (VMs use the devices icon). */
function sectionIcon(section: Section | null): Section['icon'] {
	return section?.icon ?? SECTIONS.find((s) => s.path === section?.parent)?.icon
}

/** Lower-cased query words; `+` counts as a word of its own (`+device`). */
function queryWords(query: string): string[] {
	return query
		.toLocaleLowerCase()
		.replaceAll('+', ' + ')
		.split(/\s+/)
		.filter((word) => word !== '')
}

/** True when every query word occurs in the item's label or keywords, in any order. */
function matches(item: PaletteItem, words: readonly string[]): boolean {
	const text = `${item.label} ${item.keywords ?? ''}`.toLocaleLowerCase()
	return words.every((word) => text.includes(word))
}

/** A query starting with `+` asks for an add form, not for objects. */
function isAddQuery(query: string): boolean {
	return query.trim().startsWith('+')
}

/** Example searches shown without a query, limited to what the user may open. */
function exampleGroup(): PaletteGroup {
	const examples: { query: string; detail: string }[] = []
	if (can('view') && canOpenDevices()) {
		examples.push(
			{ query: t('palette.exampleFilter'), detail: t('palette.exampleFilterHint') },
			{ query: t('palette.exampleWarranty'), detail: t('palette.exampleWarrantyHint') },
			{ query: t('palette.exampleKeys'), detail: t('palette.exampleKeysHint') },
			{ query: 'software:Veeam', detail: t('palette.exampleSoftwareHint') },
			{ query: '192.168.', detail: t('palette.exampleAddressHint') },
		)
	}
	const page = SECTIONS.find((s) => s.list && !s.hideInNav && canOpenSection(s))
	if (page) {
		examples.push({
			query: page.navLabel?.() ?? page.noun(2),
			detail: t('palette.examplePageHint'),
		})
	}
	const devices = routeSection('/devices')
	if (devices?.add && canOpenSection(devices) && canAddInSection(devices)) {
		examples.push({ query: `+ ${devices.noun(1)}`, detail: t('palette.exampleAddHint') })
	}
	return {
		key: 'examples',
		label: t('palette.examples'),
		items: examples.map(({ query, detail }) => ({
			key: `example:${query}`,
			label: query,
			detail,
			query,
			icon: IconSearch,
		})),
	}
}

/** Section lists the user may open, then their add/import forms. */
function commandGroups(query: string): PaletteGroup[] {
	const words = queryWords(query)
	const pages: PaletteItem[] = []
	const actions: PaletteItem[] = []
	for (const section of SECTIONS) {
		if (!canOpenSection(section)) {
			continue
		}
		const href = `/${section.path}`
		const icon = sectionIcon(section)
		if (section.list) {
			const label = section.navLabel?.() ?? section.noun(2)
			pages.push({ key: `page:${section.path}`, label, href, icon })
		}
		if (!canAddInSection(section)) {
			continue
		}
		if (section.add) {
			actions.push({
				key: `add:${section.path}`,
				label: t('tab.add', { entity: section.noun(1) }),
				href: `${href}/add`,
				icon: IconPlus,
				keywords: `+ ${section.noun(2)}`,
			})
		}
		if (section.import) {
			actions.push({
				key: `import:${section.path}`,
				label: t('tab.import', { entities: section.noun(2) }),
				href: `${href}/import`,
				icon: IconDownload,
			})
		}
	}
	return [
		{
			key: 'pages',
			label: t('palette.pages'),
			items: pages.filter((i) => matches(i, words)),
		},
		{
			key: 'actions',
			label: t('palette.actions'),
			items: actions.filter((i) => matches(i, words)),
		},
	]
}

function canOpenDevices(): boolean {
	const section = routeSection('/devices')
	return section !== null && canOpenSection(section)
}

/** Device list prefiltered by the query's facets, then by each software hit. */
function filterGroup(
	query: string,
	available: readonly FilterFacet[],
	software: readonly { name: string }[],
): PaletteGroup {
	const group: PaletteGroup = { key: 'filters', label: t('palette.filtered'), items: [] }
	if (query.trim() === '' || isAddQuery(query) || !canOpenDevices()) {
		return group
	}
	const suggestions = suggestFilters(query, available, {
		filler: t('palette.fillerWords').split(' '),
		objects: [tp('entity.device', 1), tp('entity.device', 2)],
	})
	const links: { href: string; label: string; facets?: readonly FilterFacet[] }[] = [
		...suggestions.map(({ href, facets, search }: FilterSuggestion) => {
			const filters = facets.map((f: FilterFacet) => f.label).join(' · ')
			const label =
				search === ''
					? t('palette.filteredDevices', { filters })
					: t('palette.filteredDevicesSearch', { filters, search })
			return { href, label, facets }
		}),
		...software.map(({ name }) => ({
			href: filteredDevicesHref([
				['module', 'software'],
				['q', name],
			]),
			label: t('palette.devicesWith', { name }),
		})),
	]
	const byHref = new Map(links.map((link) => [link.href, link]))
	group.items = [...byHref.values()].map((link) => ({
		...link,
		key: `filter:${link.href}`,
		icon: IconFilter,
	}))
	return group
}

/** Module data hits, one per object and module, linking to the object. */
function moduleGroup(hits: GlobalSearchResponse['modules']['items']): PaletteGroup {
	const icon = sectionIcon(routeSection('/devices'))
	return {
		key: 'modules',
		label: t('module.sheet'),
		items: (canOpenDevices() ? hits : []).map((hit) => ({
			key: `modules:${hit.kind}:${hit.id}:${hit.module}`,
			label: hit.name,
			detail: t('palette.moduleMatch', { module: moduleLabel(hit.module), match: hit.match }),
			tenant: hit.tenant_name ?? t('common.noTenant'),
			href: hit.kind === 'vm' ? `/devices/vm/${hit.id}` : `/devices/${hit.id}`,
			icon,
			isItem: true,
		})),
	}
}

/** Server hits grouped by entity, linking to their detail pages. */
function resultGroups(res: GlobalSearchResponse): PaletteGroup[] {
	const group = (
		key: string,
		noun: PluralKey,
		base: string,
		/** `tenant_name`: null for shared rows, absent for tenants themselves. */
		rows: { id: number; name: string; detail?: string | null; tenant_name?: string | null }[],
	): PaletteGroup => {
		const icon = sectionIcon(routeSection(base))
		return {
			key,
			label: tp(noun, 2),
			items: rows.map((row) => ({
				key: `${key}:${row.id}`,
				label: row.name,
				detail: row.detail ?? undefined,
				tenant:
					row.tenant_name === undefined
						? undefined
						: (row.tenant_name ?? t('common.noTenant')),
				href: `${base}/${row.id}`,
				icon,
				isItem: true,
			})),
		}
	}
	return [
		group(
			'devices',
			'entity.device',
			'/devices',
			res.devices.items.map((d) => ({
				...d,
				detail: d.device_id && formatDeviceId(d.device_id),
			})),
		),
		group('vms', 'entity.virtualMachine', '/devices/vm', res.virtual_machines.items),
		moduleGroup(res.modules.items),
		group('clusters', 'entity.cluster', '/clusters', res.clusters.items),
		group(
			'subnets',
			'entity.subnet',
			'/subnets',
			res.subnets.items.map((s) => ({ ...s, detail: s.label })),
		),
		group('racks', 'entity.rack', '/racks', res.racks.items),
		group('sites', 'entity.site', '/sites', res.sites.items),
		group('tenants', 'entity.tenant', '/tenants', res.tenants.items),
	]
}

/** Top-bar button opening the palette; shows the shortcut on wide screens. */
export function CommandPaletteButton(props: { onOpen: () => void }): JSX.Element {
	return (
		<button
			type="button"
			class="app-search-trigger"
			aria-haspopup="dialog"
			aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'}
			title={t('palette.title')}
			onClick={() => props.onOpen()}
		>
			<span aria-hidden="true" class="app-nav-icon">
				<IconSearch size={16} />
			</span>
			<span class="app-search-trigger-label">{t('palette.trigger')}</span>
			<kbd class="app-search-trigger-key">{modifierKey()} K</kbd>
		</button>
	)
}

/**
 * The palette dialog. `open` is owned by the caller so the top-bar button
 * can open it; Ctrl+K / ⌘K toggles it from anywhere in the workspace.
 */
export function CommandPalette(props: {
	open: boolean
	setOpen: (open: boolean) => void
}): JSX.Element {
	const listId = createUniqueId()
	const [query, setQuery] = createSignal('')
	const [active, setActive] = createSignal(0)
	const [results, setResults] = createSignal<GlobalSearchResponse | null>(null)
	const [searching, setSearching] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	let dialog: HTMLDialogElement | undefined
	let input: HTMLInputElement | undefined
	let list: HTMLDivElement | undefined
	// Role names for the filtered lists, loaded once the palette is first used.
	const [opened, setOpened] = createSignal(false)
	const loadRoles = (_: true): ReturnType<typeof fetch_device_roles> => fetch_device_roles()
	// Without an error sink: a failed load only drops the role filters.
	const [roles] = createRowsFor(() => opened() && can('view') && canOpenDevices(), loadRoles)

	onMount(() => {
		const onShortcut = (e: KeyboardEvent): void => {
			if (
				(e.ctrlKey || e.metaKey) &&
				!e.altKey &&
				!e.shiftKey &&
				e.key.toLowerCase() === 'k'
			) {
				// Also keeps the browser from focusing its own search bar.
				e.preventDefault()
				props.setOpen(!props.open)
			}
		}
		window.addEventListener('keydown', onShortcut)
		onCleanup(() => window.removeEventListener('keydown', onShortcut))
	})

	createEffect(() => {
		if (props.open) {
			setOpened(true)
			setQuery('')
			setActive(0)
			if (!dialog?.open) {
				dialog?.showModal()
			}
			input?.focus()
			const previousOverflow = document.body.style.overflow
			document.body.style.overflow = 'hidden'
			onCleanup(() => {
				document.body.style.overflow = previousOverflow
			})
		} else {
			dialog?.close()
		}
	})

	// Debounced server search; a response for an outdated query is dropped.
	let timer: ReturnType<typeof setTimeout> | undefined
	let requestSeq = 0
	createEffect(
		on(query, (q: string) => {
			clearTimeout(timer)
			const seq = ++requestSeq
			const trimmed = q.trim()
			if (trimmed === '' || isAddQuery(trimmed) || !can('view')) {
				setResults(null)
				setError(null)
				setSearching(false)
				return
			}
			setSearching(true)
			timer = setTimeout(async () => {
				const res = await search_objects(trimmed)
				if (seq !== requestSeq) {
					return
				}
				setSearching(false)
				if (Result.isError(res)) {
					setResults(null)
					setError(res.error.message)
				} else {
					setResults(res.value)
					setError(null)
				}
			}, SEARCH_DELAY_MS)
		}),
	)
	onCleanup(() => clearTimeout(timer))

	const facets = createMemo(() => deviceFacets(roles() ?? []))
	const groups = createMemo((): IndexedGroup[] => {
		const res = results()
		const all =
			query().trim() === ''
				? [exampleGroup()]
				: [
						filterGroup(query(), facets(), res?.software.items ?? []),
						...commandGroups(query()),
						...(res ? resultGroups(res) : []),
					]
		let index = 0
		return all
			.filter((group) => group.items.length > 0)
			.map((group) => ({
				...group,
				items: group.items.map((item) => ({ ...item, index: index++ })),
			}))
	})
	const items = createMemo(() => groups().flatMap((group) => group.items))

	/** Rest of the word being typed; empty without a completion. */
	const completion = createMemo((): string =>
		isAddQuery(query()) || !can('view') || !canOpenDevices()
			? ''
			: completeQuery(query(), facets(), items()[active()]?.facets ?? []),
	)

	// Back to the top whenever the hits change.
	createEffect(on(items, () => setActive(0)))
	createEffect(() => {
		active()
		list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
	})

	function close(): void {
		props.setOpen(false)
	}

	function enterExample(example: string): void {
		setQuery(example)
		input?.focus()
	}

	function open(item: PaletteItem, newTab: boolean): void {
		if (item.query !== undefined) {
			enterExample(item.query)
			return
		}
		if (item.href === undefined) {
			return
		}
		close()
		// Commands (add, go to a section) stay in this tab; object hits follow
		// the same preference as a plain click on their detail link.
		const useNewTab = newTab || (item.isItem === true && opensInNewTab(item.href))
		navigate(item.href, { newTab: useNewTab })
	}

	/** Tab, or → with the cursor at the end, accepts the completion. */
	function acceptsCompletion(e: KeyboardEvent): boolean {
		if (completion() === '' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) {
			return false
		}
		const atEnd =
			input?.selectionStart === query().length && input.selectionEnd === query().length
		return e.key === 'Tab' || (e.key === 'ArrowRight' && atEnd)
	}

	function onKeyDown(e: KeyboardEvent): void {
		const count = items().length
		if (e.isComposing) {
			return
		}
		if (acceptsCompletion(e)) {
			e.preventDefault()
			setQuery(query() + completion())
		} else if (e.key === 'ArrowDown') {
			e.preventDefault()
			setActive(count === 0 ? 0 : (active() + 1) % count)
		} else if (e.key === 'ArrowUp') {
			e.preventDefault()
			setActive(count === 0 ? 0 : (active() - 1 + count) % count)
		} else if (e.key === 'Enter') {
			e.preventDefault()
			const item = items()[active()]
			if (item) {
				open(item, e.ctrlKey || e.metaKey || e.shiftKey)
			}
		}
	}

	const trimmedQuery = (): string => query().trim()
	const showEmpty = (): boolean =>
		trimmedQuery() !== '' && !searching() && error() === null && items().length === 0

	return (
		<dialog
			ref={dialog}
			class="command-palette"
			aria-label={t('palette.title')}
			// Escape: the native cancel closes the dialog; keep `open` in sync.
			onClose={close}
			onPointerDown={(e: PointerEvent): void => {
				if (e.target === e.currentTarget) {
					close()
				}
			}}
		>
			<div class="command-palette-box">
				<div class="command-palette-input-row">
					<span aria-hidden="true" class="app-nav-icon">
						<IconSearch size={18} />
					</span>
					<div class="command-palette-field">
						<input
							ref={input}
							type="text"
							class="command-palette-input"
							placeholder={t('palette.placeholder')}
							aria-label={t('palette.placeholder')}
							role="combobox"
							aria-expanded="true"
							aria-controls={listId}
							aria-autocomplete="list"
							aria-activedescendant={
								items()[active()] ? `${listId}-${active()}` : undefined
							}
							autocomplete="off"
							spellcheck={false}
							value={query()}
							onInput={(e: InputEventAndTarget) => setQuery(e.currentTarget.value)}
							onKeyDown={onKeyDown}
						/>
						<Show when={completion() !== ''}>
							<div class="command-palette-completion" aria-hidden="true">
								<span class="command-palette-typed">{query()}</span>
								{completion()}
							</div>
						</Show>
					</div>
				</div>
				<div
					ref={list}
					class="command-palette-options"
					role="listbox"
					id={listId}
					aria-label={t('palette.title')}
				>
					<For each={groups()}>
						{(group: IndexedGroup): JSX.Element => (
							<div>
								<div class="command-palette-group" aria-hidden="true">
									{group.label}
								</div>
								<For each={group.items}>
									{(item: PaletteItem & { index: number }): JSX.Element => (
										<a
											href={item.href}
											id={`${listId}-${item.index}`}
											role="option"
											tabIndex={-1}
											aria-selected={item.index === active()}
											classList={{
												'command-palette-option': true,
												active: item.index === active(),
											}}
											onPointerMove={() => setActive(item.index)}
											// pointerdown keeps focus in the input.
											onPointerDown={(e: PointerEvent) => e.preventDefault()}
											onClick={(e: MouseEvent): void => {
												if (item.query !== undefined) {
													enterExample(item.query)
												} else if (item.href !== undefined) {
													close()
													goTo(e, item.href)
												}
											}}
										>
											<span aria-hidden="true" class="command-palette-icon">
												<Show when={item.icon}>
													{(
														icon: () => NonNullable<
															PaletteItem['icon']
														>,
													) => {
														const Icon = icon()
														return <Icon size={16} />
													}}
												</Show>
											</span>
											<span class="command-palette-label">{item.label}</span>
											<Show when={item.detail}>
												<span class="command-palette-detail">
													{item.detail}
												</span>
											</Show>
											<Show when={item.tenant}>
												<span class="command-palette-tenant">
													{item.tenant}
												</span>
											</Show>
										</a>
									)}
								</For>
							</div>
						)}
					</For>
				</div>
				<Show when={error()}>
					{(message: () => string) => (
						<p class="command-palette-status error" role="alert">
							{message()}
						</p>
					)}
				</Show>
				<Show when={searching() && items().length === 0}>
					<p class="command-palette-status">{t('palette.searching')}</p>
				</Show>
				<Show when={showEmpty()}>
					<p class="command-palette-status">
						{t('palette.noMatch', { search: trimmedQuery() })}
					</p>
				</Show>
				<div class="command-palette-hints" aria-hidden="true">
					<span>
						<kbd>↑</kbd>
						<kbd>↓</kbd> {t('palette.hintNavigate')}
					</span>
					<Show when={completion() !== ''}>
						<span>
							<kbd>{t('palette.tab')}</kbd> {t('palette.hintComplete')}
						</span>
					</Show>
					<span>
						<kbd>↵</kbd> {t('palette.hintOpen')}
					</span>
					<span>
						<kbd>{modifierKey()}</kbd>
						<kbd>↵</kbd> {t('palette.hintNewTab')}
					</span>
				</div>
			</div>
		</dialog>
	)
}
