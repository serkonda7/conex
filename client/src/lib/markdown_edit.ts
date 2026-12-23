/** Text edits of the Markdown editor, as pure functions on the value and selection. */
import { OPEN_FIELD_PATTERN } from 'shared/src/documents/templates'

/** Replaces `from`–`to` with `text`, then selects `selectFrom`–`selectTo` of the result. */
export interface TextEdit {
	from: number
	to: number
	text: string
	selectFrom: number
	selectTo: number
}

export interface TextRange {
	from: number
	to: number
}

export type LineStyle = 'heading' | 'bullets' | 'numbers'

/** Fill-in fields `[[…]]` in `value`, brackets included. */
export function openFieldRanges(value: string): TextRange[] {
	return [...value.matchAll(OPEN_FIELD_PATTERN)].map((match) => ({
		from: match.index,
		to: match.index + match[0].length,
	}))
}

/** `text` in place of the selection, with the caret after it. */
export function insertText(from: number, to: number, text: string): TextEdit {
	const end = from + text.length
	return { from, to, text, selectFrom: end, selectTo: end }
}

/** Puts `before` and `after` around the selection, or takes them away again. */
export function toggleWrap(
	value: string,
	from: number,
	to: number,
	before: string,
	after: string = before,
): TextEdit {
	const selected = value.slice(from, to)
	const outerFrom = from - before.length
	const outerTo = to + after.length
	const wrapped =
		outerFrom >= 0 &&
		value.slice(outerFrom, from) === before &&
		value.slice(to, outerTo) === after &&
		// The `*` of `**bold**` is no italic.
		!(before === '*' && (value[outerFrom - 1] === '*') !== (value[outerFrom - 2] === '*'))
	if (wrapped) {
		return {
			from: outerFrom,
			to: outerTo,
			text: selected,
			selectFrom: outerFrom,
			selectTo: outerFrom + selected.length,
		}
	}
	const start = from + before.length
	return {
		from,
		to,
		text: before + selected + after,
		selectFrom: start,
		selectTo: start + selected.length,
	}
}

const LINE_PREFIX = /^(\s*)(?:#{1,6}\s+|[-*+]\s+|\d{1,9}[.)]\s+)?/
const HAS_STYLE: Record<LineStyle, RegExp> = {
	heading: /^\s*#{1,6}\s/,
	bullets: /^\s*[-*+]\s/,
	numbers: /^\s*\d{1,9}[.)]\s/,
}

/** Makes the selected lines a heading or list, or plain text when they all are one already. */
export function toggleLines(value: string, from: number, to: number, style: LineStyle): TextEdit {
	const start = value.lastIndexOf('\n', from - 1) + 1
	const nextBreak = value.indexOf('\n', to)
	const end = nextBreak === -1 ? value.length : nextBreak
	const lines = value.slice(start, end).split('\n')
	const used = lines.filter((line) => line.trim() !== '')
	const remove = used.length > 0 && used.every((line) => HAS_STYLE[style].test(line))
	let number = 0
	const text = lines
		.map((line) => {
			if (line.trim() === '' && lines.length > 1) {
				return line
			}
			number += 1
			const mark = { heading: '### ', bullets: '- ', numbers: `${number}. ` }[style]
			return line.replace(LINE_PREFIX, (_, indent: string) => indent + (remove ? '' : mark))
		})
		.join('\n')
	const selectTo = start + text.length
	return {
		from: start,
		to: end,
		text,
		selectFrom: lines.length > 1 ? start : selectTo,
		selectTo,
	}
}

/** Enter in a list: starts the next item, or ends the list on an empty one. */
export function continueList(value: string, caret: number): TextEdit | null {
	const start = value.lastIndexOf('\n', caret - 1) + 1
	const match = /^(\s*)([-*+]|(\d{1,9})([.)]))(\s+)/.exec(value.slice(start, caret))
	if (!match) {
		return null
	}
	const nextBreak = value.indexOf('\n', caret)
	const end = nextBreak === -1 ? value.length : nextBreak
	if (value.slice(start + match[0].length, end).trim() === '') {
		return insertText(start, end, '')
	}
	const [, indent = '', bullet = '', digits, delimiter = '', space = ' '] = match
	const mark = digits === undefined ? bullet : `${Number(digits) + 1}${delimiter}`
	return insertText(caret, caret, `\n${indent}${mark}${space}`)
}

/** `text` on its own paragraph in place of the selection. */
export function insertParagraph(value: string, from: number, to: number, text: string): TextEdit {
	const before = value.slice(0, from)
	const after = value.slice(to)
	const lead =
		before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
	const trail =
		after === '' || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
	return insertText(from, to, lead + text + trail)
}

/** A Markdown table of `rows`; the first row is the header. */
export function markdownTable(rows: readonly (readonly string[])[]): string {
	const width = Math.max(...rows.map((row) => row.length))
	const line = (row: readonly string[]): string =>
		`| ${Array.from({ length: width }, (_, i) =>
			(row[i] ?? '').trim().replace(/\s+/g, ' ').replaceAll('|', '\\|'),
		).join(' | ')} |`
	const [head = [], ...body] = rows
	return [line(head), line(Array.from({ length: width }, () => '---')), ...body.map(line)].join(
		'\n',
	)
}

/** Splits copied cells; a cell with line breaks or tabs is quoted (Excel, LibreOffice). */
function copiedCells(text: string): string[][] {
	const rows: string[][] = [[]]
	const pattern = /(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))([\t\n]|$)/gy
	for (const match of text.matchAll(pattern)) {
		rows.at(-1)?.push(match[1]?.replaceAll('""', '"') ?? match[2] ?? '')
		if (match[3] === '\n') {
			rows.push([])
		} else if (match[3] === '') {
			break
		}
	}
	return rows
}

/** Cells copied from a spreadsheet as a Markdown table; null for any other text. */
export function pastedTable(text: string): string | null {
	const trimmed = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '')
	if (!trimmed.includes('\t')) {
		return null
	}
	const rows = copiedCells(trimmed).filter((row) => row.some((cell) => cell.trim() !== ''))
	// Tab-indented text has no even columns.
	const width = rows[0]?.length ?? 0
	return rows.length > 1 && width > 1 && rows.every((row) => row.length === width)
		? markdownTable(rows)
		: null
}

/** Bullets copied from Word or a PDF (`•`, `▪`, …) as a Markdown list; null for any other text. */
export function pastedList(text: string): string | null {
	const lines = text.replace(/\r\n?/g, '\n').split('\n')
	const bullet = /^(\s*)[•▪◦‣●○·]\s*/
	return lines.some((line) => bullet.test(line))
		? lines
				.map((line) =>
					line.replace(bullet, (_, indent: string) => `${indent.replace(/\t/g, '  ')}- `),
				)
				.join('\n')
		: null
}
