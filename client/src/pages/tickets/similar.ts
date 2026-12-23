/**
 * Finds open tickets whose title resembles the one being typed. Words are
 * compared by shared trigrams, which tolerates typos and finds the parts of
 * German compounds ("Drucker" in "Netzwerkdrucker").
 */

/** Shorter titles match too much to be a useful hint. */
const MIN_TITLE_LENGTH = 4
/** Shorter words have too few trigrams and must match exactly. */
const MIN_FUZZY_LENGTH = 4
/** Shared trigrams (0–1) from which two words count as related. */
const MIN_WORD_SCORE = 0.5
/** Matched part of a title (0–1) from which it counts as similar. */
const MIN_TITLE_SCORE = 0.5
const MAX_RESULTS = 5

/** Words that say nothing about what a ticket is about (umlauts as in `words`). */
const STOP_WORDS: ReadonlySet<string> = new Set(
	`aber alle als am an auf aus bei beim bitte das dem den der des die ein eine einem einen einer
	er es fuer funktioniert geht hat ich ihr im in ist kann kein keine mehr mit nach neu neue neuen
	neuer neues nicht noch nur oder ohne seit sich sie sind ueber um und uns unser unter vom von vor
	wie wir wird zu zum zur
	defekt einrichten einrichtung fehler kaputt problem probleme starten startet
	and are broken but can does error for from has have new not our out please setup start starts the this with work working works`
		.trim()
		.split(/\s+/),
)

/** Distinct meaningful words, lowercase, umlauts spelled out. */
function words(text: string): string[] {
	const plain = text
		.normalize('NFC')
		.toLowerCase()
		.replaceAll('ä', 'ae')
		.replaceAll('ö', 'oe')
		.replaceAll('ü', 'ue')
		.replaceAll('ß', 'ss')
	return [...new Set(plain.split(/[^\p{L}\p{N}]+/u))].filter(
		(word) => word.length > 1 && !STOP_WORDS.has(word),
	)
}

function trigrams(word: string): Set<string> {
	const result = new Set<string>()
	for (let i = 0; i + 3 <= word.length; i++) {
		result.add(word.slice(i, i + 3))
	}
	return result
}

/** Share of the shorter word's trigrams found in the other; 0 when unrelated. */
function wordScore(a: string, b: string): number {
	if (a === b) {
		return 1
	}
	// Numbers name different things even when they look alike (PC-1201, PC-1202).
	if (Math.min(a.length, b.length) < MIN_FUZZY_LENGTH || /\p{N}/u.test(a + b)) {
		return 0
	}
	const left = trigrams(a)
	const right = trigrams(b)
	const shared = [...left].filter((trigram) => right.has(trigram)).length
	const score = shared / Math.min(left.size, right.size)
	return score >= MIN_WORD_SCORE ? score : 0
}

/** Part of `from` that `to` covers (0–1); longer words weigh more. */
function coverage(from: string[], to: string[]): number {
	let matched = 0
	let total = 0
	for (const word of from) {
		matched += word.length * Math.max(0, ...to.map((other) => wordScore(word, other)))
		total += word.length
	}
	return total === 0 ? 0 : matched / total
}

/** Tickets with a title similar to `title`, best match first. */
export function findSimilarTickets<T extends { title: string }>(
	title: string,
	tickets: readonly T[],
): T[] {
	if (title.trim().length < MIN_TITLE_LENGTH) {
		return []
	}
	const typed = words(title)
	return tickets
		.map((ticket) => {
			const existing = words(ticket.title)
			// Either way round: one of the titles may just be more detailed.
			const score = Math.max(coverage(typed, existing), coverage(existing, typed))
			return { ticket, score }
		})
		.filter(({ score }) => score >= MIN_TITLE_SCORE)
		.sort((a, b) => b.score - a.score)
		.slice(0, MAX_RESULTS)
		.map(({ ticket }) => ticket)
}
