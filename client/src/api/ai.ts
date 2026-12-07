/** AI assistant API wrappers. */
import type { Result } from 'better-result'
import type { AiStatusJson } from 'shared/src/types'
import { t } from '../i18n'
import { client, to_result } from './client'

/** Whether the server's assistant can be offered; needs `ai.use`. */
export async function fetch_ai_status(): Promise<Result<AiStatusJson, Error>> {
	const res = await client.ai.status.$get()
	return to_result<AiStatusJson>(res, t('api.loadAiStatusFailed'))
}
