/**
 * What a template document is about: the tenant, and the site, object (rack,
 * room or patch panel) and month its data blocks need. Shared by the export dialog and the live preview.
 */
import { Result } from 'better-result'
import {
	type DocumentObjectKind,
	type DocumentTemplateNeeds,
	previousMonth,
} from 'shared/src/documents'
import { type Accessor, createEffect, createSignal, type JSX, Show } from 'solid-js'
import { fetch_all_pages } from '../api/client'
import { fetch_device_roles } from '../api/device_roles'
import { fetch_devices } from '../api/devices'
import { fetch_racks } from '../api/racks'
import { fetch_locations, fetch_sites, type SiteListItem } from '../api/tenancy'
import { type MessageKey, t, tp } from '../i18n'
import { createRowsFor, type ErrorSink } from '../lib/resource'
import { contextTenantRows, newObjectTenantId } from '../lib/tenant_context'
import { Field, SelectField } from './form'

const fetch_tenant_sites = (tenant: number): ReturnType<typeof fetch_sites> =>
	fetch_sites({ tenant })

export const OBJECT_KIND_LABELS: Record<DocumentObjectKind, MessageKey> = {
	rack: 'docTemplate.object.rack',
	room: 'docTemplate.object.room',
	panel: 'docTemplate.object.panel',
}

interface TargetObject {
	id: number
	name: string
	site_id: number | null
}

async function fetch_patch_panels(tenant: number): Promise<Result<TargetObject[], Error>> {
	const roles = await fetch_all_pages((page) => fetch_device_roles(page))
	if (Result.isError(roles)) {
		return roles
	}
	const role = roles.value.filter((row) => row.key === 'patch-panel').map((row) => row.id)
	return role.length === 0
		? Result.ok([])
		: await fetch_all_pages((page) => fetch_devices({ tenant, role, ...page }))
}

const FETCH_OBJECTS: Record<
	DocumentObjectKind,
	(tenant: number) => Promise<Result<TargetObject[], Error>>
> = {
	rack: (tenant: number) => fetch_all_pages((page) => fetch_racks({ tenant, ...page })),
	room: (tenant: number) =>
		fetch_all_pages((page) => fetch_locations({ tenant, type: ['room'], ...page })),
	panel: fetch_patch_panels,
}

/** The tenant's objects of a kind, named `Site / Object` when it has several sites. */
async function fetch_target_objects({
	kind,
	tenant,
}: {
	kind: DocumentObjectKind
	tenant: number
}): Promise<Result<TargetObject[], Error>> {
	const [objects, sites] = await Promise.all([
		FETCH_OBJECTS[kind](tenant),
		fetch_tenant_sites(tenant),
	])
	if (Result.isError(objects)) {
		return objects
	}
	if (Result.isError(sites)) {
		return sites
	}
	const names = new Map(sites.value.items.map((site) => [site.id, site.name]))
	return Result.ok(
		objects.value
			.map(({ id, name, site_id }) => {
				const site = names.size > 1 && site_id !== null ? names.get(site_id) : undefined
				return { id, site_id, name: site === undefined ? name : `${site} / ${name}` }
			})
			.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
	)
}

export interface DocumentTarget {
	needs: Accessor<DocumentTemplateNeeds>
	tenant: Accessor<number | null>
	/** Null when the tenant is given. */
	pickTenant: ((id: number | null) => void) | null
	sites: Accessor<SiteListItem[]>
	site: Accessor<string>
	/** Null when the site is given. */
	pickSite: ((id: string) => void) | null
	objects: Accessor<TargetObject[]>
	object: Accessor<string>
	/** Null when the object is given. */
	pickObject: ((id: string) => void) | null
	period: Accessor<string>
	setPeriod: (value: string) => void
	/** The tenant once everything needed is picked. */
	complete: Accessor<number | null>
	/** Site, object and month as options of the document. */
	options: Accessor<{ site?: string; object?: string; period?: string }>
}

export function useDocumentTarget(opts: {
	needs: Accessor<DocumentTemplateNeeds>
	/** The documented tenant; picked without. */
	tenantId?: number
	/** The documented site; picked without. */
	siteId?: number
	/** The documented rack, room or patch panel; picked without. */
	objectId?: number
	/** Starts with the first of several sites or objects. */
	first?: boolean
	onError: ErrorSink
}): DocumentTarget {
	const keepPicked = (ids: string[], picked: string): string =>
		ids.includes(picked)
			? picked
			: ids.length === 1 || opts.first === true
				? (ids[0] ?? '')
				: ''
	const [pickedTenant, setPickedTenant] = createSignal(newObjectTenantId())
	const tenant = (): number | null => opts.tenantId ?? pickedTenant()
	const [rows] = createRowsFor(
		() => (opts.needs().site && opts.siteId === undefined ? tenant() : null),
		fetch_tenant_sites,
		opts.onError,
	)
	const sites = (): SiteListItem[] => rows() ?? []
	const [site, setSite] = createSignal(opts.siteId === undefined ? '' : String(opts.siteId))
	createEffect(() => {
		if (opts.siteId !== undefined) {
			return
		}
		// Another tenant has other sites; the only one needs no picking.
		const ids = tenant() === null ? [] : sites().map((row) => String(row.id))
		setSite((picked: string) => keepPicked(ids, picked))
	})
	const [objectRows] = createRowsFor(
		() => {
			const kind = opts.needs().object
			const id = tenant()
			return kind !== null && id !== null && opts.objectId === undefined
				? { kind, tenant: id }
				: null
		},
		fetch_target_objects,
		opts.onError,
	)
	const objects = (): TargetObject[] => objectRows() ?? []
	const [object, setObject] = createSignal(
		opts.objectId === undefined ? '' : String(opts.objectId),
	)
	createEffect(() => {
		if (opts.objectId === undefined) {
			const ids =
				tenant() === null || opts.needs().object === null
					? []
					: objects().map((row) => String(row.id))
			setObject((picked: string) => keepPicked(ids, picked))
		}
	})
	const [period, setPeriod] = createSignal(previousMonth())
	return {
		needs: opts.needs,
		tenant,
		pickTenant: opts.tenantId === undefined ? setPickedTenant : null,
		sites,
		site,
		pickSite: opts.siteId === undefined ? setSite : null,
		objects,
		object,
		pickObject: opts.objectId === undefined ? setObject : null,
		period,
		setPeriod,
		complete: () =>
			(opts.needs().site && site() === '') ||
			(opts.needs().object !== null && object() === '')
				? null
				: tenant(),
		options: () => ({
			...(opts.needs().site ? { site: site() } : {}),
			...(opts.needs().object === null ? {} : { object: object() }),
			// A cleared field leaves the server's default.
			...(opts.needs().period && period() ? { period: period() } : {}),
		}),
	}
}

/** The fields for what is not given. */
export function DocumentTargetFields(props: {
	/** Prefix of the field ids. */
	id: string
	target: DocumentTarget
}): JSX.Element {
	return (
		<>
			<Show when={props.target.pickTenant}>
				{(pick: () => (id: number | null) => void) => (
					<SelectField
						id={`${props.id}-tenant`}
						label={tp('entity.tenant', 1)}
						value={props.target.tenant() === null ? '' : String(props.target.tenant())}
						onChange={(value: string) => pick()(value === '' ? null : Number(value))}
						required
						emptyLabel={t('docText.pickTenant')}
						options={contextTenantRows().map((row) => ({
							value: String(row.id),
							label: row.name,
						}))}
					/>
				)}
			</Show>
			<Show when={props.target.needs().site && props.target.pickSite}>
				{(pick: () => (id: string) => void) => (
					<SelectField
						id={`${props.id}-site`}
						label={tp('entity.site', 1)}
						value={props.target.site()}
						onChange={(value: string) => pick()(value)}
						required
						disabled={props.target.tenant() === null}
						emptyLabel={t('print.pickSite')}
						options={props.target.sites().map((row) => ({
							value: String(row.id),
							label: row.name,
						}))}
					/>
				)}
			</Show>
			<Show when={props.target.pickObject && props.target.needs().object}>
				{(kind: () => DocumentObjectKind) => (
					<SelectField
						id={`${props.id}-object`}
						label={t(OBJECT_KIND_LABELS[kind()])}
						value={props.target.object()}
						onChange={(value: string) => props.target.pickObject?.(value)}
						required
						disabled={props.target.tenant() === null}
						emptyLabel={t('common.selectPlaceholder')}
						options={props.target.objects().map((row: TargetObject) => ({
							value: String(row.id),
							label: row.name,
						}))}
					/>
				)}
			</Show>
			<Show when={props.target.needs().period}>
				<Field label={t('print.month')} for={`${props.id}-period`}>
					<input
						id={`${props.id}-period`}
						type="month"
						pattern="\d{4}-(0[1-9]|1[0-2])"
						placeholder="YYYY-MM"
						required
						value={props.target.period()}
						onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
							props.target.setPeriod(e.currentTarget.value)
						}
					/>
				</Field>
			</Show>
		</>
	)
}
