/** Microsoft 365 connection and consent on a tenant's detail page. */
import { IconCopy, IconUnlink } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { createSignal, type JSX, Show } from 'solid-js'
import {
	connect_m365_tenant,
	fetch_integrations,
	fetch_m365_consent_link,
	fetch_m365_tenants,
	fetch_tenant_integration,
	type IntegrationJson,
	type M365ConsentLinkJson,
	type M365TenantJson,
	type TenantIntegrationStatus,
	unlink_external,
} from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { Hint, TextField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t } from '../../i18n'
import { createRecord, createRowsFor, useAction } from '../../lib/resource'
import { canGlobal } from '../../lib/session'
import { formatTime } from '../../lib/time'

/** One link of the tenant status card. */
type TenantLink = TenantIntegrationStatus['links'][number]

/** Fetch state of a consented tenant: its last error, or when it was last read. */
function TenantFetchState(props: { tenant: M365TenantJson }): JSX.Element {
	return (
		<Show
			when={props.tenant.last_error}
			fallback={
				props.tenant.last_ok_at === null
					? '—'
					: t('integration.connectedAt', { time: formatTime(props.tenant.last_ok_at) })
			}
		>
			<span class="text-danger">{props.tenant.last_error}</span>
		</Show>
	)
}

/** The enabled M365 integration, if configured (global managers only). */
function useM365(): () => IntegrationJson | undefined {
	const [integrations] = createRowsFor(() => canGlobal('integrations.manage'), fetch_integrations)
	return () =>
		canGlobal('integrations.manage')
			? (integrations() ?? []).find((i) => i.provider === 'm365' && i.enabled)
			: undefined
}

/**
 * Card on a conex tenant: the Entra tenant it is connected to, or the
 * admin consent link and a manual connect for consent given another way.
 */
export function M365TenantCard(props: { tenantId: number }): JSX.Element {
	const m365 = useM365()
	const [error, setError] = createSignal<string | null>(null)
	const [consent, setConsent] = createSignal<M365ConsentLinkJson | null>(null)
	const [manual, setManual] = createSignal('')
	const [copied, setCopied] = createSignal(false)
	const action = useAction(setError)
	const [status] = createRecord(
		() => (m365() ? props.tenantId : null),
		(tenant: number) => fetch_tenant_integration('m365', tenant),
		setError,
	)
	const [consented] = createRowsFor(() => m365() !== undefined, fetch_m365_tenants, setError)
	const link = (): TenantLink | null => status()?.links[0] ?? null
	const entra = (): M365TenantJson | undefined =>
		consented()?.find((row) => row.ms_tenant_id === link()?.link.external_id)

	async function handleConsentLink(): Promise<void> {
		setCopied(false)
		setError(null)
		const res = await fetch_m365_consent_link(props.tenantId)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		setConsent(res.value)
	}

	async function handleCopy(url: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(url)
			setCopied(true)
		} catch {
			setError(t('m365.copyFailed'))
		}
	}

	async function handleConnect(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const value = manual().trim()
		if (value === '') {
			return
		}
		if (await action.run(() => connect_m365_tenant(props.tenantId, value))) {
			setManual('')
			setConsent(null)
		}
	}

	async function handleDisconnect(): Promise<void> {
		const current = link()
		if (!current || !window.confirm(t('m365.confirmDisconnect'))) {
			return
		}
		await action.run(() => unlink_external('m365', current.link.id))
	}

	return (
		<Show when={m365()}>
			<section class="card" aria-labelledby="tenant-m365">
				<div class="card-header">
					<h3 id="tenant-m365">{t('provider.m365')}</h3>
				</div>
				<Show
					when={link()}
					fallback={
						<>
							<p>{t('m365.notConnected')}</p>
							<div class="form-actions">
								<button type="button" onClick={() => void handleConsentLink()}>
									{t('m365.createConsentLink')}
								</button>
							</div>
							<Show when={consent()}>
								{(current: () => M365ConsentLinkJson) => (
									<div>
										<p>
											<a
												href={current().url}
												target="_blank"
												rel="noopener noreferrer"
											>
												{t('m365.openConsentLink')}
											</a>{' '}
											<button
												type="button"
												class="btn-small"
												onClick={() => void handleCopy(current().url)}
											>
												<IconLabel icon={IconCopy}>
													{copied()
														? t('common.copied')
														: t('m365.copyConsentLink')}
												</IconLabel>
											</button>
										</p>
										<Hint>
											{t('m365.consentLinkHint', {
												date: formatTime(current().expires_at),
												uri: current().redirect_uri,
											})}
										</Hint>
									</div>
								)}
							</Show>
							<form onSubmit={(e: SubmitEvent) => void handleConnect(e)}>
								<TextField
									id={`m365-manual-${props.tenantId}`}
									label={t('m365.manualConnect')}
									placeholder="contoso.onmicrosoft.com"
									maxLength={253}
									autocomplete="off"
									value={manual()}
									onInput={setManual}
									hint={<Hint>{t('m365.manualConnectHint')}</Hint>}
								/>
								<div class="form-actions">
									<button
										type="submit"
										disabled={action.pending() || manual().trim() === ''}
									>
										{action.pending() ? t('m365.checking') : t('m365.check')}
									</button>
								</div>
							</form>
						</>
					}
				>
					{(current: () => TenantLink) => (
						<>
							<dl class="detail-grid">
								<dt>{t('m365.entraTenant')}</dt>
								<dd>
									{current().external?.name ?? current().link.external_id}{' '}
									<small class="text-muted">{current().link.external_id}</small>
								</dd>
								<Show when={entra()?.default_domain}>
									<dt>{t('m365.defaultDomain')}</dt>
									<dd>{entra()?.default_domain}</dd>
								</Show>
								<Show when={entra()}>
									{(row: () => M365TenantJson) => (
										<>
											<dt>{t('integration.lastSync')}</dt>
											<dd>
												<TenantFetchState tenant={row()} />
											</dd>
										</>
									)}
								</Show>
							</dl>
							<div class="form-actions">
								<button
									type="button"
									class="btn-danger"
									disabled={action.pending()}
									onClick={() => void handleDisconnect()}
								>
									<IconLabel icon={IconUnlink}>{t('m365.disconnect')}</IconLabel>
								</button>
							</div>
						</>
					)}
				</Show>
				<InlineError message={error()} />
			</section>
		</Show>
	)
}
