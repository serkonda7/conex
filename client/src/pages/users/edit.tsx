import { createSignal, type JSX } from 'solid-js'
import type { EmployeeRow } from '../../api/employees'
import { fetch_roles, type RoleJson } from '../../api/roles'
import { fetch_user, type UserJson, update_user } from '../../api/users'
import { FormPage, row_options, SelectField, TextField } from '../../components/form'
import { t } from '../../i18n'
import { id_value, submit_form, useEntityForm } from '../../lib/form'
import { createRows } from '../../lib/resource'
import { parseId } from '../../lib/router'
import {
	EmployeeField,
	employeeOf,
	LoginField,
	loginOf,
	ScopeField,
	scopeError,
	scopeToSave,
	type TenantEntry,
	tenantEntries,
	useAccountData,
} from './account_fields'
import { RoleHint } from './role_hint'

/**
 * /users/:id/edit — employee, role, tenant-scope, and password form
 * (`users.manage`). Linking an employee makes its primary mail address the
 * username and its tenants the account's scope.
 */
export function UserEditPage(props: { id: number }): JSX.Element {
	const [roleId, setRoleId] = createSignal('')
	const [tenants, setTenants] = createSignal<TenantEntry[]>([])
	const [employeeId, setEmployeeId] = createSignal('')
	const [password, setPassword] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_user,
		fill: (row: UserJson) => {
			setRoleId(id_value(row.role_id))
			// Accounts of employees take the employee's tenants instead.
			setTenants(row.employee_id === null ? tenantEntries(row.tenant_ids) : [])
			setEmployeeId(id_value(row.employee_id))
		},
	})
	const [roles] = createRows(fetch_roles)
	const role = (): RoleJson | undefined => roles()?.find((r) => r.id === parseId(roleId()))
	const data = useAccountData(form.setError)
	const employee = (): EmployeeRow | undefined => employeeOf(data, employeeId())

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		await submit_form({
			form,
			name: '',
			optionalName: true,
			validate: () =>
				// Accounts linked before logins followed the mail address may keep theirs.
				employee() && !loginOf(employee()) && employee()?.id !== form.record()?.employee_id
					? t('user.employeeNoMail')
					: parseId(roleId()) === null
						? t('user.selectRole')
						: scopeError(role(), employeeId()),
			save: () =>
				update_user(props.id, {
					role_id: parseId(roleId()) ?? undefined,
					employee_id: parseId(employeeId()),
					tenant_ids: scopeToSave(role(), employeeId(), tenants()),
					...(password() ? { password: password() } : {}),
				}),
			navigateTo: '/users',
		})
	}

	return (
		<FormPage
			form={form}
			title={t('user.editTitle')}
			name={form.record()?.username}
			loadingText={t('user.loadingOne')}
			cancelTo="/users"
			onSubmit={handleSave}
		>
			{/* KeePassXC skips inputs with "search" in an attribute; keep it in this description's id. */}
			<span id="user-edit-picker-search-hint" class="visually-hidden">
				{t('user.pickerSearchHint')}
			</span>
			<EmployeeField
				idPrefix="user-edit"
				data={data}
				employeeId={employeeId()}
				onEmployeeChange={setEmployeeId}
				ownLogin={form.record()?.username}
				autofocus
				describedBy="user-edit-picker-search-hint"
			/>
			<LoginField idPrefix="user-edit" employee={employee()} />
			<SelectField
				id="user-edit-role"
				label={t('entity.role.one')}
				required
				value={roleId()}
				onChange={setRoleId}
				options={row_options(roles() ?? [])}
				describedBy="user-edit-picker-search-hint"
				hint={<RoleHint role={role()} />}
			/>
			<ScopeField
				idPrefix="user-edit"
				data={data}
				role={role()}
				employee={employee()}
				tenants={tenants()}
				onTenantsChange={setTenants}
			/>
			{/* KeePassXC skips inputs whose attributes contain "search"; avoid filling the admin's password. */}
			<TextField
				id="user-edit-password"
				label={t('user.newPassword')}
				type="password"
				class="keepassxc-ignore-search"
				placeholder={t('user.keepPassword')}
				hint={t('user.newPasswordHint')}
				value={password()}
				onInput={setPassword}
				autocomplete="new-password"
			/>
		</FormPage>
	)
}
