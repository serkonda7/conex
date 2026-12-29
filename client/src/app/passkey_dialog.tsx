import { Result } from 'better-result'
import { createSignal, type JSX } from 'solid-js'
import { add_passkey } from '../api/passkeys'
import { InlineError } from '../components/feedback'
import { TextField } from '../components/form'
import { Modal, ModalFormActions } from '../components/modal'
import { t } from '../i18n'
import { shortUserAgent } from '../lib/user_agent'

/** Adds a passkey to the signed-in account: name and password, then the browser's prompt. */
export function PasskeyDialog(props: { on_added: () => void; on_close: () => void }): JSX.Element {
	const [name, setName] = createSignal(shortUserAgent(navigator.userAgent).slice(0, 100))
	const [password, setPassword] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)
	const [submitting, setSubmitting] = createSignal(false)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setError(null)
		setSubmitting(true)
		const res = await add_passkey(name().trim(), password())
		setSubmitting(false)
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		props.on_added()
	}

	return (
		<Modal title={t('passkey.add')} on_close={props.on_close}>
			<form class="form-stacked" onSubmit={handleSave}>
				<TextField
					id="passkey-name"
					label={t('common.name')}
					value={name()}
					onInput={setName}
					maxLength={100}
					autocomplete="off"
					required
				/>
				<TextField
					id="passkey-current-password"
					label={t('account.currentPassword')}
					type="password"
					value={password()}
					onInput={setPassword}
					autocomplete="current-password"
					required
					autofocus
				/>
				<ModalFormActions
					disabled={!name().trim() || !password() || submitting()}
					submitLabel={t('passkey.add')}
					on_close={props.on_close}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
