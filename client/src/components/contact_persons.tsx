import type { EmployeeContactRoleJson, TenantContactPersonJson } from 'server/src/db/contacts'
import { extensionNumber, normalizePhone } from 'shared/src/phone'
import type { TenantContact, TenantContactJson } from 'shared/src/types'
import { For, type JSX, Show } from 'solid-js'
import { type ContactRoleRow, fetch_all_contact_roles } from '../api/contact_roles'
import { t, tp } from '../i18n'
import type { ErrorSink } from '../lib/resource'
import { createRows } from '../lib/resource'
import { createEmployeeOptions } from '../pages/devices/employee_assignment'
import { EmailLink } from '../pages/employees/list'
import { ContactListField } from './contacts'
import { CopyValue } from './copy_value'
import { type FormOption, Hint } from './form'

// ---------------------------------------------------------------------------
// Contact persons of a tenant: employees of the tenant with an optional role,
// in display order (first = primary).
// ---------------------------------------------------------------------------

/** Contact person row being edited: select values, `''` for none. */
export interface ContactPersonRow {
	employee_id: string
	contact_role_id: string
}

const blankRow = (): ContactPersonRow => ({ employee_id: '', contact_role_id: '' })

/** Rows of the stored contact persons, or one blank row without any. */
export function contactPersonRows(contacts: readonly TenantContactJson[]): ContactPersonRow[] {
	return contacts.length === 0
		? [blankRow()]
		: contacts.map((c) => ({
				employee_id: String(c.employee_id),
				contact_role_id: c.contact_role_id === null ? '' : String(c.contact_role_id),
			}))
}

/** Payload of edited rows: rows without an employee are dropped. */
export function contactsOf(rows: readonly ContactPersonRow[]): TenantContact[] {
	return rows
		.filter((r) => r.employee_id !== '')
		.map((r) => ({
			employee_id: Number(r.employee_id),
			contact_role_id: r.contact_role_id === '' ? null : Number(r.contact_role_id),
		}))
}

/** Native `<select>` of a contact person row; `options` carry string values. */
function PersonSelect(props: {
	id?: string
	label: string
	value: string
	emptyLabel: string
	options: { value: string; label: string }[]
	onChange: (value: string) => void
}): JSX.Element {
	return (
		<select
			id={props.id}
			class="contact-grow"
			aria-label={props.label}
			onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
				props.onChange(e.currentTarget.value)
			}
		>
			<option value="" selected={props.value === ''}>
				{props.emptyLabel}
			</option>
			<For each={props.options}>
				{(o: { value: string; label: string }): JSX.Element => (
					<option value={o.value} selected={o.value === props.value}>
						{o.label}
					</option>
				)}
			</For>
		</select>
	)
}

/** Editable contact persons of tenant `tenantId`: only its employees can be picked. */
export function ContactPersonsField(props: {
	id: string
	tenantId: number
	rows: ContactPersonRow[]
	onChange: (rows: ContactPersonRow[]) => void
	onError: ErrorSink
}): JSX.Element {
	const employees = createEmployeeOptions(
		() => props.tenantId,
		() => props.rows.flatMap((r) => (r.employee_id === '' ? [] : [Number(r.employee_id)])),
		props.onError,
	)
	const [roles] = createRows(fetch_all_contact_roles, props.onError)
	const employeeOptions = (): { value: string; label: string }[] =>
		employees.options().map((o: FormOption) => ({
			value: String(o.value),
			label: o.detail ? `${o.label} (${o.detail})` : o.label,
		}))
	const roleOptions = (): { value: string; label: string }[] =>
		(roles() ?? []).map((r: ContactRoleRow) => ({ value: String(r.id), label: r.name }))
	return (
		<ContactListField
			id={props.id}
			label={t('tenant.contacts')}
			addLabel={t('tenant.addContact')}
			rows={props.rows}
			onChange={props.onChange}
			blank={blankRow}
			hint={<Hint>{t('tenant.contactsHint')}</Hint>}
			row={(
				entry: () => ContactPersonRow,
				update: (patch: Partial<ContactPersonRow>) => void,
				index: number,
			): JSX.Element => (
				<>
					<PersonSelect
						id={`${props.id}-${index}`}
						label={tp('entity.employee', 1)}
						value={entry().employee_id}
						emptyLabel={t('tenant.pickContact')}
						options={employeeOptions()}
						onChange={(employee_id: string) => update({ employee_id })}
					/>
					<PersonSelect
						label={tp('entity.contactRole', 1)}
						value={entry().contact_role_id}
						emptyLabel={t('tenant.noContactRole')}
						options={roleOptions()}
						onChange={(contact_role_id: string) => update({ contact_role_id })}
					/>
				</>
			)}
		/>
	)
}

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
 * Contact persons, one per line: name, role (or inactive), primary mail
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
							[
								contact.contact_role_name,
								contact.active ? null : t('employee.inactive'),
							]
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

/** Where an employee is a contact person: tenant links with the role. */
export function ContactRoleLinks(props: {
	roles: readonly EmployeeContactRoleJson[]
}): JSX.Element {
	return (
		<Show when={props.roles.length > 0} fallback="—">
			<ul class="contact-persons">
				<For each={props.roles}>
					{(role: EmployeeContactRoleJson): JSX.Element => (
						<li>
							<a href={`/tenants/${role.tenant_id}`}>{role.tenant_name}</a>
							<Show when={role.contact_role_name}>
								<span class="text-muted">{role.contact_role_name}</span>
							</Show>
						</li>
					)}
				</For>
			</ul>
		</Show>
	)
}
