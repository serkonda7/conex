import { WARRANTY_EXPIRING_DAYS } from 'shared/src/schemas'
import { type Locale, locale } from '../i18n'

/** One formatter per locale: building one costs far more than formatting. */
function perLocale<F>(create: (loc: Locale) => F): () => F {
	const cache = new Map<Locale, F>()
	return (): F => {
		const loc = locale()
		let format = cache.get(loc)
		if (!format) {
			format = create(loc)
			cache.set(loc, format)
		}
		return format
	}
}

const dateTimeFormat = perLocale(
	(loc) => new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short' }),
)
const calendarDateFormat = perLocale(
	(loc) => new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeZone: 'UTC' }),
)
const dateFormat = perLocale((loc) => new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }))
const relativeFormat = perLocale(
	(loc) => new Intl.RelativeTimeFormat(loc, { style: 'narrow', numeric: 'auto' }),
)

/** Unix seconds as a short local date/time in the UI language. */
export function formatTime(seconds: number): string {
	return dateTimeFormat().format(new Date(seconds * 1000))
}

/** Unix seconds as a local date (no time) in the UI language. */
export function formatDay(seconds: number): string {
	return dateFormat().format(new Date(seconds * 1000))
}

/** `YYYY-MM-DD` calendar date in the UI language; UTC keeps the day from shifting. */
export function formatDate(date: string): string {
	return calendarDateFormat().format(new Date(date))
}

/** Whether a `YYYY-MM-DD` end-of-life date has passed. */
export function isPastEol(date: string | null | undefined): boolean {
	return Boolean(date) && (date ?? '') < new Date().toISOString().slice(0, 10)
}

/** `expired` after the last warranty day, `expiring` shortly before it, else null. */
export function warrantyState(date: string): 'expired' | 'expiring' | null {
	const today = new Date()
	if (date < today.toISOString().slice(0, 10)) {
		return 'expired'
	}
	today.setUTCDate(today.getUTCDate() + WARRANTY_EXPIRING_DAYS)
	return date <= today.toISOString().slice(0, 10) ? 'expiring' : null
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['day', 86_400],
	['hour', 3600],
	['minute', 60],
]

/** Unix seconds as a narrow relative time (`12 min. ago`), dates after a week. */
export function formatRelative(seconds: number): string {
	const elapsed = Math.max(0, Date.now() / 1000 - seconds)
	if (elapsed >= 7 * 86_400) {
		return dateFormat().format(new Date(seconds * 1000))
	}
	const format = relativeFormat()
	for (const [unit, size] of RELATIVE_UNITS) {
		if (elapsed >= size) {
			return format.format(-Math.floor(elapsed / size), unit)
		}
	}
	return format.format(0, 'minute')
}
