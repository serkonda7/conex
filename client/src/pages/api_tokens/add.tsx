import { API_TOKEN_DEFAULT_DAYS, API_TOKEN_VALID_DAYS } from 'shared/src/schemas'
import { createSignal, type JSX, Show } from 'solid-js'
import { type ApiTokenCreatedJson, create_api_token } from '../../api/api_tokens'
import { fetch_tenants } from '../../api/tenancy'
import { CopyValue } from '../../components/copy_value'
import { Field, FormPage, Hint, row_options, SelectField, TextField } from '../../components/form'
import { t, tp } from '../../i18n'
import { type FormValues, submit_form, useFormState } from '../../lib/form'
import { createRows } from '../../lib/resource'
import { navigate, parseId } from '../../lib/router'
import { formatDay } from '../../lib/time'

/**
 * /api-tokens/add — new token for an external system (`users.manage`).
 * After creating, the page shows the secret once to copy; it cannot be
 * shown again.
 */
export function ApiTokenAddPage(): JSX.Element {
	const form = useFormState()
	const [name, setName] = createSignal('')
	const [tenantId, setTenantId] = createSignal('')
	const [validDays, setValidDays] = createSignal(String(API_TOKEN_DEFAULT_DAYS))
	const [created, setCreated] = createSignal<ApiTokenCreatedJson | null>(null)
	const [tenants] = createRows(fetch_tenants, form.setError)

	async function handleCreate(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		await submit_form({
			form,
			name: name(),
			save: (values: FormValues) =>
				create_api_token({
					name: values.name,
					tenant_id: parseId(tenantId()),
					valid_days: Number(validDays()),
				}),
			navigateTo: '/api-tokens',
			onSuccess: setCreated,
		})
	}

	return (
		<Show
			when={created()}
			fallback={
				<FormPage
					form={form}
					title={t('apiToken.addTitle')}
					cancelTo="/api-tokens"
					onSubmit={handleCreate}
					singleton
				>
					<TextField
						id="api-token-name"
						label={t('common.name')}
						required
						placeholder={t('apiToken.namePlaceholder')}
						maxLength={200}
						autocomplete="off"
						autofocus
						value={name()}
						onInput={setName}
					/>
					<SelectField
						id="api-token-tenant"
						label={t('entity.tenant.one')}
						value={tenantId()}
						onChange={setTenantId}
						emptyLabel={t('common.allTenants')}
						options={row_options(tenants() ?? [])}
						hint={<Hint>{t('apiToken.tenantHint')}</Hint>}
					/>
					<SelectField
						id="api-token-valid-days"
						label={t('apiToken.validFor')}
						required
						value={validDays()}
						onChange={setValidDays}
						options={API_TOKEN_VALID_DAYS.map((days) => ({
							value: days,
							label: tp('apiToken.days', days),
						}))}
					/>
				</FormPage>
			}
		>
			{(token: () => ApiTokenCreatedJson): JSX.Element => (
				<div class="form-page">
					<h2>{t('apiToken.createdTitle', { name: token().name })}</h2>
					<div class="form-stacked">
						<Field
							label={t('apiToken.secret')}
							hint={
								<Hint>
									{t('apiToken.secretHint')}{' '}
									{t('apiToken.expiresOn', {
										date: formatDay(token().expires_at),
									})}
								</Hint>
							}
						>
							<span class="api-token-secret">
								<CopyValue value={token().token}>
									<code>{token().token}</code>
								</CopyValue>
							</span>
						</Field>
						<div class="form-actions">
							<button type="button" onClick={() => navigate('/api-tokens')}>
								{t('apiToken.done')}
							</button>
						</div>
					</div>
				</div>
			)}
		</Show>
	)
}
