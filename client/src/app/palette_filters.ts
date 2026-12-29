/**
 * Command palette queries as filtered device lists: words naming a module,
 * device role, status, kind or EOL become `/devices` query params, the words
 * naming none the list search ("servers with backup" → role + module).
 * `<key>:<value>` words (`status:active`, `role:server`, `software:veeam`,
 * `warranty:30`) name exactly one filter; without a value they list its choices.
 * `completeQuery` finishes a partly typed key, value or filter name.
 */

import {
	DEVICE_STATUSES,
	MODULE_KEYS,
	WARRANTY_EXPIRING_DAYS,
	WARRANTY_MAX_DAYS,
} from 'shared/src/schemas'
import type { DeviceListKind, DeviceWarrantyFilter } from 'shared/src/types'
import { t } from '../i18n'
import { deviceRoleLabel, deviceStatusLabel, moduleLabel } from '../i18n/labels'

/** `/devices` query params, in the order hrefs list them. */
const DIMENSIONS = ['module', 'role', 'status', 'kind', 'past_eol', 'warranty'] as const

export type FilterDimension = (typeof DIMENSIONS)[number]

export interface FilterFacet {
	dimension: FilterDimension
	value: string
	label: string
	/** Words naming the facet beside its label; one covers it completely. */
	aliases?: readonly string[]
	/** Locale-independent or short names, matched only after the filter's key. */
	names?: readonly string[]
	/** Suggested only after the filter's key (`kind:device`). */
	keyedOnly?: boolean
	/** Window of the `expiring` warranty state. */
	days?: number
}

export interface FilterSuggestion {
	href: string
	/** In the order the query names them. */
	facets: FilterFacet[]
	/** Words naming none of the facets, as typed. */
	search: string
}

/** Words of the active locale that name no filter. */
export interface FilterWords {
	/** Ignored, unless the query has nothing else. */
	filler: readonly string[]
	/** The listed objects ("device", "devices"): ignored beside another facet. */
	objects: readonly string[]
}

const MAX_SUGGESTIONS = 5
/** Limit while a key still misses its value, so its choices are listed. */
const MAX_CHOICES = 20
const PLURAL_ENDINGS: readonly string[] = ['s', 'es', 'e', 'n', 'en']

/** Every facet of the device list, in definition order. */
export function deviceFacets(
	roles: readonly { id: number; name: string; key?: string | null }[],
): FilterFacet[] {
	return [
		...MODULE_KEYS.map((value): FilterFacet => ({
			dimension: 'module',
			value,
			label: moduleLabel(value),
			names: [value],
		})),
		...roles.map((role): FilterFacet => ({
			dimension: 'role',
			value: String(role.id),
			label: deviceRoleLabel(role),
			names: role.key ? [role.key] : [],
		})),
		...DEVICE_STATUSES.map((value): FilterFacet => ({
			dimension: 'status',
			value,
			label: deviceStatusLabel(value),
			names: [value],
		})),
		// "devices" alone names the listed objects in general.
		{
			dimension: 'kind',
			value: 'device' satisfies DeviceListKind,
			label: t('entity.device.other'),
			names: ['device'],
			keyedOnly: true,
		},
		{
			dimension: 'kind',
			value: 'vm' satisfies DeviceListKind,
			label: t('entity.virtualMachine.other'),
			aliases: ['vm'],
		},
		{
			dimension: 'past_eol',
			value: 'true',
			label: t('deviceType.eol.past'),
			names: [t('common.yes').toLocaleLowerCase(), 'yes'],
		},
		{
			dimension: 'past_eol',
			value: 'false',
			label: t('palette.notPastEol'),
			names: [t('common.no').toLocaleLowerCase(), 'no'],
			keyedOnly: true,
		},
	]
}

/** Device list with the given query params. */
export function filteredDevicesHref(params: readonly (readonly [string, string])[]): string {
	const query = new URLSearchParams(params.map(([key, value]) => [key, value]))
	return `/devices?${query}`
}

/** Lower-cased runs of letters and digits. */
function splitWords(text: string): string[] {
	return text.toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

function isSingularOrPlural(word: string, base: string): boolean {
	return (
		word === base || (word.startsWith(base) && PLURAL_ENDINGS.includes(word.slice(base.length)))
	)
}

function wordMatches(word: string, labelWord: string): boolean {
	return isSingularOrPlural(word, labelWord) || (word.length >= 3 && labelWord.startsWith(word))
}

interface QueryWord {
	/** As typed. */
	text: string
	/** Words of the text, for a keyed word those of its value. */
	parts: string[]
	/** Filter named by the word's key. */
	key?: FilterDimension | 'software'
	/** What follows the key, as typed. */
	value?: string
}

/**
 * Filter keys in the active locale, completed first, and English; `warranty:`
 * has its own values.
 */
function filterKeys(): Map<string, NonNullable<QueryWord['key']>> {
	return new Map([
		[t('module.filter').toLocaleLowerCase(), 'module'],
		['module', 'module'],
		[t('palette.roleKey'), 'role'],
		['role', 'role'],
		[t('common.status').toLocaleLowerCase(), 'status'],
		['status', 'status'],
		[t('vm.kind').toLocaleLowerCase(), 'kind'],
		['kind', 'kind'],
		['eol', 'past_eol'],
		['software', 'software'],
	])
}

function queryWord(text: string, keys: ReturnType<typeof filterKeys>): QueryWord {
	const colon = text.indexOf(':')
	const key = colon < 0 ? undefined : keys.get(text.slice(0, colon).toLocaleLowerCase())
	if (key === undefined) {
		return { text, parts: splitWords(text) }
	}
	const value = text.slice(colon + 1)
	return { text, parts: splitWords(value), key, value }
}

interface Candidate {
	facet: FilterFacet
	/** Position in the facet list. */
	order: number
	/** Bit per query word the facet matches. */
	mask: bigint
	/** Whether the query covers the complete label. */
	full: boolean
}

/** How a `<key>:<value>` word names the facet; null if it does not. */
function keyedMatch(word: QueryWord, facet: FilterFacet): 'full' | 'partial' | null {
	if (word.key === 'software') {
		// Its value is searched for in the list.
		return facet.dimension === 'module' && facet.value === 'software' ? 'full' : null
	}
	if (word.key !== facet.dimension) {
		return null
	}
	if (!word.value) {
		return 'full'
	}
	const names = [...(facet.names ?? []), ...(facet.aliases ?? [])]
	if (names.includes(word.value.toLocaleLowerCase())) {
		return 'full'
	}
	const known = [facet.label, ...names].flatMap(splitWords)
	const named =
		word.parts.length > 0 &&
		word.parts.every((p) => known.some((k) => k.startsWith(p) || isSingularOrPlural(p, k)))
	return named ? 'partial' : null
}

function candidate(
	facet: FilterFacet,
	order: number,
	words: readonly QueryWord[],
): Candidate | null {
	const labelWords = splitWords(facet.label)
	const aliases = facet.aliases ?? []
	const covered = new Set<string>()
	let alias = false
	let mask = 0n
	words.forEach((word: QueryWord, i: number) => {
		if (word.key !== undefined) {
			const match = keyedMatch(word, facet)
			if (match === null) {
				return
			}
			mask |= 1n << BigInt(i)
			alias ||= match === 'full'
			for (const l of labelWords) {
				if (word.parts.some((p) => l.startsWith(p) || isSingularOrPlural(p, l))) {
					covered.add(l)
				}
			}
			return
		}
		const named = word.parts.some((p) => aliases.some((a) => isSingularOrPlural(p, a)))
		const inLabel =
			word.parts.length > 0 &&
			word.parts.every((p) => labelWords.some((l) => wordMatches(p, l)))
		if (!named && !inLabel) {
			return
		}
		mask |= 1n << BigInt(i)
		alias ||= named
		for (const l of labelWords) {
			if (word.parts.some((p) => wordMatches(p, l))) {
				covered.add(l)
			}
		}
	})
	const keyed = words.some((w, i) => w.key !== undefined && (mask & (1n << BigInt(i))) !== 0n)
	if (mask === 0n || (facet.keyedOnly && !keyed)) {
		return null
	}
	return { facet, order, mask, full: alias || labelWords.every((l) => covered.has(l)) }
}

function bitCount(mask: bigint): number {
	return mask.toString(2).replaceAll('0', '').length
}

/** Fewer partly named facets first, then definition order. */
function compareCombos(a: readonly Candidate[], b: readonly Candidate[]): number {
	const partial = (combo: readonly Candidate[]): number => combo.filter((c) => !c.full).length
	const byPartial = partial(a) - partial(b)
	if (byPartial !== 0) {
		return byPartial
	}
	const orders = (combo: readonly Candidate[]): number[] =>
		combo.map((c) => c.order).sort((x, y) => x - y)
	const left = orders(a)
	const right = orders(b)
	const at = left.findIndex((order, i) => order !== right[i])
	return at < 0 ? left.length - right.length : (left[at] ?? 0) - (right[at] ?? 0)
}

/**
 * Combinations of at most one facet per dimension covering the most query
 * words, without redundant facets. Only roles are unbounded in number, so the
 * product of the dimensions stays linear in them.
 */
function bestCombos(candidates: readonly Candidate[]): Candidate[][] {
	let combos: Candidate[][] = [[]]
	for (const dimension of DIMENSIONS) {
		const options = candidates.filter((c) => c.facet.dimension === dimension)
		combos = combos.flatMap((combo) => [combo, ...options.map((o) => [...combo, o])])
	}
	let best: Candidate[][] = []
	let most = 1
	for (const combo of combos) {
		const count = bitCount(combo.reduce((mask, c) => mask | c.mask, 0n))
		if (count < most) {
			continue
		}
		const redundant = combo.some((c) => {
			const others = combo.reduce((mask, o) => (o === c ? mask : mask | o.mask), 0n)
			return (c.mask & ~others) === 0n
		})
		if (redundant) {
			continue
		}
		if (count > most) {
			best = []
			most = count
		}
		best.push(combo)
	}
	return best.sort(compareCombos)
}

/** Names of the `warranty:` key, the active locale's first. */
function warrantyKeys(): string[] {
	return [t('device.warranty').toLocaleLowerCase(), 'warranty']
}

/** `warranty:<value>`, or the bare word still missing its value. */
function warrantyToken(text: string): string | null {
	const [key = '', value, ...rest] = text.toLocaleLowerCase().split(':')
	return warrantyKeys().includes(key) && rest.length === 0 ? (value ?? '') : null
}

/**
 * Warranty states of the query's `warranty:` word: `0` expired, a number of
 * days expiring within them, `none` (localized too) or `-` without a date; all
 * while untyped.
 */
function warrantyCandidates(words: readonly QueryWord[], order: number): Candidate[] {
	const at = words.findIndex((w) => warrantyToken(w.text) !== null)
	const value = warrantyToken(words[at]?.text ?? '')
	if (value === null) {
		return []
	}
	const days = /^\d+$/.test(value) ? Number(value) : undefined
	const facet = (state: DeviceWarrantyFilter, label: string, names: string[]): FilterFacet => ({
		dimension: 'warranty',
		value: state,
		label,
		names,
		days: state === 'expiring' ? days : undefined,
	})
	const expired = (): FilterFacet => facet('expired', t('palette.warrantyExpired'), ['0'])
	const expiring = (): FilterFacet =>
		facet('expiring', t('palette.warrantyExpiring', { days: days ?? WARRANTY_EXPIRING_DAYS }), [
			String(days ?? WARRANTY_EXPIRING_DAYS),
		])
	const none = (): FilterFacet =>
		facet('none', t('palette.warrantyNone'), [t('palette.warrantyNoneValue'), 'none'])
	let asked: FilterFacet[] = []
	if (value === '') {
		asked = [expired(), expiring(), none()]
	} else if (days === 0) {
		asked = [expired()]
	} else if (days !== undefined && days <= WARRANTY_MAX_DAYS) {
		asked = [expiring()]
	} else if (['none', t('palette.warrantyNoneValue'), '-'].some((v) => v.startsWith(value))) {
		asked = [none()]
	}
	return asked.map((f, i): Candidate => ({
		facet: f,
		order: order + i,
		mask: 1n << BigInt(at),
		full: true,
	}))
}

/** The query's filtered device lists, best first; none without a facet. */
export function suggestFilters(
	query: string,
	facets: readonly FilterFacet[],
	{ filler, objects }: FilterWords,
): FilterSuggestion[] {
	const keys = filterKeys()
	const typed = query
		.split(/\s+/)
		.filter(Boolean)
		.map((text) => queryWord(text, keys))
	const meaningful = typed.filter(
		(w) => w.key !== undefined || !filler.includes(w.parts.join(' ')),
	)
	let words = meaningful.length > 0 ? meaningful : typed

	const objectBases = objects.flatMap(splitWords)
	const isObject = (word: QueryWord): boolean =>
		word.key === undefined &&
		word.parts.length === 1 &&
		objectBases.some((base) => isSingularOrPlural(word.parts[0] ?? '', base))
	const others = words.filter((w) => !isObject(w))
	if (
		warrantyCandidates(others, 0).length > 0 ||
		facets.some((f, i) => candidate(f, i, others) !== null)
	) {
		words = others
	}

	const warranties = warrantyCandidates(words, facets.length)
	// The `warranty:` word names nothing else.
	const taken = warranties.reduce((mask, c) => mask | c.mask, 0n)
	const candidates = [
		...facets.flatMap((f, i) => {
			const found = candidate(f, i, words)
			return found && (found.mask & taken) === 0n ? [found] : []
		}),
		...warranties,
	]

	/** Index of the first query word a facet matches. */
	const first = (c: Candidate): number => bitCount((c.mask & -c.mask) - 1n)
	const listsChoices = words.some((w) => w.value === '')
	return bestCombos(candidates)
		.slice(0, listsChoices ? MAX_CHOICES : MAX_SUGGESTIONS)
		.map((combo): FilterSuggestion => {
			const params = combo.map((c): [string, string] => [c.facet.dimension, c.facet.value])
			for (const { facet } of combo) {
				if (facet.days !== undefined) {
					params.push(['warranty_days', String(facet.days)])
				}
			}
			const matched = combo.reduce((mask, c) => mask | c.mask, 0n)
			const search = words
				.map((w, i) => {
					if ((matched & (1n << BigInt(i))) === 0n) {
						return w.text
					}
					return w.key === 'software' ? (w.value ?? '') : ''
				})
				.filter(Boolean)
				.join(' ')
			if (search !== '') {
				params.push(['q', search])
			}
			return {
				href: filteredDevicesHref(params),
				facets: [...combo].sort((a, b) => first(a) - first(b)).map((c) => c.facet),
				search,
			}
		})
}

/** Shortest partial key, and shortest partial filter name without a key, to complete. */
const MIN_KEY_LENGTH = 2
const MIN_NAME_LENGTH = 3

/** What may follow the facet's key, preferred first; labels hyphenated to one word. */
function valueTokens(facet: FilterFacet): string[] {
	const names = [...(facet.names ?? []), ...(facet.aliases ?? [])]
	if (facet.dimension === 'warranty') {
		return names
	}
	const words = splitWords(facet.label)
	const label = words.join('-')
	return words.length === 1 ? [label, ...names] : [...names, label]
}

/** Rest of the first token continuing the text; empty if one is already complete. */
function restOf(text: string, tokens: readonly string[]): string {
	const typed = text.toLocaleLowerCase()
	if (tokens.includes(typed)) {
		return ''
	}
	return tokens.find((token) => token.startsWith(typed))?.slice(typed.length) ?? ''
}

/**
 * Text completing the query's last word: a filter key (`sta` → `status:`), its
 * value (`status:ac` → `active`) or a one-word filter name (`ser` → `server`).
 * Empty without a completion. `preferred` facets, those of the highlighted
 * suggestion, are tried first.
 */
export function completeQuery(
	query: string,
	facets: readonly FilterFacet[],
	preferred: readonly FilterFacet[],
): string {
	const text = query.split(/\s+/).at(-1) ?? ''
	const colon = text.indexOf(':')
	const keys = filterKeys()
	if (colon < 0) {
		const keyNames = [...keys.keys(), ...warrantyKeys()].map((key) => `${key}:`)
		const key = text.length >= MIN_KEY_LENGTH ? restOf(text, keyNames) : ''
		if (key !== '' || text.length < MIN_NAME_LENGTH) {
			return key
		}
		const names = facets
			.filter((f) => !f.keyedOnly)
			.map((f) => splitWords(f.label))
			.filter((words) => words.length === 1)
		return restOf(text, names.flat())
	}

	const value = text.slice(colon + 1)
	const isWarranty = warrantyToken(text) !== null
	// Any number of days is complete.
	if (isWarranty && /^\d/.test(value)) {
		return ''
	}
	const dimension = isWarranty ? 'warranty' : keys.get(text.slice(0, colon).toLocaleLowerCase())
	const choices = isWarranty
		? warrantyCandidates([{ text: 'warranty:', parts: [] }], 0).map((c) => c.facet)
		: facets
	const tokens = [...preferred, ...choices]
		.filter((f) => f.dimension === dimension)
		.flatMap(valueTokens)
	return restOf(value, tokens)
}
