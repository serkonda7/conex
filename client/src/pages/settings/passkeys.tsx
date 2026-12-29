import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { IconFingerprint, IconTrash } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { delete_passkey, fetch_passkeys, type PasskeyJson } from '../../api/passkeys'
import { PasskeyDialog } from '../../app/passkey_dialog'
import { InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { t } from '../../i18n'
import { createRows } from '../../lib/resource'
import { formatDay, formatRelative } from '../../lib/time'

/** The signed-in user's passkeys as a row of the authentication settings. */
export function PasskeysRow(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [adding, setAdding] = createSignal(false)
	const [passkeys, { refetch }] = createRows(fetch_passkeys, setError)

	async function handleDelete(passkey: PasskeyJson): Promise<void> {
		if (!window.confirm(t('passkey.confirmDelete', { name: passkey.name }))) {
			return
		}
		const res = await delete_passkey(passkey.id)
		setError(Result.isError(res) ? res.error.message : null)
		await refetch()
	}

	return (
		<>
			<dt>
				{t('passkey.title')}
				<span class="settings-hint">
					{t(browserSupportsWebAuthn() ? 'passkey.hint' : 'passkey.unsupported')}
				</span>
			</dt>
			<dd>
				<Show when={passkeys()?.length}>
					<ul class="settings-passkeys">
						<For each={passkeys()}>
							{(passkey: PasskeyJson): JSX.Element => (
								<li>
									<span>
										{passkey.name}
										<span class="settings-hint">
											{t('passkey.created', {
												date: formatDay(passkey.created_at),
											})}
											{' · '}
											{passkey.last_used_at === null
												? t('passkey.neverUsed')
												: t('passkey.lastUsed', {
														time: formatRelative(passkey.last_used_at),
													})}
										</span>
									</span>
									<button
										type="button"
										class="icon-btn"
										aria-label={t('common.removeValue', {
											value: passkey.name,
										})}
										title={t('common.remove')}
										onClick={() => void handleDelete(passkey)}
									>
										<IconTrash size={16} aria-hidden="true" />
									</button>
								</li>
							)}
						</For>
					</ul>
				</Show>
				<Show when={browserSupportsWebAuthn()}>
					<button type="button" onClick={() => setAdding(true)}>
						<IconLabel icon={IconFingerprint}>{t('passkey.add')}</IconLabel>
					</button>
				</Show>
				<InlineError message={error()} alert />
				<Show when={adding()}>
					<PasskeyDialog
						on_added={() => {
							setAdding(false)
							void refetch()
						}}
						on_close={() => setAdding(false)}
					/>
				</Show>
			</dd>
		</>
	)
}
