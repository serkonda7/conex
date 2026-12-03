import { Result } from 'better-result'
import type { DeviceRoleAssignment } from 'shared/src/schemas'
import { createMemo, For, type JSX, Show } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import type { EmployeeRef } from '../../api/devices'
import { type EmployeeRow, fetch_all_employees, fetch_employee } from '../../api/employees'
import { fetch_rack } from '../../api/racks'
import { fetch_location_employees, fetch_locations } from '../../api/tenancy'
import {
	Field,
	type FormOption,
	MultiSelectField,
	row_options,
	SelectField,
} from '../../components/form'
import { t } from '../../i18n'
import { createRecord, createRowsFor, type ErrorSink } from '../../lib/resource'
import { placementIds } from './placement'

/** Active employees of `tenant`: the ones offered for a new assignment. */
const load_active = (tenant: number): Promise<Result<EmployeeRow[], Error>> =>
	fetch_all_employees({ tenant, active: 'true' })

/** The employees with `ids`, e.g. inactive ones that are still assigned. */
async function load_by_ids(ids: number[]): Promise<Result<EmployeeRow[], Error>> {
	const results = await Promise.all(ids.map((id) => fetch_employee(id)))
	return Result.all(results)
}

/**
 * Options of an employee assignment: the tenant's active employees, plus
 * the assigned ones among `selected` that are inactive, marked as such, so
 * saving the form keeps them.
 */
export function createEmployeeOptions(
	tenantId: () => number | null,
	selected: () => number[],
	onError: ErrorSink,
): { options: () => FormOption[]; loading: () => boolean } {
	const [active] = createRowsFor(tenantId, load_active, onError)
	const missing = createMemo((): number[] | null => {
		if (active.loading) {
			return null
		}
		const known = new Set((active() ?? []).map((row) => row.id))
		const ids = selected().filter((id) => !known.has(id))
		return ids.length === 0 ? null : ids
	})
	const [inactive] = createRowsFor(missing, load_by_ids, onError)
	const options = (): FormOption[] => {
		const tenant = tenantId()
		if (tenant === null) {
			return []
		}
		const member = (row: EmployeeRow): boolean => row.tenant_ids.includes(tenant)
		return [
			...row_options((active() ?? []).filter(member)),
			...(inactive() ?? [])
				.filter((row) => member(row) && selected().includes(row.id))
				.map((row) => ({ value: row.id, label: row.name, detail: t('employee.inactive') })),
		]
	}
	return { options, loading: () => active.loading }
}

/** Only contacts of the VM's tenant can be assigned. */
export function EmployeeAssignmentField(props: {
	id: string
	tenantId: number | null
	value: string
	onChange: (value: string) => void
	onError: ErrorSink
	emptyLabel?: string
}): JSX.Element {
	const employees = createEmployeeOptions(
		() => props.tenantId,
		() => (props.value === '' ? [] : [Number(props.value)]),
		props.onError,
	)
	return (
		<SelectField
			id={props.id}
			label={t('device.assignedEmployee')}
			value={props.value}
			onChange={props.onChange}
			options={employees.options()}
			emptyLabel={props.emptyLabel ?? t('device.noEmployee')}
			disabled={props.tenantId === null || employees.loading()}
		/>
	)
}

/** Employees of a device: any number of contacts of the device's tenant. */
export function DeviceEmployeesField(props: {
	id: string
	tenantId: number | null
	values: string[]
	onChange: (values: string[]) => void
	onError: ErrorSink
}): JSX.Element {
	const employees = createEmployeeOptions(
		() => props.tenantId,
		() => props.values.map(Number),
		props.onError,
	)
	return (
		<MultiSelectField
			id={props.id}
			label={t('device.assignedEmployees')}
			values={props.values}
			onChange={props.onChange}
			options={employees.options()}
			disabled={props.tenantId === null || employees.loading()}
		/>
	)
}

/** Comma-separated links to `employees`, or a dash without any. */
export function EmployeeLinks(props: { employees: readonly EmployeeRef[] }): JSX.Element {
	return (
		<Show when={props.employees.length > 0} fallback="—">
			<For each={props.employees}>
				{(employee: EmployeeRef, i: () => number): JSX.Element => (
					<>
						{i() > 0 ? ', ' : ''}
						<a href={`/employees/${employee.id}`}>{employee.name}</a>
					</>
				)}
			</For>
		</Show>
	)
}

/**
 * The desk a placement (`site:`/`location:`/`rack:` value) sits at, with its
 * employees, read-only: the location itself when it is a desk, else its
 * nearest ancestor that is one. Nothing shows without a desk.
 */
function DeskEmployeesNote(props: {
	placement: string
	tenantId: number | null
	onError: ErrorSink
}): JSX.Element {
	const rackId = (): number | null => placementIds(props.placement).rack_id
	const [rack] = createRecord(rackId, fetch_rack, props.onError)
	const locationId = (): number | null =>
		rackId() === null
			? placementIds(props.placement).location_id
			: (rack()?.location_id ?? null)
	const [locations] = createRowsFor(
		() => (locationId() === null ? null : { tenant: props.tenantId ?? undefined }),
		(filters: { tenant?: number }) =>
			fetch_all_pages((page) => fetch_locations({ ...filters, ...page })),
		props.onError,
	)
	const desk = createMemo(() => {
		const byId = new Map((locations() ?? []).map((row) => [row.id, row]))
		let next = byId.get(locationId() ?? 0)
		// The bound keeps a malformed response from looping forever.
		for (let depth = 0; next !== undefined && depth < 32; depth++) {
			if (next.type === 'desk') {
				return next
			}
			next = next.parent_id === null ? undefined : byId.get(next.parent_id)
		}
		return undefined
	})
	const [employees] = createRowsFor(() => desk()?.id, fetch_location_employees, props.onError)
	return (
		<Show when={desk()}>
			{(row: () => { id: number; name: string }) => (
				<Field label={t('device.viaDesk')}>
					<a href={`/locations/${row().id}`}>{row().name}</a>
					{': '}
					<EmployeeLinks employees={employees() ?? []} />
				</Field>
			)}
		</Show>
	)
}

/**
 * Assignment fields of a device form, shaped by the role's `assignment`
 * hint: `desk` shows the employees of the placement's desk above the direct
 * ones, `rack` hides the direct ones until the device has some. Never
 * restricts what can be saved.
 */
export function DeviceAssignmentFields(props: {
	id: string
	assignment: DeviceRoleAssignment | null | undefined
	placement: string
	tenantId: number | null
	values: string[]
	onChange: (values: string[]) => void
	onError: ErrorSink
}): JSX.Element {
	return (
		<>
			<Show when={props.assignment === 'desk'}>
				<DeskEmployeesNote
					placement={props.placement}
					tenantId={props.tenantId}
					onError={props.onError}
				/>
			</Show>
			<Show when={props.assignment !== 'rack' || props.values.length > 0}>
				<DeviceEmployeesField
					id={props.id}
					tenantId={props.tenantId}
					values={props.values}
					onChange={props.onChange}
					onError={props.onError}
				/>
			</Show>
		</>
	)
}
