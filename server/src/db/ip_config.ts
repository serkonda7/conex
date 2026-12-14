import { Result } from 'better-result'
import { type IpMode, ipConfigError, OTHER_PORT_KINDS } from 'shared/src/schemas'
import { ConflictError, ValidationError } from './errors'

/** The address columns of a port (interface or VM network port). */
export interface IpConfig {
	mac: string | null
	ip_mode: IpMode | null
	ip_addresses: string[]
}

export const NO_IP_CONFIG: IpConfig = { mac: null, ip_mode: null, ip_addresses: [] }

/** Patch body fields; `undefined` = unchanged. */
export interface IpConfigInput {
	mac?: string | null | undefined
	ip_mode?: IpMode | null | undefined
	ip_addresses?: string[] | undefined
}

const NOT_A_NETWORK_PORT = 'Only network ports can have a MAC or IP address'

/** Network ports carry addresses; power, display and patch-panel ports do not. */
export function isNetworkPort(kind: string, side: string | null): boolean {
	return side === null && !OTHER_PORT_KINDS.has(kind)
}

/**
 * Address columns a port patch writes (empty when it changes none),
 * merged with the stored config so the IP mode rule holds on the result.
 * Leaving static mode without naming addresses clears them. On a port that
 * is not a network port (`network` false) the input may only clear
 * addresses, and stored ones are cleared (kind changed away from network).
 */
export function resolveIpConfig(
	current: IpConfig,
	input: IpConfigInput,
	network: boolean,
): Result<Partial<IpConfig>, Error> {
	const touched =
		input.mac !== undefined || input.ip_mode !== undefined || input.ip_addresses !== undefined
	if (!network) {
		const sets =
			(input.mac !== undefined && input.mac !== null) ||
			(input.ip_mode !== undefined && input.ip_mode !== null) ||
			(input.ip_addresses !== undefined && input.ip_addresses.length > 0)
		if (sets) {
			return Result.err(new ConflictError(NOT_A_NETWORK_PORT))
		}
		const stored =
			current.mac !== null || current.ip_mode !== null || current.ip_addresses.length > 0
		return Result.ok(stored ? { ...NO_IP_CONFIG } : {})
	}
	if (!touched) {
		return Result.ok({})
	}
	const mode = input.ip_mode !== undefined ? input.ip_mode : current.ip_mode
	let addresses = input.ip_addresses ?? current.ip_addresses
	if (input.ip_addresses === undefined && mode !== 'static') {
		addresses = []
	}
	const violation = ipConfigError(mode, addresses)
	if (violation !== null) {
		return Result.err(new ValidationError(violation))
	}
	const patch: Partial<IpConfig> = {}
	if (input.mac !== undefined) {
		patch.mac = input.mac
	}
	if (mode !== current.ip_mode) {
		patch.ip_mode = mode
	}
	if (addresses.join('\n') !== current.ip_addresses.join('\n')) {
		patch.ip_addresses = addresses
	}
	return Result.ok(patch)
}
