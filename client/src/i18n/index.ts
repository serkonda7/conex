/**
 * Minimal typed localization. `en` is the source of truth for message keys;
 * every other locale must provide the exact same key set (enforced by the
 * `Messages` type). Placeholders use `{name}` syntax, plurals use sibling
 * `<key>.one` / `<key>.other` entries resolved through `Intl.PluralRules`.
 *
 * The active locale is a reactive signal persisted to localStorage
 * (`conex:locale`), defaulting to German. `t`/`tp` read the signal, so JSX
 * expressions using them update on switch; labels computed once in page
 * bodies (table columns, …) refresh through the locale-keyed remount in
 * `app/App.tsx`.
 *
 * Each dictionary is its own chunk, loaded on demand: `index.tsx` awaits
 * `initLocale` before rendering, and `setLocale` switches once the target's
 * dictionary is there.
 */
import { Result } from 'better-result'
import { createSignal } from 'solid-js'
import type { Messages } from './en'

export type Locale = 'en' | 'de'

export type MessageKey = keyof Messages

/** Base keys that have both a `.one` and an `.other` variant. */
export type PluralKey = {
	[K in MessageKey]: K extends `${infer B}.other`
		? `${B}.one` extends MessageKey
			? B
			: never
		: never
}[MessageKey]

export type MessageParams = Record<string, string | number>

const LOCALES: readonly Locale[] = ['en', 'de']

const STORAGE_KEY = 'conex:locale'

/** Default UI language; German keeps first visits matching previous builds. */
const DEFAULT_LOCALE: Locale = 'de'

function isLocale(value: unknown): value is Locale {
	return value === 'en' || value === 'de'
}

/** Stored preference, or the default when unset or unreadable. */
function initialLocale(): Locale {
	try {
		if (typeof window !== 'undefined') {
			const stored = window.localStorage.getItem(STORAGE_KEY)
			if (isLocale(stored)) {
				return stored
			}
		}
	} catch {
		// Storage unavailable (private mode, …): fall through to the default.
	}
	return DEFAULT_LOCALE
}

const [locale, setLocaleState] = createSignal<Locale>(initialLocale())

if (typeof document !== 'undefined') {
	document.documentElement.lang = locale()
}

/** Reactive active UI language. */
export { locale }

const loaders: Record<Locale, () => Promise<Messages>> = {
	en: async () => (await import('./en')).en,
	de: async () => (await import('./de')).de,
}

/** The dictionaries loaded so far. */
const dictionaries: Partial<Record<Locale, Messages>> = {}

async function loadLocale(loc: Locale): Promise<void> {
	dictionaries[loc] ??= await loaders[loc]()
}

/** Loads the active locale's dictionary; await it before rendering. */
export function initLocale(): Promise<void> {
	return loadLocale(locale())
}

/** Counts the switches, so that of rapid ones only the last applies. */
let switches = 0

/**
 * Switches the UI language once its dictionary is loaded, persists the choice
 * and updates `<html lang>`. A failed load keeps the current language.
 * `persist: false` only changes this tab (e.g. the language of a document).
 */
export async function setLocale(next: Locale, { persist = true } = {}): Promise<void> {
	if (!isLocale(next)) {
		return
	}
	const current = ++switches
	const loaded = await Result.tryPromise(() => loadLocale(next))
	if (Result.isError(loaded) || current !== switches) {
		return
	}
	setLocaleState(next)
	try {
		if (persist && typeof window !== 'undefined') {
			window.localStorage.setItem(STORAGE_KEY, next)
		}
	} catch {
		// The choice still applies to the session when it cannot persist.
	}
	if (typeof document !== 'undefined') {
		document.documentElement.lang = next
	}
}

/** Language `<select>` options with native names (stable across locales). */
export function localeOptions(): { value: Locale; label: string }[] {
	return LOCALES.map((value) => ({
		value,
		label: t(`app.languageName.${value}` as MessageKey),
	}))
}

const pluralRulesCache = new Map<Locale, Intl.PluralRules>()

function pluralRulesFor(loc: Locale): Intl.PluralRules {
	let rules = pluralRulesCache.get(loc)
	if (!rules) {
		rules = new Intl.PluralRules(loc)
		pluralRulesCache.set(loc, rules)
	}
	return rules
}

function interpolate(template: string, params: MessageParams | undefined): string {
	if (params === undefined) {
		return template
	}
	return template.replace(/\{(\w+)\}/g, (match: string, name: string): string => {
		const value = params[name]
		return value === undefined ? match : String(value)
	})
}

/** Translates `key` into the active locale, substituting `{param}` placeholders. */
export function t(key: MessageKey, params?: MessageParams): string {
	return interpolate(dictionaries[locale()]?.[key] ?? key, params)
}

/** Translates a plural message; `{count}` is available as a placeholder. */
export function tp(key: PluralKey, count: number, params?: MessageParams): string {
	const form = pluralRulesFor(locale()).select(count) === 'one' ? 'one' : 'other'
	return t(`${key}.${form}` as MessageKey, { count, ...params })
}
