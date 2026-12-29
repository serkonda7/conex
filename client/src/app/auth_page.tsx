/**
 * Sign-in gate: the login form (password or passkey), or the first-run form that creates the
 * admin account on a fresh database.
 */

import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { IconFingerprint, IconInfoCircle } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { InputEventAndTarget } from 'shared/src/types'
import { createSignal, type JSX, onMount, Show } from 'solid-js'
import { fetchMe, login, type SessionUser, setupAdmin } from '../api/auth'
import { login_with_passkey } from '../api/passkeys'
import { InlineError } from '../components/feedback'
import { IconLabel } from '../components/icon_label'
import { t } from '../i18n'

export const APP_TITLE = 'CoNex'

/** Placeholder-labelled input with a visually hidden `<label>`. */
function AuthInput(props: {
	id: string
	label: string
	type: 'text' | 'password'
	autocomplete: string
	autofocus?: boolean
	value: string
	onInput: (value: string) => void
}): JSX.Element {
	let input: HTMLInputElement | undefined
	// The `autofocus` attribute only applies on page load, not after logout.
	onMount(() => {
		if (props.autofocus === true) {
			input?.focus()
		}
	})
	return (
		<>
			<label class="visually-hidden" for={props.id}>
				{props.label}
			</label>
			<input
				ref={input}
				id={props.id}
				type={props.type}
				placeholder={props.label}
				aria-label={props.label}
				required
				value={props.value}
				onInput={(e: InputEventAndTarget) => props.onInput(e.currentTarget.value)}
				autocomplete={props.autocomplete}
			/>
		</>
	)
}

/** Centered page with the app icon and title above the form. */
function AuthShell(props: { children: JSX.Element }): JSX.Element {
	return (
		<main class="app-content app-content--centered">
			<div class="app-auth">
				<div class="app-header">
					<h1 class="app-auth-title">
						<img
							src={`${import.meta.env.BASE_URL}conex-icon.svg`}
							alt=""
							class="app-auth-icon"
							width="32"
							height="32"
						/>
						{APP_TITLE}
					</h1>
				</div>
				{props.children}
			</div>
		</main>
	)
}

export function LoginPage(props: {
	/** A newer login of the same account ended the previous session. */
	replaced?: boolean
	onLogin: (user: SessionUser) => void
}): JSX.Element {
	const [username, setUsername] = createSignal('')
	const [password, setPassword] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)
	const [prompting, setPrompting] = createSignal(false)

	onMount(() => {
		document.title = APP_TITLE
	})

	async function handleLogin(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setError(null)
		const res = await login(username(), password())
		if (Result.isError(res)) {
			setError(res.error.message)
			return
		}
		setPassword('')
		const fallback: SessionUser = {
			username: username().trim(),
			role: { id: 0, name: '' },
			permissions: [],
			tenant_ids: null,
			employee_id: null,
			view_as: null,
		}
		props.onLogin((await fetchMe()) ?? fallback)
	}

	async function handlePasskey(): Promise<void> {
		setError(null)
		setPrompting(true)
		const res = await login_with_passkey()
		const user = Result.isOk(res) ? await fetchMe() : null
		setPrompting(false)
		if (user === null) {
			setError(Result.isError(res) ? res.error.message : t('api.signInFailed'))
			return
		}
		props.onLogin(user)
	}

	return (
		<AuthShell>
			<Show when={props.replaced === true}>
				<div class="auth-notice" role="status">
					<IconInfoCircle size={18} aria-hidden="true" />
					<span>{t('auth.sessionReplaced')}</span>
				</div>
			</Show>
			<form onSubmit={handleLogin}>
				<AuthInput
					id="login-username"
					label={t('auth.usernameOrEmail')}
					type="text"
					autocomplete="username"
					autofocus
					value={username()}
					onInput={setUsername}
				/>
				<AuthInput
					id="login-password"
					label={t('auth.password')}
					type="password"
					autocomplete="current-password"
					value={password()}
					onInput={setPassword}
				/>
				<button type="submit">{t('auth.login')}</button>
				<Show when={browserSupportsWebAuthn()}>
					<button
						type="button"
						class="btn-outline"
						disabled={prompting()}
						onClick={() => void handlePasskey()}
					>
						<IconLabel icon={IconFingerprint}>{t('passkey.login')}</IconLabel>
					</button>
				</Show>
				<InlineError message={error()} alert />
			</form>
		</AuthShell>
	)
}

export function SetupPage(props: {
	onDone: (user: SessionUser) => void
	/** Another request finished setup first: fall back to the login form. */
	onAlreadyDone: () => void
}): JSX.Element {
	const [username, setUsername] = createSignal('')
	const [password, setPassword] = createSignal('')
	const [confirm, setConfirm] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)

	function invalid(name: string): string | null {
		if (!name) {
			return t('auth.usernameRequired')
		}
		if (!password()) {
			return t('auth.passwordRequired')
		}
		return password() === confirm() ? null : t('auth.passwordMismatch')
	}

	async function handleSetup(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const name = username().trim()
		const problem = invalid(name)
		setError(problem)
		if (problem !== null) {
			return
		}
		const res = await setupAdmin(name, password())
		if (Result.isError(res)) {
			// A 409 means another request finished setup first.
			if (res.error.message.toLowerCase().includes('already completed')) {
				props.onAlreadyDone()
			}
			setError(res.error.message)
			return
		}
		props.onDone(
			(await fetchMe()) ?? {
				username: name,
				role: { id: 0, name: '' },
				permissions: [],
				tenant_ids: null,
				employee_id: null,
				view_as: null,
			},
		)
	}

	return (
		<AuthShell>
			<section aria-label={t('auth.setup')}>
				<h2>{t('auth.welcome')}</h2>
				<p class="page-subtitle">{t('auth.setupIntro')}</p>
				<form onSubmit={handleSetup}>
					<AuthInput
						id="setup-username"
						label={t('auth.adminUsername')}
						type="text"
						autocomplete="username"
						value={username()}
						onInput={setUsername}
					/>
					<AuthInput
						id="setup-password"
						label={t('auth.password')}
						type="password"
						autocomplete="new-password"
						value={password()}
						onInput={setPassword}
					/>
					<AuthInput
						id="setup-confirm"
						label={t('auth.confirmPassword')}
						type="password"
						autocomplete="new-password"
						value={confirm()}
						onInput={setConfirm}
					/>
					<button type="submit">{t('auth.createAdmin')}</button>
					<InlineError message={error()} alert />
				</form>
			</section>
		</AuthShell>
	)
}
