import { IconFilter } from '@tabler/icons-solidjs'
import { DEVICE_STATUSES } from 'shared/src/schemas'
import { createMemo, createSignal, createUniqueId, type JSX, Show } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { fetch_device_roles } from '../../api/device_roles'
import { fetch_all_device_types } from '../../api/templates'
import { fetch_sites } from '../../api/tenancy'
import { InlineError } from '../../components/feedback'
import { CheckboxField, SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { deviceStatusLabel } from '../../i18n/labels'
import { createRows, createRowsFor } from '../../lib/resource'
import { useTypeOptions } from '../device_types/options'
import { deviceRoleOptions } from '../device-roles/options'
import type { PickerSelection } from './device_search'

interface FilterProps {
	tenant: number | null | undefined
	selection: PickerSelection
	onFilter: (selection: PickerSelection) => void
}

export function PickerToolbar(props: FilterProps & { children: JSX.Element }): JSX.Element {
	const [open, setOpen] = createSignal(false)
	const count = (): number => Object.values(props.selection).filter(Boolean).length
	return (
		<>
			<div class="device-picker-toolbar">
				{props.children}
				<button type="button" aria-expanded={open()} onClick={() => setOpen(!open())}>
					<IconLabel icon={IconFilter}>{t('table.filters')}</IconLabel>
					<Show when={count() > 0}>
						{' '}
						<span class="badge">{count()}</span>
					</Show>
				</button>
				<Show when={count() > 0}>
					<button type="button" onClick={() => props.onFilter({})}>
						{t('table.reset')}
					</button>
				</Show>
			</div>
			<Show when={open()}>
				<PickerFields {...props} />
			</Show>
		</>
	)
}

/** The catalog lookups only run when the user expands the filters. */
function PickerFields(props: FilterProps): JSX.Element {
	const id = createUniqueId()
	const [error, setError] = createSignal<string | null>(null)
	const [roles] = createRows(() => fetch_all_pages(fetch_device_roles), setError)
	const [sites] = createRowsFor(
		() => ({ tenant: props.tenant ?? undefined }),
		(filters: { tenant?: number }) =>
			fetch_all_pages((page) => fetch_sites({ ...page, ...filters })),
		setError,
	)
	const types = useTypeOptions(fetch_all_device_types, setError, (type) => type.part_number ?? '')
	const mountable = (): boolean => props.selection.mountable === true
	const typeOptions = createMemo(() => {
		const options = types.options()
		if (!mountable()) {
			return options
		}
		const mounted = new Set(
			(types.types() ?? []).filter((type) => type.u_height > 0).map((type) => type.id),
		)
		return options.filter((option) => mounted.has(Number(option.value)))
	})
	function update(change: PickerSelection): void {
		props.onFilter({ ...props.selection, ...change })
	}
	return (
		<>
			<div class="device-picker-fields">
				<SelectField
					id={`${id}-role`}
					label={tp('entity.deviceRole', 1)}
					value={String(props.selection.role?.[0] ?? '')}
					options={deviceRoleOptions(roles() ?? [])}
					emptyLabel={t('table.any')}
					onChange={(value: string) =>
						update({ role: value ? [Number(value)] : undefined })
					}
				/>
				<SelectField
					id={`${id}-type`}
					label={tp('entity.deviceType', 1)}
					value={String(props.selection.device_type ?? '')}
					options={typeOptions()}
					emptyLabel={t('table.any')}
					onChange={(value: string) =>
						update({ device_type: Number(value) || undefined })
					}
				/>
				<SelectField
					id={`${id}-site`}
					label={tp('entity.site', 1)}
					value={String(props.selection.site ?? '')}
					options={(sites() ?? []).map((site) => ({ value: site.id, label: site.name }))}
					emptyLabel={t('table.any')}
					onChange={(value: string) => update({ site: Number(value) || undefined })}
				/>
				<SelectField
					id={`${id}-status`}
					label={t('common.status')}
					value={props.selection.status?.[0] ?? ''}
					options={DEVICE_STATUSES.map((status) => ({
						value: status,
						label: deviceStatusLabel(status),
					}))}
					emptyLabel={t('table.any')}
					onChange={(value: string) =>
						update({
							status: value
								? DEVICE_STATUSES.filter((status) => status === value)
								: undefined,
						})
					}
				/>
				<CheckboxField
					id={`${id}-mountable`}
					label={t('device.mountableOnly')}
					checked={mountable()}
					onChange={(checked: boolean) => {
						const selected = types
							.types()
							?.find((type) => type.id === props.selection.device_type)
						update({
							mountable: checked || undefined,
							device_type:
								checked && selected?.u_height === 0
									? undefined
									: props.selection.device_type,
						})
					}}
				/>
			</div>
			<InlineError message={error()} alert />
		</>
	)
}
