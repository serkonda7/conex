import { IconChevronDown, IconList, IconPlus } from '@tabler/icons-solidjs'
import type { InputEventAndTarget } from 'shared/src/types'
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	type JSX,
	Show,
} from 'solid-js'
import { t } from '../i18n'
import { dashboardSwitchTarget } from '../lib/dashboard_path'
import { useDismiss } from '../lib/dismiss'
import { navigate, path } from '../lib/router'
import { can } from '../lib/session'
import {
	contextGroups,
	contextTenantRows,
	homePath,
	refreshTenantContext,
	switchTenantContext,
	type TenantContext,
	tenantContext,
} from '../lib/tenant_context'

/** One selectable row of the dropdown, in display order. */
interface ContextOption {
	key: string
	context: TenantContext
	label: string
	/** Tenants listed under their group are indented. */
	nested: boolean
}

/** A dropdown row: a selectable option or a muted group heading. */
type ContextRow = { heading: string; key: string } | ContextOption

function contextKey(ctx: TenantContext): string {
	return ctx.kind === 'all' ? 'all' : `${ctx.kind}:${ctx.id}`
}

function matches(text: string, query: string): boolean {
	return text.toLocaleLowerCase().includes(query)
}

/**
 * Top-bar tenant context selector: a searchable dropdown offering all
 * tenants or a single tenant. Tenants are listed under their group's
 * heading, which is not selectable. Users allowed to create tenants get an
 * add button; when the search matches nothing it offers to create a tenant
 * with that name.
 * A list button next to it opens the tenants page (not in the sidebar).
 * Scoped users get a fixed label with their own tenant instead.
 */
export function TenantContextSelector(props: { scoped: boolean; canAdd: boolean }): JSX.Element {
	const listId = createUniqueId()
	const [open, setOpen] = createSignal(false)
	const [query, setQuery] = createSignal('')
	const [active, setActive] = createSignal(0)
	let root: HTMLDivElement | undefined
	let input: HTMLInputElement | undefined

	const currentLabel = (): string => {
		const ctx = tenantContext()
		if (ctx.kind === 'group') {
			const name = contextGroups().find((g) => g.id === ctx.id)?.name ?? '…'
			return t('app.tenantContextGroup', { name })
		}
		if (ctx.kind === 'tenant') {
			return contextTenantRows().find((row) => row.id === ctx.id)?.name ?? '…'
		}
		return t('common.allTenants')
	}

	const byGroup = createMemo(() => Map.groupBy(contextTenantRows(), (row) => row.tenant_group_id))

	// Group headings first (each followed by its tenants), then ungrouped
	// tenants. A matching group keeps all its tenants; a matching tenant keeps
	// its group heading so the hierarchy stays readable.
	const rows = createMemo((): ContextRow[] => {
		if (!open()) {
			return []
		}
		const q = query().trim().toLocaleLowerCase()
		const out: ContextRow[] = []
		if (q === '') {
			out.push({
				key: 'all',
				context: { kind: 'all' },
				label: t('common.allTenants'),
				nested: false,
			})
		}
		const tenantOption = (
			row: { id: number; name: string },
			nested: boolean,
		): ContextOption => ({
			key: `tenant:${row.id}`,
			context: { kind: 'tenant', id: row.id },
			label: row.name,
			nested,
		})
		for (const group of contextGroups()) {
			const members = byGroup().get(group.id) ?? []
			const groupHit = q === '' || matches(group.name, q)
			const hits = groupHit ? members : members.filter((row) => matches(row.name, q))
			if (hits.length === 0) {
				continue
			}
			out.push({ key: `group:${group.id}`, heading: group.name })
			for (const row of hits) {
				out.push(tenantOption(row, true))
			}
		}
		for (const row of byGroup().get(null) ?? []) {
			if (q === '' || matches(row.name, q)) {
				out.push(tenantOption(row, false))
			}
		}
		return out
	})

	/** Selectable rows; `active` indexes into these. */
	const options = createMemo((): ContextOption[] =>
		rows().filter((row): row is ContextOption => !('heading' in row)),
	)

	/** True when no tenant is named exactly like the search. */
	const offerCreate = (): boolean => {
		const q = query().trim().toLocaleLowerCase()
		return q !== '' && !contextTenantRows().some((row) => row.name.toLocaleLowerCase() === q)
	}

	function openMenu(): void {
		setQuery('')
		setOpen(true)
		// Tenants/groups change on their own pages; reload on every open.
		void refreshTenantContext()
		queueMicrotask(() => input?.focus())
	}

	function close(): void {
		setOpen(false)
	}

	function choose(option: ContextOption): void {
		const switched = switchTenantContext(option.context)
		close()
		if (!switched) {
			return
		}
		// On the dashboard, show the dashboard of the new selection.
		const target = dashboardSwitchTarget(path(), homePath())
		if (target !== null) {
			navigate(target)
		}
	}

	function addTenant(): void {
		const name = query().trim()
		close()
		navigate(
			name === ''
				? '/tenants/add?select=1'
				: `/tenants/add?select=1&name=${encodeURIComponent(name)}`,
		)
	}

	// Keep the highlighted row on the current context when opening, and in
	// range while the search narrows the list.
	createEffect(() => {
		if (!open()) {
			return
		}
		const list = options()
		const current = list.findIndex((o) => o.key === contextKey(tenantContext()))
		setActive(query() === '' && current >= 0 ? current : 0)
	})

	function onKeyDown(e: KeyboardEvent): void {
		const list = options()
		if (e.key === 'ArrowDown') {
			e.preventDefault()
			setActive(Math.min(active() + 1, list.length - 1))
		} else if (e.key === 'ArrowUp') {
			e.preventDefault()
			setActive(Math.max(active() - 1, 0))
		} else if (e.key === 'Enter') {
			e.preventDefault()
			const option = list[active()]
			if (option) {
				choose(option)
			} else if (props.canAdd && offerCreate()) {
				addTenant()
			}
		} else if (e.key === 'Escape') {
			e.preventDefault()
			close()
		}
	}

	useDismiss(() => root, close)

	return (
		<Show
			when={!props.scoped}
			fallback={
				<span class="app-tenant-context app-tenant-context-fixed" data-tour="tenant">
					<span class="visually-hidden">{t('app.tenantContext')}: </span>
					<span class="app-tenant-context-label">
						{contextTenantRows()[0]?.name ?? '…'}
					</span>
				</span>
			}
		>
			<div class="app-tenant-context" ref={root} data-tour="tenant">
				<button
					type="button"
					class="app-tenant-context-button"
					aria-haspopup="listbox"
					aria-expanded={open()}
					aria-label={`${t('app.tenantContext')}: ${currentLabel()}`}
					title={t('app.tenantContextHint')}
					onClick={() => (open() ? close() : openMenu())}
				>
					<span class="app-tenant-context-label">{currentLabel()}</span>
					<span aria-hidden="true" class="app-tenant-context-chevron">
						<IconChevronDown size={14} />
					</span>
				</button>
				<Show when={open()}>
					<div class="app-tenant-context-popover">
						<input
							ref={input}
							type="search"
							class="app-tenant-context-search"
							placeholder={t('app.tenantContextSearch')}
							aria-label={t('app.tenantContextSearch')}
							aria-controls={listId}
							aria-activedescendant={
								options()[active()] ? `${listId}-${active()}` : undefined
							}
							role="combobox"
							aria-expanded="true"
							value={query()}
							onInput={(e: InputEventAndTarget) => setQuery(e.currentTarget.value)}
							onKeyDown={onKeyDown}
						/>
						<div class="app-tenant-context-options" role="listbox" id={listId}>
							<For each={rows()}>
								{(row: ContextRow): JSX.Element => {
									if ('heading' in row) {
										return (
											<div
												role="presentation"
												class="app-tenant-context-heading"
											>
												{row.heading}
											</div>
										)
									}
									const option = row
									const index = (): number => options().indexOf(option)
									return (
										<button
											type="button"
											tabIndex={-1}
											id={`${listId}-${index()}`}
											role="option"
											aria-selected={
												option.key === contextKey(tenantContext())
											}
											classList={{
												'app-tenant-context-option': true,
												nested: option.nested,
												active: index() === active(),
												selected:
													option.key === contextKey(tenantContext()),
											}}
											onPointerEnter={() => setActive(index())}
											// pointerdown keeps focus in the search input.
											onPointerDown={(e: PointerEvent) => e.preventDefault()}
											onClick={() => choose(option)}
										>
											{option.label}
										</button>
									)
								}}
							</For>
						</div>
						<Show when={rows().length === 0}>
							<p class="app-tenant-context-empty">
								{t('app.tenantContextNoMatch', { search: query().trim() })}
							</p>
						</Show>
						<Show when={props.canAdd}>
							<button
								type="button"
								class="app-tenant-context-add"
								classList={{ primary: options().length === 0 }}
								onClick={addTenant}
							>
								<span aria-hidden="true" class="app-nav-icon">
									<IconPlus size={14} />
								</span>
								{offerCreate()
									? t('app.tenantContextCreate', { name: query().trim() })
									: t('app.tenantContextAdd')}
							</button>
						</Show>
					</div>
				</Show>
				<Show when={can('view')}>
					<a
						href="/tenants"
						class="app-tenant-context-list"
						title={t('app.tenantContextList')}
					>
						<span aria-hidden="true" class="app-nav-icon">
							<IconList size={16} />
						</span>
						<span class="visually-hidden">{t('app.tenantContextList')}</span>
					</a>
				</Show>
			</div>
		</Show>
	)
}
