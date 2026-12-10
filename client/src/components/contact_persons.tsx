import type { EmployeeContactTenantJson, TenantContactPersonJson } from 'server/src/db/contacts'
import { extensionNumber, normalizePhone } from 'shared/src/phone'
import { For, type JSX, Show } from 'solid-js'
import { t } from '../i18n'
import { EmailLink } from '../pages/employees/list'
import { CopyValue } from './copy_value'
import { CheckboxField, MultiSelectField, row_options } from './form'

// ---------------------------------------------------------------------------
// Contact tenants of an employee: tenants of the employee it is a contact
// person of. Its title says what for.
// ---------------------------------------------------------------------------

/**
 * Editable contact tenants of an employee in its `tenants`: a checkbox with a
 * single tenant, a tenant multi-select with more.
 */
export function EmployeeContactsField(props: {
	id: string
	tenants: readonly { id: number; name: string }[]
	values: readonly number[]
	onChange: (values: number[]) => void
	disabled?: boolean
}): JSX.Element {
	return (
		<Show
			when={props.tenants.length === 1 ? props.tenants[0] : undefined}
			fallback={
				<MultiSelectField
					id={props.id}
					label={t('employee.contactFor')}
					values={props.values.map(String)}
					onChange={(values: string[]) => props.onChange(values.map(Number))}
					options={row_options(props.tenants)}
					disabled={props.disabled}
				/>
			}
		>
			{(only: () => { id: number }): JSX.Element => (
				<CheckboxField
					id={props.id}
					label={t('employee.contactPerson')}
					checked={props.values.includes(only().id)}
					onChange={(checked: boolean) =>
						props.onChange(
							checked
								? [...props.values, only().id]
								: props.values.filter((id) => id !== only().id),
						)
					}
					disabled={props.disabled}
				/>
			)}
		</Show>
	)
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

/** Number to call a contact person on: its first phone; extensions dial via `mainNumber`. */
function contactPhone(
	contact: TenantContactPersonJson,
	mainNumber: string | null,
): { number: string; dial: string | null } | null {
	const phone = contact.phones[0]
	if (phone === undefined) {
		return null
	}
	return {
		number: phone.number,
		dial:
			phone.type === 'extension'
				? extensionNumber(phone.number, mainNumber)
				: normalizePhone(phone.number),
	}
}

/**
 * Contact persons, one per line: name, title (or inactive), primary mail
 * address and first phone number. Extensions dial via `mainNumber`.
 */
export function ContactPersonList(props: {
	contacts: readonly TenantContactPersonJson[]
	mainNumber: string | null
}): JSX.Element {
	return (
		<Show when={props.contacts.length > 0} fallback="—">
			<ul class="contact-persons">
				<For each={props.contacts}>
					{(contact: TenantContactPersonJson): JSX.Element => {
						const note = (): string =>
							[contact.title, contact.active ? null : t('employee.inactive')]
								.filter(Boolean)
								.join(' · ')
						const phone = (): { number: string; dial: string | null } | null =>
							contactPhone(contact, props.mainNumber)
						return (
							<li>
								<a href={`/employees/${contact.employee_id}`}>
									{contact.employee_name}
								</a>
								<Show when={note()}>
									<span class="text-muted">{note()}</span>
								</Show>
								<Show when={contact.emails[0]}>
									{(email: () => { address: string }): JSX.Element => (
										<EmailLink email={email().address} />
									)}
								</Show>
								<Show when={phone()}>
									{(p: () => { number: string; dial: string | null }) => (
										<Show when={p().dial} fallback={p().number}>
											{(dial: () => string): JSX.Element => (
												<CopyValue value={p().number}>
													<a href={`tel:${dial()}`}>{p().number}</a>
												</CopyValue>
											)}
										</Show>
									)}
								</Show>
							</li>
						)
					}}
				</For>
			</ul>
		</Show>
	)
}

/**
 * Tenants of an employee, one per line, each marked where the employee is
 * its contact person.
 */
export function EmployeeTenantList(props: {
	tenants: readonly { id: number; name: string }[]
	contactTenants: readonly EmployeeContactTenantJson[]
}): JSX.Element {
	const isContact = (id: number): boolean =>
		props.contactTenants.some((contact) => contact.tenant_id === id)
	return (
		<Show when={props.tenants.length > 0} fallback="—">
			<ul class="contact-persons">
				<For each={props.tenants}>
					{(tenant: { id: number; name: string }): JSX.Element => (
						<li>
							<a href={`/tenants/${tenant.id}`}>{tenant.name}</a>
							<Show when={isContact(tenant.id)}>
								<span class="text-muted">{t('employee.contactPerson')}</span>
							</Show>
						</li>
					)}
				</For>
			</ul>
		</Show>
	)
}
