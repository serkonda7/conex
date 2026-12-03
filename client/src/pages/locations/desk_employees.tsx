import { type JSX, Show } from 'solid-js'
import type { LocationType } from '../../api/tenancy'
import { MultiSelectField } from '../../components/form'
import { t } from '../../i18n'
import type { ErrorSink } from '../../lib/resource'
import { createEmployeeOptions } from '../devices/employee_assignment'

/**
 * The ids to save as the employees of a location; none for other types, so
 * the server refuses to drop a desk that still has employees.
 */
export function deskEmployeeIds(
	values: readonly string[],
	type: LocationType,
): number[] | undefined {
	return type === 'desk' ? values.map(Number) : undefined
}

/** Employees sitting at a desk: contacts of the location's tenant; shown for desks only. */
export function DeskEmployeesField(props: {
	id: string
	type: LocationType
	tenantId: number | null
	values: string[]
	onChange: (values: string[]) => void
	onError: ErrorSink
}): JSX.Element {
	const employees = createEmployeeOptions(
		() => (props.type === 'desk' ? props.tenantId : null),
		() => props.values.map(Number),
		props.onError,
	)
	return (
		<Show when={props.type === 'desk'}>
			<MultiSelectField
				id={props.id}
				label={t('location.employees')}
				values={props.values}
				onChange={props.onChange}
				options={employees.options()}
				disabled={props.tenantId === null || employees.loading()}
			/>
		</Show>
	)
}
