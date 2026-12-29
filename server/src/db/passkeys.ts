/**
 * Passkeys (WebAuthn): an account signs in with a credential of its device,
 * password manager or security key instead of its password. They are
 * discoverable (no username needed) and always verify the user (PIN or
 * biometrics), so they stand in for the password rather than add to it.
 * SimpleWebAuthn does the protocol; this module keeps challenges and keys.
 */
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { Result } from 'better-result'
import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import type { PasskeyCreate, PasskeyJson, PasskeyLogin } from 'shared/src/schemas'
import { getConfig } from '../config'
import { passkey_challenges, passkeys, users } from '../schema'
import type { User } from '../types'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { NotFoundError, ValidationError } from './errors'
import { insertedRow, tryWrite } from './list'
import { getUserById } from './users'

/** Name shown by the browser and stored with the passkey. */
const RP_NAME = 'CoNex'

/** How long the user may take to answer the browser's prompt. */
const CHALLENGE_TTL_S = 5 * 60

const PASSKEY_COLUMNS: {
	id: typeof passkeys.id
	name: typeof passkeys.name
	created_at: typeof passkeys.created_at
	last_used_at: typeof passkeys.last_used_at
} = {
	id: passkeys.id,
	name: passkeys.name,
	created_at: passkeys.created_at,
	last_used_at: passkeys.last_used_at,
}

/** The site passkeys belong to: its origin, and the hostname they are bound to. */
interface RelyingParty {
	origin: string
	rpID: string
}

/**
 * `frontendUrl` when configured, else the origin of the requesting page. The
 * fallback cannot be abused by a foreign site: browsers only offer it
 * passkeys created for its own hostname.
 */
function relyingParty(requestOrigin: string | undefined): Result<RelyingParty, Error> {
	const base = getConfig().frontendUrl?.trim() || requestOrigin
	const url = base ? URL.parse(base) : null
	if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
		return Result.err(new ValidationError('Passkeys need a valid frontendUrl'))
	}
	return Result.ok({ origin: url.origin, rpID: url.hostname })
}

/** Remembers an issued challenge; `userId` null = sign-in. */
async function storeChallenge(challenge: string, userId: number | null): Promise<void> {
	await getDb()
		.insert(passkey_challenges)
		.values({ challenge, user_id: userId, expires_at: nowSeconds() + CHALLENGE_TTL_S })
}

/** True once per live challenge issued for the same purpose: using it deletes it. */
async function consumeChallenge(challenge: string, userId: number | null): Promise<boolean> {
	const rows = await getDb()
		.delete(passkey_challenges)
		.where(
			and(
				eq(passkey_challenges.challenge, challenge),
				gt(passkey_challenges.expires_at, nowSeconds()),
				userId === null
					? isNull(passkey_challenges.user_id)
					: eq(passkey_challenges.user_id, userId),
			),
		)
		.returning({ challenge: passkey_challenges.challenge })
	return rows.length > 0
}

export async function listPasskeys(userId: number): Promise<PasskeyJson[]> {
	return await getDb()
		.select(PASSKEY_COLUMNS)
		.from(passkeys)
		.where(eq(passkeys.user_id, userId))
		.orderBy(asc(passkeys.created_at), asc(passkeys.id))
}

/** Options for the browser to create a passkey for `user`. */
export async function passkeyRegistrationOptions(
	user: User,
	requestOrigin: string | undefined,
): Promise<Result<PublicKeyCredentialCreationOptionsJSON, Error>> {
	const rp = relyingParty(requestOrigin)
	if (Result.isError(rp)) {
		return rp
	}
	const existing = await getDb()
		.select({ id: passkeys.credential_id, transports: passkeys.transports })
		.from(passkeys)
		.where(eq(passkeys.user_id, user.id))
	const options = await generateRegistrationOptions({
		rpName: RP_NAME,
		rpID: rp.value.rpID,
		userName: user.username,
		userDisplayName: user.username,
		// Stable per account, so a new passkey replaces a stale one on the same device.
		userID: new TextEncoder().encode(`conex-user-${user.id}`),
		timeout: CHALLENGE_TTL_S * 1000,
		excludeCredentials: existing,
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
	})
	await storeChallenge(options.challenge, user.id)
	return Result.ok(options)
}

/** Verifies the created credential and stores it as a passkey of `userId`. */
export async function createPasskey(
	userId: number,
	input: PasskeyCreate,
	requestOrigin: string | undefined,
): Promise<Result<PasskeyJson, Error>> {
	const rp = relyingParty(requestOrigin)
	if (Result.isError(rp)) {
		return rp
	}
	const verified = await Result.tryPromise(() =>
		verifyRegistrationResponse({
			response: input.response,
			expectedChallenge: (challenge: string) => consumeChallenge(challenge, userId),
			expectedOrigin: rp.value.origin,
			expectedRPID: rp.value.rpID,
		}),
	)
	if (Result.isError(verified) || !verified.value.verified) {
		return Result.err(new ValidationError('The passkey could not be verified'))
	}
	const { credential } = verified.value.registrationInfo
	return await tryWrite(
		async () =>
			insertedRow(
				await getDb()
					.insert(passkeys)
					.values({
						user_id: userId,
						name: input.name,
						credential_id: credential.id,
						public_key: Buffer.from(credential.publicKey).toString('base64url'),
						counter: credential.counter,
						transports: input.response.response.transports,
						created_at: nowSeconds(),
					})
					.returning(PASSKEY_COLUMNS),
			),
		'This passkey is already registered',
	)
}

/** Removes a passkey of `userId`; it can no longer sign in. */
export async function deletePasskey(
	userId: number,
	id: number,
): Promise<Result<PasskeyJson, Error>> {
	const [row] = await getDb()
		.delete(passkeys)
		.where(and(eq(passkeys.id, id), eq(passkeys.user_id, userId)))
		.returning(PASSKEY_COLUMNS)
	return row ? Result.ok(row) : Result.err(new NotFoundError('Passkey not found'))
}

/** Removes every passkey of `userId` (after an admin's password reset). */
export async function deleteUserPasskeys(userId: number): Promise<void> {
	await getDb().delete(passkeys).where(eq(passkeys.user_id, userId))
}

/** Options for the browser to sign in with any passkey it holds for this site. */
export async function passkeyLoginOptions(
	requestOrigin: string | undefined,
): Promise<Result<PublicKeyCredentialRequestOptionsJSON, Error>> {
	const rp = relyingParty(requestOrigin)
	if (Result.isError(rp)) {
		return rp
	}
	const options = await generateAuthenticationOptions({
		rpID: rp.value.rpID,
		timeout: CHALLENGE_TTL_S * 1000,
		userVerification: 'required',
	})
	await storeChallenge(options.challenge, null)
	return Result.ok(options)
}

/** Outcome of a passkey sign-in: the claimed passkey, and its account once verified. */
export interface PasskeyLoginOutcome {
	/** The passkey the browser named, even if verification failed; null = unknown. */
	passkey: { name: string; user_id: number; username: string } | null
	/** Null unless the signature was verified. */
	user: User | null
}

/** Verifies a signed sign-in challenge and records the passkey's use. */
export async function verifyPasskeyLogin(
	response: PasskeyLogin['response'],
	requestOrigin: string | undefined,
): Promise<PasskeyLoginOutcome> {
	const [passkey] = await getDb()
		.select({
			id: passkeys.id,
			name: passkeys.name,
			user_id: passkeys.user_id,
			username: users.username,
			credential_id: passkeys.credential_id,
			public_key: passkeys.public_key,
			counter: passkeys.counter,
		})
		.from(passkeys)
		.innerJoin(users, eq(users.id, passkeys.user_id))
		.where(eq(passkeys.credential_id, response.id))
	const rp = relyingParty(requestOrigin)
	if (!passkey || Result.isError(rp)) {
		return { passkey: passkey ?? null, user: null }
	}
	const verified = await Result.tryPromise(() =>
		verifyAuthenticationResponse({
			response,
			expectedChallenge: (challenge: string) => consumeChallenge(challenge, null),
			expectedOrigin: rp.value.origin,
			expectedRPID: rp.value.rpID,
			credential: {
				id: passkey.credential_id,
				publicKey: new Uint8Array(Buffer.from(passkey.public_key, 'base64url')),
				counter: passkey.counter,
			},
		}),
	)
	if (Result.isError(verified) || !verified.value.verified) {
		return { passkey, user: null }
	}
	await getDb()
		.update(passkeys)
		.set({
			counter: verified.value.authenticationInfo.newCounter,
			last_used_at: nowSeconds(),
		})
		.where(eq(passkeys.id, passkey.id))
	return { passkey, user: await getUserById(passkey.user_id) }
}
