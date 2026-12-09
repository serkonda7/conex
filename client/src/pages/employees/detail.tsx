import { IconMail, IconPhone } from '@tabler/icons-solidjs'
import { primaryPhone } from 'shared/src/schemas'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { type DeviceRow, fetch_devices } from '../../api/devices'
import { delete_employee, fetch_employee } from '../../api/employees'
import { fetch_tenant, fetch_tenants, type TenantRow } from '../../api/tenancy'
import { fetch_users, type UserJson } from '../../api/users'
import { ContactTenantLinks } from '../../components/contact_persons'
import { EmailList, PhoneList } from '../../components/contacts'
import { type DataTableColumn, nameColumn } from '../../components/data_table'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RelatedPreview,
	SpecSheetComments,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { ScrollLink } from '../../components/scroll_link'
import { t } from '../../i18n'
import { employeeSalutationLabel } from '../../i18n/labels'
import { createRecord, createRows, createRowsFor } from '../../lib/resource'
import { can, sessionTenantIds } from '../../lib/session'
import { recordCrumb } from '../../lib/trails'
import { useEmployeePages } from '../integrations/cards'
import { EmployeeStatus } from './list'

/**
 * /employees/:id — employee detail: tenant breadcrumb, header with
 * description, a flat spec sheet (contact, workplace with, for user managers,
 * the conex account, organization), then the personal and desk devices.
 */
export function EmployeeDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const externalPages = useEmployeePages(id)
	const [employee] = createRecord(id, fetch_employee, setError)
	/** Tenant the page is shown under: the first one in the user's scope (primary for global users). */
	const tenantId = (): number | undefined => {
		const scope = sessionTenantIds()
		return employee()?.tenant_ids.find((member) => scope === null || scope.includes(member))
	}
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const [tenants] = createRows(fetch_tenants, setError)
	/** Tenants of the employee the user can see, in membership order. */
	const memberTenants = (): TenantRow[] =>
		(employee()?.tenant_ids ?? []).flatMap((tenantKey) => {
			const row = tenants()?.find((r) => r.id === tenantKey)
			return row ? [row] : []
		})
	const [accounts] = createRowsFor(
		() => can('users.manage') && props.id,
		(key: number) => fetch_users({ employee: key }),
		setError,
	)
	const account = (): UserJson | undefined => accounts()?.[0]
	const [devices] = createRowsFor(
		id,
		(key: number) => fetch_devices({ employee: [key] }),
		setError,
	)
	// Devices at the employee's desks are used by them without being assigned.
	const [deskDevices] = createRowsFor(
		id,
		(key: number) => fetch_devices({ desk_employee: [key] }),
		setError,
	)

	const handleDelete = useDetailDelete({
		noun: 'noun.employee',
		name: () => employee()?.name,
		id: props.id,
		remove: delete_employee,
		setError,
		listRoute: '/employees',
	})

	const deviceColumns: DataTableColumn<DeviceRow>[] = [
		nameColumn<DeviceRow>(t('common.name'), '/devices'),
		{
			key: 'device_id',
			label: t('device.deviceId'),
			getValue: (device: DeviceRow): string => device.device_id ?? '—',
		},
	]

	return (
		<div>
			<DetailShell
				name={employee()?.name}
				crumbs={recordCrumb(tenant(), '/tenants')}
				record={employee}
				loadingText={t('employee.loadingOne')}
				emptyText={t('employee.notFound')}
			>
				<DetailHeader
					name={employee()?.name}
					extra={
						<Show when={employee()}>
							<EmployeeStatus active={employee()?.active ?? 1} />
						</Show>
					}
					editHref={`/employees/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle
					lead={employee()?.title ? [employee()?.title ?? ''] : []}
					description={employee()?.description}
					externalPages={externalPages()}
				/>

				<section class="spec-sheet" aria-label={t('employee.details')}>
					<section>
						<h4>{t('employee.section.contact')}</h4>
						<dl>
							<dt>{t('employee.salutation')}</dt>
							<dd>
								{employee()?.salutation
									? employeeSalutationLabel(employee()?.salutation ?? '')
									: '—'}
							</dd>
							<dt class="spec-icon" title={t('employee.emails')}>
								<IconMail size={16} aria-hidden="true" />
								<span class="visually-hidden">{t('employee.emails')}</span>
							</dt>
							<dd>
								<EmailList
									emails={employee()?.emails ?? []}
									login={employee()?.login}
								/>
							</dd>
							<dt class="spec-icon" title={t('employee.phones')}>
								<IconPhone size={16} aria-hidden="true" />
								<span class="visually-hidden">{t('employee.phones')}</span>
							</dt>
							<dd>
								<PhoneList
									phones={employee()?.phones ?? []}
									mainNumber={primaryPhone(tenant()?.phones ?? [], 'phone')}
								/>
							</dd>
						</dl>
					</section>
					<section>
						<h4>{t('employee.section.workplace')}</h4>
						<dl>
							<dt>{t('employee.desks')}</dt>
							<dd>
								<Show when={(employee()?.desks ?? []).length > 0} fallback="—">
									<For each={employee()?.desks}>
										{(
											desk: { id: number; name: string },
											index: () => number,
										) => (
											<>
												{index() > 0 ? ', ' : ''}
												<a href={`/locations/${desk.id}`}>{desk.name}</a>
											</>
										)}
									</For>
								</Show>
							</dd>
							<dt>{t('employee.personalDevices')}</dt>
							<dd>
								<ScrollLink target="employee-devices">
									{(devices() ?? []).length}
								</ScrollLink>
							</dd>
							<Show when={can('users.manage')}>
								<dt>
									{account() ? t('employee.loginRole') : t('employee.account')}
								</dt>
								<dd>
									<Show
										when={account()}
										fallback={
											<Show when={!accounts.loading}>
												<Show
													when={(employee()?.emails.length ?? 0) > 0}
													fallback={t('employee.noAccountNoMail')}
												>
													{t('employee.noAccount')}{' '}
													<a href={`/users/add?employee=${props.id}`}>
														{t('employee.createAccount')}
													</a>
												</Show>
											</Show>
										}
									>
										{(row: () => UserJson) => (
											<>
												<a href={`/users/${row().id}/edit`}>
													{row().role_name}
												</a>
												<Show when={!row().active}>
													{' '}
													({t('user.inactive')})
												</Show>
											</>
										)}
									</Show>
								</dd>
							</Show>
						</dl>
					</section>
					<section>
						<h4>{t('employee.section.organization')}</h4>
						<dl>
							<dt>{t('employee.tenants')}</dt>
							<dd>
								<Show when={memberTenants().length > 0} fallback="—">
									<For each={memberTenants()}>
										{(row: TenantRow, index: () => number): JSX.Element => (
											<>
												{index() > 0 ? ', ' : ''}
												<a href={`/tenants/${row.id}`}>{row.name}</a>
											</>
										)}
									</For>
								</Show>
							</dd>
							<dt>{t('employee.contactFor')}</dt>
							<dd>
								<ContactTenantLinks tenants={employee()?.contact_tenants ?? []} />
							</dd>
						</dl>
					</section>
					<SpecSheetComments text={employee()?.comments} />
				</section>
			</DetailShell>
			<div class="detail-sections">
				<section class="component-section flat-table" id="employee-devices">
					<div class="card-header">
						<h3>
							{t('employee.personalDevices')}{' '}
							<span class="badge">{(devices() ?? []).length}</span>
						</h3>
						<a href={`/devices?employee=${props.id}`}>
							{t('common.viewIn', { target: t('employee.personalDevices') })}
						</a>
					</div>
					<RelatedPreview
						rows={devices() ?? []}
						loading={devices.loading}
						all
						columnLines
						noun="noun.device"
						emptyText={t('employee.noDevices')}
						columns={deviceColumns}
					/>
				</section>
				<Show when={(employee()?.desk_ids.length ?? 0) > 0}>
					<section class="component-section flat-table" id="employee-desk-devices">
						<div class="card-header">
							<h3>
								{t('employee.deskDevices')}{' '}
								<span class="badge">{(deskDevices() ?? []).length}</span>
							</h3>
						</div>
						<RelatedPreview
							rows={deskDevices() ?? []}
							loading={deskDevices.loading}
							all
							columnLines
							noun="noun.device"
							emptyText={t('employee.noDeskDevices')}
							columns={deviceColumns}
						/>
					</section>
				</Show>
			</div>

			<InlineError message={error()} />
		</div>
	)
}
