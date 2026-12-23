/**
 * What a template document is about: the tenant, and the site and month its
 * data blocks need. Shared by the export dialog and the live preview.
 */
import { type DocumentTemplateNeeds, previousMonth } from 'shared/src/documents'
import { type Accessor, createEffect, createSignal, type JSX, Show } from 'solid-js'
import { fetch_sites, type SiteListItem } from '../api/tenancy'
import { t, tp } from '../i18n'
import { createRowsFor, type ErrorSink } from '../lib/resource'
import { contextTenantRows, newObjectTenantId } from '../lib/tenant_context'
import { Field, SelectField } from './form'

const fetch_tenant_sites = (tenant: number): ReturnType<typeof fetch_sites> =>
	fetch_sites({ tenant })

export interface DocumentTarget {
	needs: Accessor<DocumentTemplateNeeds>
	tenant: Accessor<number | null>
	/** Null when the tenant is given. */
	pickTenant: ((id: number | null) => void) | null
	sites: Accessor<SiteListItem[]>
	site: Accessor<string>
	/** Null when the site is given. */
	pickSite: ((id: string) => void) | null
	period: Accessor<string>
	setPeriod: (value: string) => void
	/** The tenant once everything needed is picked. */
	complete: Accessor<number | null>
	/** Site and month as options of the document. */
	options: Accessor<{ site?: string; period?: string }>
}

export function useDocumentTarget(opts: {
	needs: Accessor<DocumentTemplateNeeds>
	/** The documented tenant; picked without. */
	tenantId?: number
	/** The documented site; picked without. */
	siteId?: number
	/** Starts with the first of several sites. */
	firstSite?: boolean
	onError: ErrorSink
}): DocumentTarget {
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
		setSite((picked: string) =>
			ids.includes(picked)
				? picked
				: ids.length === 1 || opts.firstSite === true
					? (ids[0] ?? '')
					: '',
		)
	})
	const [period, setPeriod] = createSignal(previousMonth())
	return {
		needs: opts.needs,
		tenant,
		pickTenant: opts.tenantId === undefined ? setPickedTenant : null,
		sites,
		site,
		pickSite: opts.siteId === undefined ? setSite : null,
		period,
		setPeriod,
		complete: () => (opts.needs().site && site() === '' ? null : tenant()),
		options: () => ({
			...(opts.needs().site ? { site: site() } : {}),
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
