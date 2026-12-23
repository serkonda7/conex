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
import { type AttachmentUpload, setLogo } from './attachments'
import { getDb } from './connection'
import { nextFreeDeviceId } from './device_ids'
import { errOf, pickDefined, tryWrite } from './list'

/** The stored global settings; every field null until an admin saves one. */
export interface GlobalSettings {
	ai_model: string | null
	ai_variant: string | null
	ai_choices: AiChoiceJson[]
	billing_cutoff: BillingCutoff | null
	/** The MSP logo attachment; null = none uploaded. */
	logo_attachment_id: number | null
	/** Counter of the next free device ID; null = `DEVICE_ID_START`. */
	next_device_id: number | null
	updated_at: number | null
}

const SETTINGS_ID = 1

const EMPTY: GlobalSettings = {
	ai_model: null,
	ai_variant: null,
	ai_choices: [],
	billing_cutoff: null,
	logo_attachment_id: null,
	next_device_id: null,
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
						logo_attachment_id: row.logo_attachment_id,
						next_device_id: row.next_device_id,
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
	const { billing_cutoff, next_device_id, ...rest } = input
	const values = {
		...pickDefined(rest, ['ai_model', 'ai_variant', 'ai_choices']),
		...(billing_cutoff !== undefined && {
			billing_cutoff: billing_cutoff === null ? null : String(billing_cutoff),
		}),
		...(next_device_id !== undefined && {
			next_device_id: next_device_id === null ? null : Number(next_device_id),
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

/**
 * Replaces (`upload`) or removes (`null`) the MSP logo, deleting the previous
 * logo image. Returns the stored settings.
 */
export async function setMspLogo(
	upload: AttachmentUpload | null,
	createdBy: number | null,
): Promise<Result<GlobalSettings, Error>> {
	const set = await setLogo({
		current: lockMspLogo,
		upload,
		created_by: createdBy,
		link: linkMspLogo,
	})
	return Result.isError(set) ? set : getGlobalSettings()
}

/** The MSP logo id, its settings row locked. Runs on the caller's transaction. */
async function lockMspLogo(): Promise<number | null> {
	// The row may not exist yet: create it so there is something to lock.
	await getDb()
		.insert(global_settings)
		.values({ id: SETTINGS_ID, updated_at: nowSeconds() })
		.onConflictDoNothing()
	const [row] = await getDb()
		.select({ logo: global_settings.logo_attachment_id })
		.from(global_settings)
		.where(eq(global_settings.id, SETTINGS_ID))
		.for('update')
	return row?.logo ?? null
}

/** Points the MSP logo at an attachment (`null`: none). Runs on the caller's transaction. */
async function linkMspLogo(id: number | null): Promise<void> {
	const values = { logo_attachment_id: id, updated_at: nowSeconds() }
	await getDb()
		.insert(global_settings)
		.values({ id: SETTINGS_ID, ...values })
		.onConflictDoUpdate({ target: global_settings.id, set: values })
}

/** API shape: the stored values, whether the AI is configured at all, and the next free device ID. */
export async function globalSettingsJson(
	settings: Result<GlobalSettings, Error>,
): Promise<Result<GlobalSettingsJson, Error>> {
	if (Result.isError(settings)) {
		return settings
	}
	return (await nextFreeDeviceId()).map((nextDeviceId) => ({
		...settingsJson(settings.value),
		next_device_id: nextDeviceId,
	}))
}

function settingsJson(settings: GlobalSettings): Omit<GlobalSettingsJson, 'next_device_id'> {
	return {
		ai_model: settings.ai_model,
		ai_variant: settings.ai_variant,
		ai_choices: settings.ai_choices,
		billing_cutoff: settings.billing_cutoff,
		ai_configured: getConfig().ai !== undefined,
		logo_attachment_id: settings.logo_attachment_id,
		updated_at: settings.updated_at,
	}
}
