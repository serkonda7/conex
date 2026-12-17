/**
 * Where to go after the tenant context changed: the new home page when
 * `current` is a dashboard page (`/tenants` or `/tenants/:id`) other than it,
 * else null (stay). Query and hash of `current` are ignored.
 */
export function dashboardSwitchTarget(current: string, home: string): string | null {
	const base = (current.split(/[?#]/)[0] ?? '').replace(/\/$/, '')
	if (!/^\/tenants(\/\d+)?$/.test(base) || base === home) {
		return null
	}
	return home
}
