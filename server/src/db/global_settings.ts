import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type {
	AiChoiceJson,
	BillingCutoff,
	GlobalSettingsJson,
	GlobalSettingsUpdate,
} from 'shared/src/schemas'
import { parseCutoff } from '../billing/period'
import { getConfig } from '../config'
import { global_settings } from '../schema'
import { nowSeconds } from '../util/time'
import { getDb } from './connection'
import { errOf, pickDefined, tryWrite } from './list'

/** The stored global settings; every field null until an admin saves one. */
export interface GlobalSettings {
	ai_model: string | null
	ai_variant: string | null
	ai_choices: AiChoiceJson[]
	billing_cutoff: BillingCutoff | null
	updated_at: number | null
}

const SETTINGS_ID = 1

const EMPTY: GlobalSettings = {
	ai_model: null,
	ai_variant: null,
	ai_choices: [],
	billing_cutoff: null,
	updated_at: null,
}

/** Reads the settings row; defaults when none was saved yet. */
export async function getGlobalSettings(): Promise<Result<GlobalSettings, Error>> {
	try {
		const row = (
			await getDb()
				.select()
				.from(global_settings)
				.where(eq(global_settings.id, SETTINGS_ID))
				.limit(1)
		)[0]
		return Result.ok(
			row
				? {
						ai_model: row.ai_model,
						ai_variant: row.ai_variant,
						ai_choices: row.ai_choices,
						billing_cutoff: parseCutoff(row.billing_cutoff),
						updated_at: row.updated_at,
					}
				: EMPTY,
		)
	} catch (err) {
		return Result.err(errOf(err))
	}
}

/** Writes the given fields (`null` clears one) and returns the new state. */
export async function updateGlobalSettings(
	input: GlobalSettingsUpdate,
): Promise<Result<GlobalSettings, Error>> {
	const { billing_cutoff, ...rest } = input
	const values = {
		...pickDefined(rest, ['ai_model', 'ai_variant', 'ai_choices']),
		...(billing_cutoff !== undefined && {
			billing_cutoff: billing_cutoff === null ? null : String(billing_cutoff),
		}),
		updated_at: nowSeconds(),
	}
	const saved = await tryWrite(() =>
		getDb()
			.insert(global_settings)
			.values({ id: SETTINGS_ID, ...values })
			.onConflictDoUpdate({ target: global_settings.id, set: values }),
	)
	if (Result.isError(saved)) {
		return saved
	}
	return getGlobalSettings()
}

/** API shape: the stored values, and whether the AI is configured at all. */
export function globalSettingsJson(settings: GlobalSettings): GlobalSettingsJson {
	return {
		ai_model: settings.ai_model,
		ai_variant: settings.ai_variant,
		ai_choices: settings.ai_choices,
		billing_cutoff: settings.billing_cutoff,
		ai_configured: getConfig().ai !== undefined,
		updated_at: settings.updated_at,
	}
}
