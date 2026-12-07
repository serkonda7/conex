/**
 * Detects a newer deployment while the app is open: the build writes
 * `version.json` next to `index.html`, and the client compares its `build`
 * with the one it was built as.
 */
import { Result } from 'better-result'
import { createSignal } from 'solid-js'

const [availableBuild, setAvailableBuild] = createSignal<string | null>(null)
const [dismissedBuild, setDismissedBuild] = createSignal<string | null>(null)

/** True once a newer build is deployed and its notice was not dismissed. */
export function updateAvailable(): boolean {
	const build = availableBuild()
	return build !== null && build !== dismissedBuild()
}

/** Hides the notice until yet another build is deployed. */
export function dismissUpdate(): void {
	setDismissedBuild(availableBuild())
}

async function fetchDeployedBuild(): Promise<Result<string, Error>> {
	return Result.tryPromise({
		try: async () => {
			const res = await fetch(`${import.meta.env.BASE_URL}version.json`, {
				cache: 'no-store',
			})
			if (!res.ok) {
				throw new Error(`version.json: HTTP ${res.status}`)
			}
			const body = (await res.json()) as { build?: unknown }
			if (typeof body.build !== 'string') {
				throw new Error('version.json: missing build')
			}
			return body.build
		},
		catch: (err: unknown) => (err instanceof Error ? err : new Error(String(err))),
	})
}

async function check(): Promise<void> {
	const res = await fetchDeployedBuild()
	// Offline or mid-deploy: try again when the tab is shown next.
	if (Result.isOk(res) && res.value !== __BUILD_ID__) {
		setAvailableBuild(res.value)
	}
}

let started = false

/** Checks on start and whenever the tab becomes visible; production builds only. */
export function startUpdateCheck(): void {
	if (started || !import.meta.env.PROD) {
		return
	}
	started = true
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			void check()
		}
	})
	void check()
}
