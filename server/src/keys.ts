import { hkdfSync } from 'node:crypto'
import { getConfig } from './config'

function derive(info: string, bytes: number): Buffer {
	const appKey = getConfig().auth.appKey
	return Buffer.from(hkdfSync('sha256', appKey, '', info, bytes))
}

/** Last derived signing key with the config it belongs to; every request needs it. */
let signingKey: { appKey: string; version: number; key: string } | null = null

/**
 * Bumping `auth.jwtKeyVersion` rotates the signing key alone — every session is
 * invalidated, but nothing else needs re-encryption.
 */
export function getSigningKey(): string {
	const { appKey, jwtKeyVersion: version } = getConfig().auth
	if (signingKey?.appKey !== appKey || signingKey.version !== version) {
		const key = derive(`conex:jwt:v${version}`, 32).toString('base64')
		signingKey = { appKey, version, key }
	}
	return signingKey.key
}

/**
 * Encrypts stored integration secrets (`integrations/secrets.ts`). Changing
 * `auth.appKey` makes stored secrets unreadable; admins re-enter them.
 */
export function getIntegrationKey(): Buffer {
	return derive('conex:integrations:v1', 32)
}

/** Signs the `state` of M365 admin consent links (`integrations/m365/consent.ts`). */
export function getConsentStateKey(): Buffer {
	return derive('conex:m365-consent:v1', 32)
}
