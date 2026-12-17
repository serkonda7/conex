/**
 * Global tenant context: the top-bar selection of "all tenants", one
 * tenant group, or one tenant. List pages and create
 * forms read it; detail pages and catalog data ignore it. Viewing a tenant's
 * detail page selects that tenant. The choice is shared by all tabs and persisted to localStorage (`conex:tenant-context`).
 *
 * Scoped users are limited to their tenants server-side, which also limits
 * the selector's tenants and groups. With a single tenant the context always
 * reads as "all" and the selector shows a fixed label.
 */
import { Result } from 'better-result'
import type { TenantContextJson } from 'shared/src/types'
import { type Accessor, createEffect, createMemo, createSignal, on, untrack } from 'solid-js'
import { fetch_tenant_context } from '../api/tenancy'
import { parseId } from './router'
import { sessionTenantId } from './session'
import { readStored, removeStored, writeStored } from './storage'

export type TenantContext =
	{ kind: 'all' } | { kind: 'group'; id: number } | { kind: 'tenant'; id: number }

/** List-query params derived from the context. */
export interface TenantContextFilters {
	tenant?: number
	tenant_group?: number
}

const STORAGE_KEY = 'conex:tenant-context'

const ALL: TenantContext = { kind: 'all' }

function parseStored(raw: string | null): TenantContext {
	const match = raw?.match(/^(group|tenant):(\d+)$/)
	if (!match) {
		return ALL
	}
	const id = Number(match[2])
	return match[1] === 'group' ? { kind: 'group', id } : { kind: 'tenant', id }
}

function initialContext(): TenantContext {
	return parseStored(readStored(STORAGE_KEY))
}

const [selected, setSelected] = createSignal<TenantContext>(initialContext())
const [scoped, setScoped] = createSignal(false)
const [choices, setChoices] = createSignal<TenantContextJson>({ tenants: [], groups: [] })

/** Tenants and tenant groups offered by the selector. */
export const contextGroups = (): TenantContextJson['groups'] => choices().groups
export const contextTenantRows = (): TenantContextJson['tenants'] => choices().tenants

/** Effective context; always "all" for users limited to a single tenant. */
export function tenantContext(): TenantContext {
	return scoped() ? ALL : selected()
}

export function setTenantContext(next: TenantContext): void {
	setSelected(next)
	if (next.kind === 'all') {
		removeStored(STORAGE_KEY)
	} else {
		writeStored(STORAGE_KEY, `${next.kind}:${next.id}`)
	}
}

/** Marks the session as limited to a single tenant (see module doc). */
export function setTenantContextScoped(value: boolean): void {
	setScoped(value)
}

/**
 * Reloads the tenant and tenant-group lists for the selector. A stored
 * context naming a tenant or group that no longer exists falls back to
 * "all" so lists never filter on a dangling id.
 */
export async function refreshTenantContext(): Promise<void> {
	const result = await fetch_tenant_context()
	if (Result.isError(result)) {
		return
	}
	const { tenants, groups } = result.value
	setChoices(result.value)
	const current = selected()
	const exists =
		current.kind === 'all' ||
		(current.kind === 'group'
			? groups.some((g) => g.id === current.id)
			: tenants.some((row) => row.id === current.id))
	if (!exists) {
		setTenantContext(ALL)
	}
}

/**
 * List-query filters for a page. An explicit per-page tenant filter (e.g.
 * `?tenant=` from a "view all" link) wins over the context.
 */
export function tenantContextFilters(pageTenant?: number): TenantContextFilters {
	if (pageTenant !== undefined) {
		return { tenant: pageTenant }
	}
	const ctx = tenantContext()
	if (ctx.kind === 'tenant') {
		return { tenant: ctx.id }
	}
	if (ctx.kind === 'group') {
		return { tenant_group: ctx.id }
	}
	return {}
}

/** Tenant group id of the context, if a group is selected. */
export function contextGroupId(): number | undefined {
	const ctx = tenantContext()
	return ctx.kind === 'group' ? ctx.id : undefined
}

/** Tenant to prefill on create forms: only when a single tenant is selected. */
export function contextTenantId(): number | null {
	const ctx = tenantContext()
	return ctx.kind === 'tenant' ? ctx.id : null
}

/**
 * Target of the dashboard nav entry and the top bar title: the detail page
 * of the user's only tenant or of the single context tenant, else the
 * tenant list.
 */
export function homePath(): string {
	const id = newObjectTenantId()
	return id === null ? '/tenants' : `/tenants/${id}`
}

/**
 * Tenant of objects created on add forms, which have no tenant select: the
 * user's only tenant or the single context tenant; null otherwise.
 */
export function newObjectTenantId(): number | null {
	return sessionTenantId() ?? contextTenantId()
}

/** Rows owned by `tenant` (null: all rows). */
export function rowsOfTenant<T extends { tenant_id: number | null }>(
	rows: T[],
	tenant: number | null,
): T[] {
	return tenant === null ? rows : rows.filter((row) => row.tenant_id === tenant)
}

/**
 * Site options of a new object's site picker: the sites of the global tenant
 * selection. Load `sites` with `{ tenant: newObjectTenantId() }`: list
 * requests return one page, so filtering all tenants' sites here would drop
 * sites past it. When that selection drops the picked site, `setSite` resets it;
 * when it leaves a single site and none is picked, `setSite` prefills that one.
 */
export function useNewObjectSites<T extends { id: number; tenant_id: number | null }>(
	sites: Accessor<T[] | undefined>,
	siteId: Accessor<string>,
	setSite: (value: string) => void,
): Accessor<T[]> {
	const siteOptions = createMemo(() => rowsOfTenant(sites() ?? [], newObjectTenantId()))
	createEffect(() => {
		const id = parseId(siteId())
		if (id !== null && sites() !== undefined && !siteOptions().some((row) => row.id === id)) {
			setSite('')
		}
	})
	// Tracks only the options, so clearing the prefilled site keeps it cleared.
	createEffect(
		on(siteOptions, (options) => {
			if (options.length === 1 && untrack(siteId) === '') {
				setSite(String(options[0].id))
			}
		}),
	)
	return siteOptions
}
