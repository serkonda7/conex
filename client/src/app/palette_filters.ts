/**
 * Command palette queries as filtered device lists: words naming a module,
 * device role, status or kind become `/devices` query params, the words
 * naming none the list search ("servers with backup" → role + module).
 */

import { DEVICE_STATUSES, MODULE_KEYS } from 'shared/src/schemas'
import type { DeviceListKind } from 'shared/src/types'
import { t } from '../i18n'
import { deviceRoleLabel, deviceStatusLabel, moduleLabel } from '../i18n/labels'

/** `/devices` query params, in the order hrefs list them. */
const DIMENSIONS = ['module', 'role', 'status', 'kind'] as const

export type FilterDimension = (typeof DIMENSIONS)[number]

export interface FilterFacet {
	dimension: FilterDimension
	value: string
	label: string
	/** Words naming the facet beside its label; one covers it completely. */
	aliases?: readonly string[]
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
		})),
		...roles.map((role): FilterFacet => ({
			dimension: 'role',
			value: String(role.id),
			label: deviceRoleLabel(role),
		})),
		...DEVICE_STATUSES.map((value): FilterFacet => ({
			dimension: 'status',
			value,
			label: deviceStatusLabel(value),
		})),
		// Only VMs: "devices" names the listed objects in general.
		{
			dimension: 'kind',
			value: 'vm' satisfies DeviceListKind,
			label: t('entity.virtualMachine.other'),
			aliases: ['vm'],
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
	parts: string[]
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
	if (mask === 0n) {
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

/** The query's filtered device lists, best first; none without a facet. */
export function suggestFilters(
	query: string,
	facets: readonly FilterFacet[],
	{ filler, objects }: FilterWords,
): FilterSuggestion[] {
	const typed: QueryWord[] = query
		.split(/\s+/)
		.filter(Boolean)
		.map((text) => ({ text, parts: splitWords(text) }))
	const meaningful = typed.filter((w) => !filler.includes(w.parts.join(' ')))
	let words = meaningful.length > 0 ? meaningful : typed

	const objectBases = objects.flatMap(splitWords)
	const isObject = (word: QueryWord): boolean =>
		word.parts.length === 1 &&
		objectBases.some((base) => isSingularOrPlural(word.parts[0] ?? '', base))
	const others = words.filter((w) => !isObject(w))
	if (facets.some((f, i) => candidate(f, i, others) !== null)) {
		words = others
	}

	const candidates = facets.flatMap((f, i) => candidate(f, i, words) ?? [])

	/** Index of the first query word a facet matches. */
	const first = (c: Candidate): number => bitCount((c.mask & -c.mask) - 1n)
	return bestCombos(candidates)
		.slice(0, MAX_SUGGESTIONS)
		.map((combo): FilterSuggestion => {
			const params = combo.map((c): [string, string] => [c.facet.dimension, c.facet.value])
			const matched = combo.reduce((mask, c) => mask | c.mask, 0n)
			const search = words
				.filter((_, i) => (matched & (1n << BigInt(i))) === 0n)
				.map((w) => w.text)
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
