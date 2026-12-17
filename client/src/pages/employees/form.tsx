import type { Result } from 'better-result'
import { emailDomain, primaryPhone, withEmailDomain } from 'shared/src/schemas'
import type { ContactScope, EmployeeCreate, EmployeeEmail, EmployeePhone } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import {
	create_employee,
	type EmployeeRow,
	fetch_employee,
	fetch_employee_titles,
	update_employee,
} from '../../api/employees'
import {
	fetch_locations,
	fetch_tenant_groups,
	fetch_tenants,
	type LocationListRow,
} from '../../api/tenancy'
import { EmployeeContactsField } from '../../components/contact_persons'
import {
	ContactListField,
	EmailInput,
	emailsOf,
	isLogin,
	isUndialableExtension,
	PhoneInputs,
	type PhoneRow,
	phoneRow,
	phonesOf,
	RowSelect,
} from '../../components/contacts'
import {
	CheckboxField,
	CommentsField,
	DescriptionField,
	Field,
	FormPage,
	FormSection,
	Hint,
	MultiSelectField,
	row_options,
	SelectField,
	SuggestTextField,
	ToggleField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { contactScopeOptions, employeeSalutationOptions } from '../../i18n/labels'
import {
	type Cleared,
	type FormValues,
	submit_entity_form,
	text,
	useEntityForm,
} from '../../lib/form'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId, useFormReturnRoute } from '../../lib/router'
import { can, sessionTenantIds } from '../../lib/session'
import { newObjectTenantId } from '../../lib/tenant_context'
import { deskOptions } from '../locations/options'

const blankEmail = (): EmployeeEmail => ({ address: '', scope: 'work' })
const blankPhone = (): PhoneRow<EmployeePhone> => ({ number: '', type: 'phone', scope: 'work' })

/** Desks of a tenant or tenant group; module-level, as its identity keys the query cache. */
const fetch_desks = (filter: {
	tenant?: number
	tenant_group?: number
}): Promise<Result<LocationListRow[], Error>> =>
	fetch_all_pages((page) => fetch_locations({ type: ['desk'], ...filter, ...page }))

/** Saved employee fields; the memberships go separately. */
type EmployeeBody = Omit<
	EmployeeCreate,
	'tenant_id' | 'whole_group' | 'desk_ids' | 'contact_tenant_ids'
>

/** Employee create (`id` omitted) or edit form. */
function EmployeeForm(props: { id?: number }): JSX.Element {
	const [firstName, setFirstName] = createSignal('')
	const [lastName, setLastName] = createSignal('')
	const [salutation, setSalutation] = createSignal('')
	// Edit only: new employees get the tenant of the global tenant selection.
	const [homeTenant, setHomeTenant] = createSignal('')
	const [wholeGroup, setWholeGroup] = createSignal(false)
	const [deskValues, setDeskValues] = createSignal<string[]>([])
	const [contactTenants, setContactTenants] = createSignal<number[]>([])
	const [title, setTitle] = createSignal('')
	const [emails, setEmails] = createSignal<EmployeeEmail[]>([blankEmail()])
	const [phones, setPhones] = createSignal<PhoneRow<EmployeePhone>[]>([blankPhone()])
	const [active, setActive] = createSignal(true)
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_employee,
		fill: (row: EmployeeRow) => {
			setFirstName(row.first_name ?? '')
			setLastName(row.last_name)
			setSalutation(row.salutation ?? '')
			setHomeTenant(String(row.tenant_id))
			setWholeGroup(row.whole_group)
			setDeskValues(row.desk_ids.map(String))
			const scope = sessionTenantIds()
			setContactTenants(
				row.contact_tenant_ids.filter((id) => scope === null || scope.includes(id)),
			)
			setTitle(row.title ?? '')
			setEmails(row.emails.length > 0 ? row.emails : [blankEmail()])
			setPhones(row.phones.length > 0 ? row.phones.map(phoneRow) : [blankPhone()])
			setActive(row.active === 1)
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	const [tenants] = createRows(fetch_tenants, form.setError)
	const [titles] = createRows(fetch_employee_titles, form.setError)
	/** Tenants the employee ends up in (that the user can see): desks and contact tenants lie there. */
	const memberTenants = (): number[] => {
		const home = tenant()
		if (home === null) {
			return []
		}
		const group = groupOf(home)
		return savedWholeGroup()
			? (tenants() ?? [])
					.filter((row) => row.id === home || row.tenant_group_id === group)
					.map((row) => row.id)
			: [home]
	}
	const deskChoices = (): NonNullable<ReturnType<typeof deskRows>> => deskRows() ?? []
	/** Desks to save: the picked ones, plus assigned ones the user cannot see (kept as they are). */
	const savedDeskIds = (): number[] => {
		const visible = new Set((form.record()?.desks ?? []).map((desk) => desk.id))
		const offered = new Set(deskChoices().map((row) => row.id))
		const hidden = (form.record()?.desk_ids ?? []).filter((id) => !visible.has(id))
		return [
			...deskValues()
				.map(Number)
				.filter((id) => offered.has(id)),
			...hidden,
		]
	}
	/** Contact tenants to save: the picked member tenants, plus those outside the user's scope. */
	const savedContactTenants = (): number[] => {
		const scope = sessionTenantIds()
		const hidden = (form.record()?.contact_tenant_ids ?? []).filter(
			(id) => scope !== null && !scope.includes(id),
		)
		return [...contactTenants().filter((id) => memberTenants().includes(id)), ...hidden]
	}
	// Memberships also scope the employee's account: `employees.tenants` only,
	// and not for a home tenant outside a scoped user's tenants.
	const editsTenants = (): boolean => {
		const home = form.record()?.tenant_id
		const scope = sessionTenantIds()
		return (
			form.editing &&
			can('employees.tenants') &&
			home !== undefined &&
			(scope === null || scope.includes(home))
		)
	}
	/** Home tenant: its mail domain and main number apply. */
	const tenant = (): number | null =>
		editsTenants()
			? parseId(homeTenant())
			: form.editing
				? (form.record()?.tenant_id ?? null)
				: newObjectTenantId()
	const groupOf = (tenantId: number): number | null =>
		tenants()?.find((row) => row.id === tenantId)?.tenant_group_id ?? null
	const [groups] = createRows(fetch_tenant_groups, form.setError)
	/** Name of the home tenant's group; null without one. */
	const groupName = (): string | null => {
		const home = tenant()
		const group = home === null ? null : groupOf(home)
		return group === null ? null : (groups()?.find((g) => g.id === group)?.name ?? null)
	}
	/** The group switch: on create and with `employees.tenants`, for a grouped home tenant. */
	const choosesGroup = (): boolean => (!form.editing || editsTenants()) && groupName() !== null
	/** `whole_group` to save: off once the home tenant has no group. */
	const savedWholeGroup = (): boolean =>
		choosesGroup() ? wholeGroup() : (form.record()?.whole_group ?? false)
	/** Desk options: those of the member tenants (the home tenant, or its whole group). */
	const [deskRows] = createRowsFor(
		() => {
			const home = tenant()
			if (home === null) {
				return null
			}
			const group = groupOf(home)
			return savedWholeGroup() && group !== null ? { tenant_group: group } : { tenant: home }
		},
		fetch_desks,
		form.setError,
	)
	/** Company mail domain of the tenant, from its primary mail address. */
	const domainOf = (tenantId: number | null): string | null =>
		emailDomain(tenants()?.find((row) => row.id === tenantId)?.emails ?? [])
	const emailPlaceholder = (): string | undefined => {
		const domain = domainOf(tenant())
		return domain === null ? undefined : t('employee.emailPlaceholder', { domain })
	}
	/** Main phone number of the tenant, which extensions are dialed through. */
	const mainNumber = (): string | null =>
		primaryPhone(tenants()?.find((row) => row.id === tenant())?.phones ?? [], 'phone')
	const completeEmail = (index: number): void => {
		const domain = domainOf(tenant())
		setEmails(
			emails().map((e, i) =>
				i === index ? { ...e, address: withEmailDomain(e.address, domain) } : e,
			),
		)
	}
	/** The account's sign-in address cannot be edited or removed here. */
	const isLoginRow = (e: EmployeeEmail): boolean => isLogin(e.address, form.record()?.login)
	const prefix = form.editing ? 'employee-edit' : 'employee'
	const backTo = useFormReturnRoute('/employees', props.id)

	const body = (values: FormValues, tenantId: number): EmployeeBody => ({
		first_name: text(firstName()),
		last_name: values.name,
		salutation: (salutation() || null) as EmployeeCreate['salutation'],
		title: text(title()),
		// Rows left blank are dropped; addresses without a domain get the tenant's.
		emails: emailsOf(
			emails().map((e) => ({
				...e,
				address: withEmailDomain(e.address, domainOf(tenantId)),
			})),
		),
		phones: phonesOf(phones()),
		active: active(),
		description: text(description()),
		comments: text(comments()),
	})

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		// Never null here: the form blocks submitting without a tenant.
		const tenantId = tenant() ?? 0
		await submit_entity_form(e, {
			form,
			// The last name is the required name part.
			name: lastName(),
			nameError: t('employee.lastNameRequired'),
			body: (values: FormValues) => body(values, tenantId),
			create: (input: EmployeeBody) =>
				create_employee({
					...input,
					tenant_id: tenantId,
					whole_group: savedWholeGroup(),
					desk_ids: savedDeskIds(),
					contact_tenant_ids: savedContactTenants(),
				}),
			update: (id: number, patch: Cleared<EmployeeBody>) =>
				update_employee(id, {
					...patch,
					...(editsTenants()
						? { tenant_id: tenantId, whole_group: savedWholeGroup() }
						: {}),
					// Not before the desks are known: the list replaces them.
					...(deskRows() === undefined || deskRows.loading
						? {}
						: { desk_ids: savedDeskIds() }),
					// Likewise the tenants, which the contact tenants are checked against.
					...(tenants.loading ? {} : { contact_tenant_ids: savedContactTenants() }),
				}),
			navigateTo: backTo(),
			reset: () => {
				setFirstName('')
				setLastName('')
				setSalutation('')
				setTitle('')
				setDeskValues([])
				setContactTenants([])
				setWholeGroup(false)
				setEmails([blankEmail()])
				setPhones([blankPhone()])
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('employee.editTitle') : t('employee.addTitle')}
			name={form.record()?.name}
			loadingText={t('employee.loadingOne')}
			cancelTo={backTo()}
			tenant="required"
			onSubmit={handleSubmit}
			flat
		>
			<FormSection title={t('employee.section.person')}>
				<ToggleField
					id={`${prefix}-active`}
					label={t('common.status')}
					checked={active()}
					onChange={setActive}
					on_text={t('employee.active')}
					off_text={t('employee.inactive')}
				/>
				<Field label={t('common.name')} for={`${prefix}-first-name`} required>
					<div class="field-inline employee-name">
						<select
							id={`${prefix}-salutation`}
							aria-label={t('employee.salutation')}
							value={salutation()}
							onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
								setSalutation(e.currentTarget.value)
							}
						>
							<option value="">{t('employee.noSalutation')}</option>
							<For each={employeeSalutationOptions()}>
								{(o: { value: string; label: string }): JSX.Element => (
									<option value={o.value}>{o.label}</option>
								)}
							</For>
						</select>
						<input
							id={`${prefix}-first-name`}
							aria-label={t('employee.firstName')}
							placeholder={t('employee.firstNamePlaceholder')}
							maxLength={100}
							value={firstName()}
							onInput={(e: Event & { currentTarget: HTMLInputElement }) =>
								setFirstName(e.currentTarget.value)
							}
							data-autofocus
						/>
						<input
							id={`${prefix}-last-name`}
							aria-label={t('employee.lastName')}
							placeholder={t('employee.lastNamePlaceholder')}
							maxLength={100}
							required
							value={lastName()}
							onInput={(e: Event & { currentTarget: HTMLInputElement }) =>
								setLastName(e.currentTarget.value)
							}
						/>
					</div>
				</Field>
				<SuggestTextField
					id={`${prefix}-title`}
					label={t('employee.title')}
					placeholder={t('employee.titlePlaceholder')}
					value={title()}
					onInput={setTitle}
					suggestions={titles() ?? []}
				/>
			</FormSection>
			<FormSection title={t('employee.section.contact')}>
				<ContactListField
					id={`${prefix}-email`}
					label={t('employee.emails')}
					addLabel={t('employee.addEmail')}
					rows={emails()}
					onChange={setEmails}
					blank={blankEmail}
					locked={(entry: () => EmployeeEmail) =>
						isLoginRow(entry()) ? t('employee.loginLocked') : undefined
					}
					rowHint={(entry: () => EmployeeEmail): JSX.Element => (
						<Show when={isLoginRow(entry())}>
							<Hint>{t('employee.loginAddressHint')}</Hint>
						</Show>
					)}
					row={(
						entry: () => EmployeeEmail,
						update: (patch: Partial<EmployeeEmail>) => void,
						index: number,
					): JSX.Element => (
						<>
							<EmailInput
								id={`${prefix}-email-${index}`}
								placeholder={emailPlaceholder()}
								value={entry().address}
								readOnly={isLoginRow(entry())}
								onInput={(address: string) => update({ address })}
								onComplete={() => completeEmail(index)}
							/>
							<RowSelect
								label={t('employee.contactScope')}
								value={entry().scope}
								options={contactScopeOptions()}
								onChange={(scope: ContactScope) => update({ scope })}
							/>
						</>
					)}
				/>
				<ContactListField
					id={`${prefix}-phone`}
					label={t('employee.phones')}
					addLabel={t('employee.addPhone')}
					rows={phones()}
					onChange={setPhones}
					blank={blankPhone}
					rowHint={(entry: () => PhoneRow<EmployeePhone>): JSX.Element => (
						<Show
							when={tenant() !== null && isUndialableExtension(entry(), mainNumber())}
						>
							<p class="field-hint field-hint-error" role="status">
								{t('employee.extensionNoMainNumber')}
							</p>
						</Show>
					)}
					row={(
						entry: () => PhoneRow<EmployeePhone>,
						update: (patch: Partial<PhoneRow<EmployeePhone>>) => void,
						index: number,
					): JSX.Element => (
						<>
							<PhoneInputs
								id={`${prefix}-phone-${index}`}
								entry={entry}
								update={update}
							/>
							<RowSelect
								label={t('employee.contactScope')}
								value={entry().scope}
								options={contactScopeOptions()}
								onChange={(scope: ContactScope) => update({ scope })}
							/>
						</>
					)}
				/>
			</FormSection>
			<FormSection title={t('employee.section.workplace')}>
				<MultiSelectField
					id={`${prefix}-desks`}
					label={t('employee.desks')}
					values={deskValues()}
					onChange={setDeskValues}
					options={deskOptions(deskChoices())}
					disabled={deskRows.loading}
				/>
			</FormSection>
			<Show when={editsTenants() || choosesGroup() || memberTenants().length > 0}>
				<FormSection title={t('employee.section.organization')}>
					<Show when={editsTenants()}>
						<SelectField
							id={`${prefix}-tenant`}
							label={tp('entity.tenant', 1)}
							value={homeTenant()}
							onChange={setHomeTenant}
							options={row_options(tenants() ?? [])}
							required
						/>
					</Show>
					<Show when={choosesGroup()}>
						<CheckboxField
							id={`${prefix}-whole-group`}
							label={t('employee.wholeGroup', { group: groupName() ?? '' })}
							checked={wholeGroup()}
							onChange={setWholeGroup}
						/>
					</Show>
					<EmployeeContactsField
						id={`${prefix}-contact`}
						tenants={(tenants() ?? []).filter((row) =>
							memberTenants().includes(row.id),
						)}
						values={contactTenants()}
						onChange={setContactTenants}
						disabled={tenants.loading}
					/>
				</FormSection>
			</Show>
			<FormSection title={t('employee.section.notes')}>
				<DescriptionField
					id={`${prefix}-description`}
					value={description()}
					onInput={setDescription}
				/>
				<CommentsField id={`${prefix}-comments`} value={comments()} onInput={setComments} />
			</FormSection>
		</FormPage>
	)
}

/** /employees/add — employee create form for the tenant selected in the top bar. */
export function EmployeeAddPage(): JSX.Element {
	return <EmployeeForm />
}

/** /employees/:id/edit — employee edit form. Saves back to the list when opened from it, else to the detail page. */
export function EmployeeEditPage(props: { id: number }): JSX.Element {
	return <EmployeeForm id={props.id} />
}
