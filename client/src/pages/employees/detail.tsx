import type { DropdownMenuItem } from '@serkonda7/solid-components'
import { IconDevices, IconKey, IconMail, IconPhone, IconUserPlus } from '@tabler/icons-solidjs'
import { formatDeviceId, primaryPhone } from 'shared/src/schemas'
import { createSignal, For, type JSX, type Setter, Show } from 'solid-js'
import { type DeviceListItem, fetch_device_list, fetch_devices } from '../../api/devices'
import { delete_employee, fetch_employee } from '../../api/employees'
import { fetch_location, fetch_tenant, fetch_tenants, type TenantRow } from '../../api/tenancy'
import { fetch_users, type UserJson } from '../../api/users'
import { EmployeeTenantList } from '../../components/contact_persons'
import { EmailList, PhoneList } from '../../components/contacts'
import type { DataTableColumn } from '../../components/data_table'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	RelatedPreview,
	SpecSheetComments,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { deviceRoleLabel, employeeSalutationLabel, locationTypeLabel } from '../../i18n/labels'
import { deviceRoleIcon, locationTypeIcon } from '../../lib/icons'
import { createRecord, createRows, createRowsFor } from '../../lib/resource'
import { navigate } from '../../lib/router'
import { can, sessionTenantIds } from '../../lib/session'
import { recordCrumb } from '../../lib/trails'
import { useEmployeePages } from '../integrations/cards'
import { AssignDeviceButton } from './assign_device'
import {
	createDeviceDrag,
	type DeviceDrag,
	DeviceDropSection,
	DeviceNameLink,
	type DevicePlace,
} from './device_drag'
import { EmployeeStatus } from './list'

/**
 * /employees/:id — employee detail: tenant breadcrumb, header with
 * description, a flat spec sheet (contact; workplace: desks, personal
 * devices, each with its device count linking to the device list; organization: tenants, marked where it is the
 * contact person); user managers see the conex login as a pill in the
 * subheading, or "Create account" in the ⋯ menu without one, then the
 * personal devices and the devices at each desk; editors assign a device
 * to the employee or place one at a desk from there, or drag devices
 * between these tables.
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
	/** "Create account" in the ⋯ menu: for user managers, once known there is none and a mail address to log in with. */
	const createAccountActions = (): DropdownMenuItem[] =>
		can('users.manage') &&
		!accounts.loading &&
		account() === undefined &&
		(employee()?.emails.length ?? 0) > 0
			? [
					{
						label: t('employee.createAccount'),
						icon: IconUserPlus,
						onSelect: (): void => {
							navigate(`/users/add?employee=${props.id}`)
						},
					},
				]
			: []
	// Assigned devices and virtual machines.
	const [devices] = createRowsFor(
		id,
		(key: number) => fetch_device_list({ employee: [key] }),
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

	// With a desk there is somewhere to drag devices to.
	const drag = createDeviceDrag(
		() => can('edit') && (employee()?.desks.length ?? 0) > 0,
		setError,
	)
	const personalPlace = (): DevicePlace | undefined => {
		const row = employee()
		return row
			? {
					target: { kind: 'employee', id: row.id, name: row.name },
					tenantIds: row.tenant_ids,
					tenantNames: memberTenants().map((member) => member.name),
				}
			: undefined
	}

	// Fixed shares, so the personal and desk tables line up.
	const deviceColumns = (
		from: () => DevicePlace | undefined,
	): DataTableColumn<DeviceListItem>[] => [
		{
			key: 'name',
			width: '30%',
			label: tp('entity.device', 1),
			getValue: (d: DeviceListItem): JSX.Element => (
				<DeviceNameLink device={d} from={from()} drag={drag} />
			),
		},
		{
			key: 'role',
			width: '20%',
			label: tp('entity.deviceRole', 1),
			getValue: (d: DeviceListItem): JSX.Element => (
				<IconLabel icon={deviceRoleIcon(d.device_role_icon)}>
					{deviceRoleLabel({ name: d.device_role_name, key: d.device_role_key })}
				</IconLabel>
			),
		},
		{
			key: 'type',
			width: '30%',
			label: t('common.type'),
			getValue: (d: DeviceListItem): JSX.Element =>
				d.kind === 'vm' ? (
					<span>{t('entity.virtualMachine.one')}</span>
				) : (
					<a href={`/device-types/${d.device_type_id}`}>{d.device_type_model}</a>
				),
		},
		{
			key: 'device_id',
			width: '20%',
			label: t('device.deviceId'),
			getValue: (d: DeviceListItem): string =>
				(d.kind === 'device' && d.device_id && formatDeviceId(d.device_id)) || '—',
		},
	]
	const personalColumns = deviceColumns(personalPlace)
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
					menuActions={createAccountActions()}
				/>
				<DetailSubtitle
					lead={employee()?.title ? [employee()?.title ?? ''] : []}
					description={employee()?.description}
					externalPages={externalPages()}
					extra={
						<Show when={account()}>
							{(row: () => UserJson): JSX.Element => <AccountPill account={row()} />}
						</Show>
					}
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
						<dl class="spec-counts">
							<For each={employee()?.desks ?? []}>
								{(desk: { id: number; name: string }): JSX.Element => (
									<>
										<dt class="spec-icon" title={locationTypeLabel('desk')}>
											<DeskIcon size={16} aria-hidden="true" />
											<span class="visually-hidden">
												{locationTypeLabel('desk')}
											</span>
										</dt>
										<dd>
											<a href={`/locations/${desk.id}`}>{desk.name}</a>
										</dd>
										<dd>
											<DeskDeviceCount desk={desk.id} setError={setError} />
										</dd>
									</>
								)}
							</For>
							<dt class="spec-icon" title={t('employee.personalDevices')}>
								<IconDevices size={16} aria-hidden="true" />
								<span class="visually-hidden">{t('employee.personalDevices')}</span>
							</dt>
							<dd>{t('employee.personal')}</dd>
							<dd>
								<a href={`/devices?employee=${props.id}`}>
									{tp('employee.deviceCount', (devices() ?? []).length)}
								</a>
							</dd>
						</dl>
					</section>
					<section>
						<h4>{t('employee.section.organization')}</h4>
						<dl>
							<dt>{t('employee.tenants')}</dt>
							<dd>
								<EmployeeTenantList
									tenants={memberTenants()}
									contactTenants={employee()?.contact_tenants ?? []}
								/>
							</dd>
						</dl>
					</section>
					<SpecSheetComments text={employee()?.comments} />
				</section>
			</DetailShell>
			<div class="detail-sections">
				<DeviceDropSection
					id="employee-devices"
					label={t('employee.personalDevices')}
					place={personalPlace()}
					drag={drag}
				>
					<div class="card-header">
						<h3>
							{t('employee.personalDevices')}{' '}
							<span class="badge">{(devices() ?? []).length}</span>
						</h3>
					</div>
					<Show when={!can('edit') || devices.loading || devices()?.length !== 0}>
						<RelatedPreview
							rows={devices() ?? []}
							loading={devices.loading}
							all
							columnLines
							noun="noun.device"
							emptyText={t('employee.noDevices')}
							columns={personalColumns}
						/>
					</Show>
					<Show when={can('edit') && employee()}>
						{(row: () => { id: number; name: string }): JSX.Element => (
							<AssignDeviceButton
								target={{ kind: 'employee', id: row().id, name: row().name }}
								tenantId={tenantId()}
								setError={setError}
							/>
						)}
					</Show>
				</DeviceDropSection>
				<For each={employee()?.desks ?? []}>
					{(desk: { id: number; name: string }): JSX.Element => (
						<DeskDevicesSection
							desk={desk}
							columns={deviceColumns}
							drag={drag}
							tenants={tenants()}
							setError={setError}
						/>
					)}
				</For>
			</div>

			<InlineError message={error()} />
		</div>
	)
}

const DeskIcon = locationTypeIcon('desk')

/** The employee's conex login as a pill: its role, linking to the user; marked when locked. */
function AccountPill(props: { account: UserJson }): JSX.Element {
	return (
		<span>
			<a
				class="badge login-pill"
				classList={{ 'badge-inactive': !props.account.active }}
				href={`/users/${props.account.id}/edit`}
				title={t('employee.account')}
			>
				<IconKey size={12} aria-hidden="true" />
				<span class="visually-hidden">{t('employee.account')}:</span>
				{props.account.role_name}
				<Show when={!props.account.active}> · {t('user.inactive')}</Show>
			</a>
		</span>
	)
}

/** Devices at a desk, in it or below it; one loader, so the count and table share the query. */
const fetch_desk_devices = (desk: number): ReturnType<typeof fetch_devices> =>
	fetch_devices({ desk })

/** Element id of the device table of a desk. */
const deskDevicesId = (desk: number): string => `desk-devices-${desk}`

/** Number of devices at a desk, linking to them in the device list. */
function DeskDeviceCount(props: { desk: number; setError: Setter<string | null> }): JSX.Element {
	const [devices] = createRowsFor(() => props.desk, fetch_desk_devices, props.setError)
	const count = (): number => (devices() ?? []).length
	return (
		<Show when={!devices.loading}>
			<a href={`/devices?desk=${props.desk}`}>{tp('employee.deviceCount', count())}</a>
		</Show>
	)
}

/** Devices at one desk of the employee (in it or below it): used, not assigned. */
function DeskDevicesSection(props: {
	desk: { id: number; name: string }
	columns: (from: () => DevicePlace | undefined) => DataTableColumn<DeviceListItem>[]
	drag: DeviceDrag
	tenants: TenantRow[] | undefined
	setError: Setter<string | null>
}): JSX.Element {
	const [devices] = createRowsFor(() => props.desk.id, fetch_desk_devices, props.setError)
	const [location] = createRecord(
		() => can('edit') && props.desk.id,
		fetch_location,
		props.setError,
	)
	const place = (): DevicePlace => {
		const tenant = location()?.tenant_id
		return {
			target: { kind: 'desk', id: props.desk.id, name: props.desk.name },
			tenantIds: typeof tenant === 'number' ? [tenant] : [],
			tenantNames: (props.tenants ?? [])
				.filter((row) => row.id === tenant)
				.map((row) => row.name),
		}
	}
	const columns = props.columns(place)
	return (
		<DeviceDropSection
			id={deskDevicesId(props.desk.id)}
			label={`${t('employee.deskDevices')} ${props.desk.name}`}
			place={place()}
			drag={props.drag}
		>
			<div class="card-header">
				<h3>
					{t('employee.deskDevices')}{' '}
					<a href={`/locations/${props.desk.id}`}>{props.desk.name}</a>{' '}
					<span class="badge">{(devices() ?? []).length}</span>
				</h3>
			</div>
			<Show when={!can('edit') || devices.loading || devices()?.length !== 0}>
				<RelatedPreview
					rows={devices() ?? []}
					loading={devices.loading}
					all
					columnLines
					noun="noun.device"
					emptyText={t('employee.noDeskDevices')}
					columns={columns}
				/>
			</Show>
			<Show when={can('edit')}>
				<AssignDeviceButton
					target={{ kind: 'desk', id: props.desk.id, name: props.desk.name }}
					tenantId={location()?.tenant_id}
					setError={props.setError}
				/>
			</Show>
		</DeviceDropSection>
	)
}
