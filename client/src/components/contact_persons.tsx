import type { EmployeeContactRoleJson, TenantContactPersonJson } from 'server/src/db/contacts'
import { extensionNumber, normalizePhone } from 'shared/src/phone'
import type { EmployeeContact } from 'shared/src/types'
import { For, type JSX, Show } from 'solid-js'
import { type ContactRoleRow, fetch_all_contact_roles } from '../api/contact_roles'
import { t, tp } from '../i18n'
import type { ErrorSink } from '../lib/resource'
import { createRows } from '../lib/resource'
import { EmailLink } from '../pages/employees/list'
import { ContactListField } from './contacts'
import { CopyValue } from './copy_value'

// ---------------------------------------------------------------------------
// Contact roles of an employee: tenants of the employee it is a contact
// person of, each with a role or as general contact.
// ---------------------------------------------------------------------------

/** Role select value of a general contact (no role). */
const GENERAL = 'general'

/** Contact role row being edited: select values, `''` for none. */
export interface EmployeeContactRow {
	tenant_id: string
	contact_role_id: string
}

const blankRow = (): EmployeeContactRow => ({ tenant_id: '', contact_role_id: '' })

/** Rows of the stored contact roles, or one blank row without any. */
export function employeeContactRows(contacts: readonly EmployeeContact[]): EmployeeContactRow[] {
	return contacts.length === 0
		? [blankRow()]
		: contacts.map((c) => ({
				tenant_id: String(c.tenant_id),
				contact_role_id: c.contact_role_id === null ? GENERAL : String(c.contact_role_id),
			}))
}

/**
 * Payload of edited rows in the employee's tenants `tenantIds`: with a single
 * tenant every row is for it; rows without a role or (valid) tenant and
 * repeated ones are dropped.
 */
export function employeeContactsOf(
	rows: readonly EmployeeContactRow[],
	tenantIds: readonly number[],
): EmployeeContact[] {
	const seen = new Set<string>()
	return rows.flatMap((r): EmployeeContact[] => {
		const tenant = tenantIds.length === 1 ? tenantIds[0] : Number(r.tenant_id)
		if (r.contact_role_id === '' || tenant === undefined || !tenantIds.includes(tenant)) {
			return []
		}
		const contact = {
			tenant_id: tenant,
			contact_role_id: r.contact_role_id === GENERAL ? null : Number(r.contact_role_id),
		}
		const key = `${contact.tenant_id}:${contact.contact_role_id}`
		if (seen.has(key)) {
			return []
		}
		seen.add(key)
		return [contact]
	})
}

/** Native `<select>` of a contact role row; `options` carry string values. */
function ContactSelect(props: {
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

/**
 * Editable contact roles of an employee in its `tenants`; the tenant select
 * shows only when there is more than one.
 */
export function EmployeeContactsField(props: {
	id: string
	tenants: readonly { id: number; name: string }[]
	rows: EmployeeContactRow[]
	onChange: (rows: EmployeeContactRow[]) => void
	onError: ErrorSink
}): JSX.Element {
	const [roles] = createRows(fetch_all_contact_roles, props.onError)
	const tenantOptions = (): { value: string; label: string }[] =>
		props.tenants.map((row) => ({ value: String(row.id), label: row.name }))
	const roleOptions = (): { value: string; label: string }[] => [
		{ value: GENERAL, label: t('employee.generalContact') },
		...(roles() ?? []).map((r: ContactRoleRow) => ({ value: String(r.id), label: r.name })),
	]
	return (
		<ContactListField
			id={props.id}
			label={t('employee.contactFor')}
			addLabel={t('employee.addContactRole')}
			rows={props.rows}
			onChange={props.onChange}
			blank={blankRow}
			sortable={false}
			row={(
				entry: () => EmployeeContactRow,
				update: (patch: Partial<EmployeeContactRow>) => void,
				index: number,
			): JSX.Element => (
				<>
					<Show when={props.tenants.length > 1}>
						<ContactSelect
							id={`${props.id}-${index}`}
							label={tp('entity.tenant', 1)}
							value={entry().tenant_id}
							emptyLabel={t('employee.pickTenant')}
							options={tenantOptions()}
							onChange={(tenant_id: string) => update({ tenant_id })}
						/>
					</Show>
					<ContactSelect
						id={props.tenants.length > 1 ? undefined : `${props.id}-${index}`}
						label={tp('entity.contactRole', 1)}
						value={entry().contact_role_id}
						emptyLabel={t('employee.pickContactRole')}
						options={roleOptions()}
						onChange={(contact_role_id: string) => update({ contact_role_id })}
					/>
				</>
			)}
		/>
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
