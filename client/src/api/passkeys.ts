/** Passkey API wrapper: the browser's WebAuthn prompts and the requests around them. */
import {
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
	startAuthentication,
	startRegistration,
	WebAuthnError,
} from '@simplewebauthn/browser'
import { Result } from 'better-result'
import type { PasskeyJson } from 'shared/src/schemas'
import { t } from '../i18n'
import { api_fetch } from '../lib/query'
import { post_json, to_result } from './client'

export type { PasskeyJson }

/** Message for a failed browser prompt; browsers do not tell a cancel from a timeout. */
function prompt_error(err: unknown): Error {
	const code = err instanceof WebAuthnError ? err.code : null
	switch (code) {
		case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
			return new Error(t('passkey.alreadyRegistered'))
		case 'ERROR_INVALID_DOMAIN':
		case 'ERROR_INVALID_RP_ID':
			return new Error(t('passkey.wrongAddress'))
		default:
			break
	}
	const cancelled =
		err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')
	return new Error(t(cancelled ? 'passkey.cancelled' : 'passkey.failed'))
}

async function prompt<T>(run: () => Promise<T>): Promise<Result<T, Error>> {
	try {
		return Result.ok(await run())
	} catch (err) {
		return Result.err(prompt_error(err))
	}
}

/** Signs in with a passkey the user picks and lets the server set the session cookie. */
export async function login_with_passkey(): Promise<Result<void, Error>> {
	const options = await post_json<PublicKeyCredentialRequestOptionsJSON>(
		'/api/auth/passkey-login/options',
		{},
		t('api.signInFailed'),
		t('api.networkError'),
	)
	if (Result.isError(options)) {
		return options
	}
	const answer = await prompt(() => startAuthentication({ optionsJSON: options.value }))
	if (Result.isError(answer)) {
		return answer
	}
	try {
		const res = await api_fetch('/api/auth/passkey-login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ response: answer.value }),
		})
		// Not `to_result`: its 401 handling is about lost sessions.
		if (res.status === 401) {
			return Result.err(new Error(t('passkey.rejected')))
		}
		return (await to_result<unknown>(res, t('api.signInFailed'))).map(() => undefined)
	} catch {
		return Result.err(new Error(t('api.networkError')))
	}
}

/** The signed-in user's passkeys, oldest first. */
export async function fetch_passkeys(): Promise<Result<PasskeyJson[], Error>> {
	try {
		return await to_result<PasskeyJson[]>(
			await api_fetch('/api/auth/passkeys'),
			t('api.passkeysFailed'),
		)
	} catch {
		return Result.err(new Error(t('api.networkError')))
	}
}

/** Creates a passkey for the signed-in user, re-authenticated by their password. */
export async function add_passkey(
	name: string,
	current_password: string,
): Promise<Result<PasskeyJson, Error>> {
	const options = await post_json<PublicKeyCredentialCreationOptionsJSON>(
		'/api/auth/passkeys/options',
		{ current_password },
		t('passkey.failed'),
		t('api.networkError'),
	)
	if (Result.isError(options)) {
		return options
	}
	const answer = await prompt(() => startRegistration({ optionsJSON: options.value }))
	if (Result.isError(answer)) {
		return answer
	}
	return await post_json<PasskeyJson>(
		'/api/auth/passkeys',
		{ name, response: answer.value },
		t('passkey.failed'),
		t('api.networkError'),
	)
}

export async function delete_passkey(id: number): Promise<Result<void, Error>> {
	try {
		const res = await api_fetch(`/api/auth/passkeys/${id}`, { method: 'DELETE' })
		return (await to_result<unknown>(res, t('api.passkeyDeleteFailed'))).map(() => undefined)
	} catch {
		return Result.err(new Error(t('api.networkError')))
	}
}
