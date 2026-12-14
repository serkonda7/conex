import { Result } from 'better-result'
import type { TenantBundle, TenantCreate, TenantEmail, TenantPhone } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	fetch_managed_bundles,
	fetch_service_levels,
	type ManagedBundleListRow,
} from '../../api/service_catalog'
import {
	create_tenant,
	fetch_tenant,
	fetch_tenant_groups,
	remove_tenant_logo,
	type TenantDetail,
	update_tenant,
	upload_tenant_logo,
} from '../../api/tenancy'
import {
	ContactListField,
	EmailInput,
	emailsOf,
	PhoneInputs,
	type PhoneRow,
	phoneRow,
	phonesOf,
} from '../../components/contacts'
import {
	CheckboxField,
	CommentsField,
	FormPage,
	FormSection,
	Hint,
	NameField,
	row_options,
	SelectField,
	TextField,
} from '../../components/form'
import { LogoField } from '../../components/logo_field'
import { t, tp } from '../../i18n'
import { type FormValues, id_value, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { createRows } from '../../lib/resource'
import { parseId, queryParam, useFormReturnRoute } from '../../lib/router'
import { contextGroupId, refreshTenantContext, setTenantContext } from '../../lib/tenant_context'

const blankEmail = (): TenantEmail => ({ address: '' })
const blankPhone = (): PhoneRow<TenantPhone> => ({ number: '', type: 'phone' })

/** Tenant create (`id` omitted) or edit form. */
function TenantForm(props: { id?: number }): JSX.Element {
	// Opened from the top-bar selector: prefill its search and select the
	// new tenant as context once created.
	const [name, setName] = createSignal(queryParam('name'))
	const selectAfterCreate = queryParam('select') === '1'
	// A selected tenant-group context preselects that group.
	const [groupId, setGroupId] = createSignal(id_value(contextGroupId()))
	const [customerNumber, setCustomerNumber] = createSignal('')
	const [website, setWebsite] = createSignal('')
	const [emails, setEmails] = createSignal<TenantEmail[]>([blankEmail()])
	const [phones, setPhones] = createSignal<PhoneRow<TenantPhone>[]>([blankPhone()])
	// Service level id per contracted bundle id; uncontracted bundles are absent.
	const [contracts, setContracts] = createSignal<Record<number, string>>({})
	const [billingIgnored, setBillingIgnored] = createSignal(false)
	const [comments, setComments] = createSignal('')
	const [logoId, setLogoId] = createSignal<number | null>(null)
	const form = useEntityForm({
		id: props.id,
		load: fetch_tenant,
		fill: (row: TenantDetail) => {
			setName(row.name)
			setGroupId(id_value(row.tenant_group_id))
			setCustomerNumber(row.customer_number ?? '')
			setWebsite(row.website ?? '')
			setEmails(row.emails.length > 0 ? row.emails : [blankEmail()])
			setPhones(row.phones.length > 0 ? row.phones.map(phoneRow) : [blankPhone()])
			setContracts(
				Object.fromEntries(
					row.bundles.map((b) => [b.managed_bundle_id, id_value(b.service_level_id)]),
				),
			)
			setBillingIgnored(row.billing_ignored)
			setComments(row.comments ?? '')
			setLogoId(row.logo_attachment_id)
		},
	})
	const [groups] = createRows(fetch_tenant_groups, form.setError)
	const [bundles] = createRows(fetch_managed_bundles, form.setError)
	const [serviceLevels] = createRows(fetch_service_levels, form.setError)
	const prefix = form.editing ? 'tenant-edit' : 'tenant'
	const backTo = useFormReturnRoute('/tenants', props.id)

	const body = (values: FormValues): TenantCreate => ({
		name: values.name,
		tenant_group_id: parseId(groupId()),
		customer_number: text(customerNumber()),
		website: text(website()),
		// Rows left blank are dropped.
		emails: emailsOf(emails()),
		phones: phonesOf(phones()),
		bundles: Object.entries(contracts()).flatMap(([bundle, level]): TenantBundle[] => {
			const serviceLevelId = parseId(level)
			return serviceLevelId === null
				? []
				: [{ managed_bundle_id: Number(bundle), service_level_id: serviceLevelId }]
		}),
		billing_ignored: billingIgnored(),
		comments: text(comments()),
	})

	async function create(input: TenantCreate): Promise<Result<TenantDetail, Error>> {
		const res = await create_tenant(input)
		if (selectAfterCreate && Result.isOk(res)) {
			setTenantContext({ kind: 'tenant', id: res.value.id })
			void refreshTenantContext()
		}
		return res
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			body,
			create,
			update: update_tenant,
			navigateTo: backTo(),
			reset: () => {
				setName('')
				setEmails([blankEmail()])
				setPhones([blankPhone()])
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('tenant.editTitle') : t('tenant.addTitle')}
			name={form.record()?.name}
			loadingText={t('tenant.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('tenant.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<SelectField
				id={`${prefix}-group`}
				label={tp('entity.tenantGroup', 1)}
				value={groupId()}
				onChange={setGroupId}
				options={row_options(groups() ?? [])}
				emptyLabel={t('common.noGroup')}
			/>
			<TextField
				id={`${prefix}-customer-number`}
				label={t('tenant.customerNumber')}
				placeholder={t('tenant.customerNumberPlaceholder')}
				maxLength={100}
				value={customerNumber()}
				onInput={setCustomerNumber}
			/>
			<TextField
				id={`${prefix}-website`}
				label={t('tenant.website')}
				placeholder={t('tenant.websitePlaceholder')}
				maxLength={200}
				value={website()}
				onInput={setWebsite}
			/>
			<ContactListField
				id={`${prefix}-email`}
				label={t('employee.emails')}
				addLabel={t('employee.addEmail')}
				rows={emails()}
				onChange={setEmails}
				blank={blankEmail}
				row={(
					entry: () => TenantEmail,
					update: (patch: Partial<TenantEmail>) => void,
					index: number,
				): JSX.Element => (
					<EmailInput
						id={`${prefix}-email-${index}`}
						value={entry().address}
						onInput={(address: string) => update({ address })}
					/>
				)}
			/>
			<ContactListField
				id={`${prefix}-phone`}
				label={t('employee.phones')}
				addLabel={t('employee.addPhone')}
				rows={phones()}
				onChange={setPhones}
				blank={blankPhone}
				row={(
					entry: () => PhoneRow<TenantPhone>,
					update: (patch: Partial<PhoneRow<TenantPhone>>) => void,
					index: number,
				): JSX.Element => (
					<PhoneInputs id={`${prefix}-phone-${index}`} entry={entry} update={update} />
				)}
			/>
			<FormSection title={t('entity.managedBundle.other')}>
				<Show when={bundles() !== undefined && bundles()?.length === 0}>
					<Hint>{t('tenant.noBundleCatalog')}</Hint>
				</Show>
				<For each={bundles() ?? []}>
					{(bundle: ManagedBundleListRow): JSX.Element => (
						<SelectField
							id={`${prefix}-bundle-${bundle.id}`}
							label={bundle.name}
							value={contracts()[bundle.id] ?? ''}
							onChange={(value: string) =>
								setContracts({ ...contracts(), [bundle.id]: value })
							}
							options={row_options(serviceLevels() ?? [])}
							emptyLabel={t('tenant.bundleNotContracted')}
						/>
					)}
				</For>
				<CheckboxField
					id={`${prefix}-billing-ignored`}
					label={t('tenant.billingIgnored')}
					checked={billingIgnored()}
					onChange={setBillingIgnored}
				/>
				<Hint>{t('tenant.billingIgnoredHint')}</Hint>
			</FormSection>
			<Show when={props.id}>
				{(id: () => number) => (
					<FormSection title={t('tenant.logo')}>
						<LogoField
							id={`${prefix}-logo`}
							alt={t('tenant.logo')}
							logoId={logoId()}
							hint={t('tenant.logoHint')}
							upload={(file: File) => upload_tenant_logo(id(), file)}
							remove={() => remove_tenant_logo(id())}
							onChanged={(next: TenantDetail) => setLogoId(next.logo_attachment_id)}
						/>
					</FormSection>
				)}
			</Show>
			<CommentsField id={`${prefix}-comments`} value={comments()} onInput={setComments} />
		</FormPage>
	)
}

/** /tenants/add — NetBox-style tenant create form. */
export function TenantAddPage(): JSX.Element {
	return <TenantForm />
}

/** /tenants/:id/edit — tenant edit form. Saves back to the list when opened from it, else to the detail page. */
export function TenantEditPage(props: { id: number }): JSX.Element {
	return <TenantForm id={props.id} />
}
