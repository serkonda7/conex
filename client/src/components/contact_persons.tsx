import { IconDeviceMobile, IconMail, IconPhone } from '@tabler/icons-solidjs'
import type { EmployeeContactTenantJson, TenantContactPersonJson } from 'server/src/db/contacts'
import { extensionDisplay, extensionNumber, normalizePhone } from 'shared/src/phone'
import type { PhoneType } from 'shared/src/schemas'
import { For, type JSX, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { t } from '../i18n'
import { EmailLink } from '../pages/employees/list'
import { CopyValue } from './copy_value'
import { CheckboxField, Field } from './form'

// ---------------------------------------------------------------------------
// Contact tenants of an employee: tenants of the employee it is a contact
// person of. Its title says what for.
// ---------------------------------------------------------------------------

/**
 * Editable contact tenants of an employee, out of its `tenants`: one checkbox
 * for a single tenant, else a toggle chip per tenant. Nothing without tenants.
 */
export function EmployeeContactsField(props: {
	id: string
	tenants: readonly { id: number; name: string }[]
	values: readonly number[]
	onChange: (values: number[]) => void
	disabled?: boolean
}): JSX.Element {
	const toggle = (tenant: number, checked: boolean): void =>
		props.onChange(
			checked ? [...props.values, tenant] : props.values.filter((id) => id !== tenant),
		)
	const only = (): { id: number; name: string } | null =>
		props.tenants.length === 1 ? (props.tenants[0] ?? null) : null
	return (
		<Show
			when={only()}
			fallback={
				<Show when={props.tenants.length > 1}>
					<Field label={t('employee.contactPersonFor')}>
						<details class="employee-contact-options">
							<summary>
								{t('employee.contactSelection', {
									selected: props.tenants.filter((tenant) =>
										props.values.includes(tenant.id),
									).length,
									total: props.tenants.length,
								})}
							</summary>
							<ul class="employee-contact-chips">
								<For each={props.tenants}>
									{(
										tenant: { id: number; name: string },
										index: () => number,
									): JSX.Element => (
										<li>
											<label class="employee-contact-chip">
												<input
													id={`${props.id}-${index()}`}
													type="checkbox"
													checked={props.values.includes(tenant.id)}
													disabled={props.disabled}
													onChange={(
														e: Event & {
															currentTarget: HTMLInputElement
														},
													) => toggle(tenant.id, e.currentTarget.checked)}
												/>
												{tenant.name}
											</label>
										</li>
									)}
								</For>
							</ul>
						</details>
					</Field>
				</Show>
			}
		>
			{(tenant: () => { id: number; name: string }): JSX.Element => (
				<CheckboxField
					id={`${props.id}-0`}
					label={t('employee.contactFor', { tenant: tenant().name })}
					checked={props.values.includes(tenant().id)}
					onChange={(checked: boolean) => toggle(tenant().id, checked)}
					disabled={props.disabled}
				/>
			)}
		</Show>
	)
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

/** Shown and dialed number of a contact person's first phone; extensions complete via `mainNumber`. */
function contactPhone(
	contact: TenantContactPersonJson,
	mainNumber: string | null,
): { type: PhoneType; shown: string; dial: string | null } | null {
	const phone = contact.phones[0]
	if (phone === undefined) {
		return null
	}
	if (phone.type === 'extension') {
		return {
			type: phone.type,
			shown: extensionDisplay(phone.number, mainNumber) ?? phone.number,
			dial: extensionNumber(phone.number, mainNumber),
		}
	}
	return { type: phone.type, shown: phone.number, dial: normalizePhone(phone.number) }
}

/** Up to two initials of a name (`Sabine Müller` → `SM`). */
function initials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean)
	const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]?.slice(0, 2)]
	return letters
		.map((w) => w?.[0] ?? '')
		.join('')
		.toUpperCase()
}

/**
 * Contact persons: initials, name, title (or inactive), primary mail address
 * and first phone number. Extensions show and dial via `mainNumber`.
 */
export function ContactPersonList(props: {
	contacts: readonly TenantContactPersonJson[]
	mainNumber: string | null
}): JSX.Element {
	return (
		<Show when={props.contacts.length > 0} fallback="—">
			<ul class="contact-persons contact-person-cards">
				<For each={props.contacts}>
					{(contact: TenantContactPersonJson): JSX.Element => {
						const phone = (): ReturnType<typeof contactPhone> =>
							contactPhone(contact, props.mainNumber)
						return (
							<li classList={{ 'contact-person-inactive': !contact.active }}>
								<span class="contact-person-avatar" aria-hidden="true">
									{initials(contact.employee_name)}
								</span>
								<div class="contact-person-body">
									<div class="contact-person-name">
										<a href={`/employees/${contact.employee_id}`}>
											{contact.employee_name}
										</a>
										<Show when={contact.title}>
											<span class="text-muted">{contact.title}</span>
										</Show>
										<Show when={!contact.active}>
											<span class="badge">{t('employee.inactive')}</span>
										</Show>
									</div>
									<div class="contact-person-details">
										<Show when={contact.emails[0]}>
											{(email: () => { address: string }): JSX.Element => (
												<span class="contact-person-detail">
													<IconMail size={16} aria-hidden="true" />
													<EmailLink email={email().address} />
												</span>
											)}
										</Show>
										<Show when={phone()}>
											{(
												p: () => NonNullable<
													ReturnType<typeof contactPhone>
												>,
											) => (
												<span class="contact-person-detail">
													<Dynamic
														component={
															p().type === 'mobile'
																? IconDeviceMobile
																: IconPhone
														}
														size={16}
														aria-hidden="true"
													/>
													<Show when={p().dial} fallback={p().shown}>
														{(dial: () => string): JSX.Element => (
															<CopyValue value={p().shown}>
																<a href={`tel:${dial()}`}>
																	{p().shown}
																</a>
															</CopyValue>
														)}
													</Show>
												</span>
											)}
										</Show>
									</div>
								</div>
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
