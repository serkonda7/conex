/** Server health and basic profiling (`GET /health/details`, `settings.manage`). */
import type { Result } from 'better-result'
import type { HealthDetailsJson } from 'shared/src/types'
import { t } from '../i18n'
import { client, to_result } from './client'

export type { HealthDetailsJson }

export async function fetch_health_details(): Promise<Result<HealthDetailsJson, Error>> {
	const res = await client.health.details.$get()
	return to_result<HealthDetailsJson>(res, t('health.loadFailed'))
}
