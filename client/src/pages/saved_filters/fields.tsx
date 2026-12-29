/**
 * The filters each list offers, for editing a saved filter outside its list.
 * Mirrors the `filters` of the list pages; a stored key missing here can
 * only be removed in the editor. Options span all tenants because saved
 * filters are shared.
 */
import { parseFilterTableSelect } from '@serkonda7/solid-components'
import { DEVICE_STATUSES } from 'shared/src/schemas'
import { type Accessor, createMemo, For, type JSX } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { fetch_device_roles } from '../../api/device_roles'
import { fetch_employees } from '../../api/employees'
import { fetch_racks } from '../../api/racks'
import { fetch_roles } from '../../api/roles'
import type { SavedFilterJson } from '../../api/saved_filters'
import { fetch_manufacturers, fetch_rack_types } from '../../api/templates'
import {
	fetch_locations,
	fetch_site_groups,
	fetch_sites,
	fetch_tenant_groups,
} from '../../api/tenancy'
import { type FormOption, Hint, MultiSelectField, TextField } from '../../components/form'
import { idOptions } from '../../components/list_page'
import { t, tp } from '../../i18n'
import {
	auditEventOptions,
	changeActionOptions,
	changeObjectOptions,
	deviceStatusLabel,
	deviceTypeEolOptions,
	deviceWarrantyOptions,
	formFactorOptions,
	locationTypeOptions,
	moduleOptions,
	yesNoOptions,
} from '../../i18n/labels'
import { createRows } from '../../lib/resource'
import { deviceRoleOptions } from '../device-roles/options'
import { locationOptions } from '../locations/options'

export type Values = SavedFilterJson['values']

interface FilterField {
	key: string
	label: string
	options: Accessor<FormOption[]>
	/** The list also offers "is not" (`!`-prefixed values). */
	exclude?: boolean
}

type OnError = (message: string | null) => void
type FieldsOf = (values: Accessor<Values>, onError: OnError) => FilterField[]

/** Loader of every row of a list, not just the first page. */
function allRows<T>(
	fetchPage: Parameters<typeof fetch_all_pages<T>>[0],
): () => ReturnType<typeof fetch_all_pages<T>> {
	return () => fetch_all_pages(fetchPage)
}

// Created once: the loader identifies the cached query.
const allDeviceRoles = allRows(fetch_device_roles)
const allEmployees = allRows(fetch_employees)
const allLocations = allRows(fetch_locations)
const allManufacturers = allRows(fetch_manufacturers)
const allRacks = allRows(fetch_racks)
const allRackTypes = allRows(fetch_rack_types)
const allRoles = allRows(fetch_roles)
const allSiteGroups = allRows(fetch_site_groups)
const allSites = allRows(fetch_sites)
const allTenantGroups = allRows(fetch_tenant_groups)

/** A filter value as list; blank text is no value. */
function listOf(value: Values[string] | undefined): string[] {
	return Array.isArray(value) ? value : value ? [value] : []
}

function siteField(onError: OnError): FilterField {
	const [sites] = createRows(allSites, onError)
	return { key: 'site', label: tp('entity.site', 1), options: () => idOptions(sites()) }
}

/** Locations of the chosen sites (all without one), plus the chosen locations. */
function locationField(values: Accessor<Values>, onError: OnError): FilterField {
	const [locations] = createRows(allLocations, onError)
	return {
		key: 'location',
		label: tp('entity.location', 1),
		options: () => {
			const sites = listOf(values().site)
			const chosen = listOf(values().location)
			return locationOptions(
				(locations() ?? []).filter(
					(l) =>
						sites.length === 0 ||
						sites.includes(String(l.site_id)) ||
						chosen.includes(String(l.id)),
				),
			)
		},
	}
}

function manufacturerField(onError: OnError): FilterField {
	const [manufacturers] = createRows(allManufacturers, onError)
	return {
		key: 'manufacturer',
		label: tp('entity.manufacturer', 1),
		options: () => idOptions(manufacturers()),
	}
}

function deviceRoleField(label: string, onError: OnError, exclude = false): FilterField {
	const [roles] = createRows(allDeviceRoles, onError)
	return { key: 'role', label, options: () => deviceRoleOptions(roles() ?? []), exclude }
}

function floorplanField(): FilterField {
	return { key: 'has_floorplan', label: tp('entity.floorplan', 1), options: yesNoOptions }
}

/** Fields by table key; lists without filters of their own are left out. */
const TABLE_FIELDS: Record<string, FieldsOf> = {
	'audit-log': (): FilterField[] => [
		{ key: 'event', label: t('audit.event'), options: auditEventOptions },
	],
	changelog: (): FilterField[] => [
		{ key: 'action', label: t('changelog.action'), options: changeActionOptions },
		{ key: 'object_type', label: t('common.type'), options: changeObjectOptions },
	],
	'device-roles': (): FilterField[] => [
		{ key: 'can_host_vms', label: t('deviceRole.canHostVms'), options: yesNoOptions },
	],
	'device-types': (_values: Accessor<Values>, onError: OnError): FilterField[] => [
		manufacturerField(onError),
		deviceRoleField(t('deviceType.defaultRole'), onError),
		{ key: 'full_depth', label: t('common.fullDepth'), options: yesNoOptions },
		{ key: 'eol', label: t('deviceType.eolDate'), options: deviceTypeEolOptions },
	],
	devices: (_values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [employees] = createRows(allEmployees, onError)
		const [racks] = createRows(allRacks, onError)
		return [
			{
				key: 'kind',
				label: t('vm.kind'),
				options: () => [
					{ value: 'device', label: t('entity.device.other') },
					{ value: 'vm', label: t('entity.virtualMachine.other') },
				],
			},
			{
				key: 'status',
				label: t('common.status'),
				options: () =>
					DEVICE_STATUSES.map((value) => ({ value, label: deviceStatusLabel(value) })),
			},
			{
				key: 'employee',
				label: t('device.assignedEmployee'),
				options: () => idOptions(employees()),
			},
			{ key: 'rack', label: tp('entity.rack', 1), options: () => idOptions(racks()) },
			deviceRoleField(tp('entity.deviceRole', 1), onError, true),
			{ key: 'past_eol', label: t('manufacturer.pastEol'), options: yesNoOptions },
			{ key: 'warranty', label: t('device.warranty'), options: deviceWarrantyOptions },
			{ key: 'module', label: t('module.filter'), options: moduleOptions },
		]
	},
	employees: (): FilterField[] => [
		{
			key: 'active',
			label: t('common.status'),
			options: () => [
				{ value: 'true', label: t('employee.active') },
				{ value: 'false', label: t('employee.inactive') },
			],
		},
	],
	locations: (_values: Accessor<Values>, onError: OnError): FilterField[] => [
		{ key: 'type', label: t('common.type'), options: locationTypeOptions },
		siteField(onError),
		floorplanField(),
	],
	outlets: (values: Accessor<Values>, onError: OnError): FilterField[] => [
		siteField(onError),
		locationField(values, onError),
		{ key: 'connected', label: t('outlet.cabled'), options: yesNoOptions },
	],
	'rack-types': (_values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [rackTypes] = createRows(allRackTypes, onError)
		return [
			manufacturerField(onError),
			{ key: 'form_factor', label: t('rackType.formFactor'), options: formFactorOptions },
			{
				key: 'height',
				label: t('common.heightU'),
				options: () =>
					[...new Set((rackTypes() ?? []).map((type) => type.u_height))]
						.sort((a, b) => a - b)
						.map((u) => ({ value: u, label: String(u) })),
			},
		]
	},
	racks: (values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [rackTypes] = createRows(allRackTypes, onError)
		return [
			siteField(onError),
			locationField(values, onError),
			{
				key: 'rack_type',
				label: tp('entity.rackType', 1),
				options: () =>
					(rackTypes() ?? []).map((type) => ({ value: type.id, label: type.model })),
			},
		]
	},
	sites: (_values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [groups] = createRows(allSiteGroups, onError)
		return [
			{
				key: 'group',
				label: tp('entity.siteGroup', 1),
				options: () => idOptions(groups()),
			},
			floorplanField(),
		]
	},
	tenants: (_values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [groups] = createRows(allTenantGroups, onError)
		return [
			{
				key: 'group',
				label: tp('entity.tenantGroup', 1),
				options: () => idOptions(groups()),
			},
		]
	},
	users: (_values: Accessor<Values>, onError: OnError): FilterField[] => {
		const [roles] = createRows(allRoles, onError)
		return [{ key: 'role', label: t('entity.role.one'), options: () => idOptions(roles()) }]
	},
	'wireless-networks': (_values: Accessor<Values>, onError: OnError): FilterField[] => [
		siteField(onError),
	],
}

/**
 * `options` plus the chosen values they lack (e.g. a deleted site), so every
 * chip stays readable and removable. Without any options (loading or failed)
 * nothing is marked as unavailable.
 */
function withChosen(options: FormOption[], chosen: readonly string[]): FormOption[] {
	const known = new Set(options.map((o) => String(o.value)))
	const missing = chosen.filter((value) => !known.has(value))
	return [
		...options,
		...missing.map((value) => ({
			value,
			label: options.length > 0 ? t('savedFilter.valueUnavailable', { value }) : value,
		})),
	]
}

/**
 * Quick search and one picker per filter of `table`, then the stored
 * parameters the list does not know, which can only be removed.
 */
export function FilterValueFields(props: {
	table: string
	values: Values
	onChange: (values: Values) => void
	onError: OnError
}): JSX.Element {
	const fields = TABLE_FIELDS[props.table]?.(() => props.values, props.onError) ?? []
	const known = new Set(['q', ...fields.map((field) => field.key)])
	// Fixed at open, so a field emptied by mistake can be refilled.
	const unknown = Object.entries(props.values)
		.filter(([key, value]) => !known.has(key) && listOf(value).length > 0)
		.map(([key, value]) => ({ key, stored: listOf(value) }))

	/** Sets one filter; an empty one is dropped. */
	function set(key: string, value: string | string[]): void {
		const { [key]: _previous, ...rest } = props.values
		props.onChange(value.length > 0 ? { ...rest, [key]: value } : rest)
	}

	return (
		<>
			<TextField
				id="saved-filter-q"
				label={t('common.quickSearch')}
				maxLength={500}
				value={listOf(props.values.q).join(' ')}
				onInput={(value: string): void => set('q', value)}
			/>
			<For each={fields}>
				{(field: FilterField): JSX.Element => {
					const chosen = createMemo(() => {
						const all = listOf(props.values[field.key])
						return field.exclude
							? parseFilterTableSelect(all)
							: { include: all, exclude: [] }
					})
					const change = (include: string[], exclude: string[]): void =>
						set(field.key, [...include, ...exclude.map((value) => `!${value}`)])
					return (
						<>
							<MultiSelectField
								id={`saved-filter-${field.key}`}
								label={field.label}
								values={chosen().include}
								options={withChosen(field.options(), chosen().include)}
								onChange={(next: string[]): void => change(next, chosen().exclude)}
							/>
							{field.exclude && (
								<MultiSelectField
									id={`saved-filter-${field.key}-not`}
									label={t('savedFilter.isNot', { label: field.label })}
									values={chosen().exclude}
									options={withChosen(field.options(), chosen().exclude)}
									onChange={(next: string[]): void =>
										change(chosen().include, next)
									}
								/>
							)}
						</>
					)
				}}
			</For>
			<For each={unknown}>
				{({ key, stored }: { key: string; stored: string[] }): JSX.Element => (
					<MultiSelectField
						id={`saved-filter-${key}`}
						label={key}
						values={listOf(props.values[key])}
						options={stored.map((value) => ({ value, label: value }))}
						onChange={(next: string[]): void => set(key, next)}
						hint={<Hint>{t('savedFilter.unknownParameter')}</Hint>}
					/>
				)}
			</For>
		</>
	)
}
