/**
 * Global settings API wrappers (`settings.manage`): the settings row and the
 * AI model list. Errors surface as `Result.err` with the
 * server's `{ error }` message.
 */
import type { Result } from 'better-result'
import type { AiModelJson, GlobalSettingsJson, GlobalSettingsUpdate } from 'shared/src/types'
import { t } from '../i18n'
import { client, to_result } from './client'

export type { AiModelJson, GlobalSettingsJson }

const api: (typeof client)['global-settings'] = client['global-settings']

export async function fetch_global_settings(): Promise<Result<GlobalSettingsJson, Error>> {
	const res = await api.$get()
	return to_result<GlobalSettingsJson>(res, t('globalSettings.loadFailed'))
}

export async function save_global_settings(
	input: GlobalSettingsUpdate,
): Promise<Result<GlobalSettingsJson, Error>> {
	const res = await api.$patch({ json: input })
	return to_result<GlobalSettingsJson>(res, t('globalSettings.saveFailed'))
}

/** Uploads the MSP logo, replacing the current one. */
export async function upload_msp_logo(file: File): Promise<Result<GlobalSettingsJson, Error>> {
	const res = await api.logo.$put({ form: { file } })
	return to_result<GlobalSettingsJson>(res, t('logo.uploadFailed'))
}

export async function remove_msp_logo(): Promise<Result<GlobalSettingsJson, Error>> {
	const res = await api.logo.$delete()
	return to_result<GlobalSettingsJson>(res, t('logo.removeFailed'))
}

/** Models the server's credentials can use. */
export async function fetch_ai_models(): Promise<Result<AiModelJson[], Error>> {
	const res = await api['ai-models'].$get()
	return to_result<AiModelJson[]>(res, t('globalSettings.modelsFailed'))
}
