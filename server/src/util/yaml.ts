import { Result } from 'better-result'
import { ValidationError } from '../db/errors'
import { errOf } from '../db/list'

/** Longest document whose failing line is searched; each step re-parses a prefix. */
const MAX_LOCATED_LINES = 2000

/**
 * Parses pasted YAML. A syntax error becomes a `ValidationError` (422)
 * naming the line, since Bun's parser reports no position of its own.
 */
export function parseYaml(text: string): Result<unknown, ValidationError> {
	try {
		return Result.ok(Bun.YAML.parse(text))
	} catch (error) {
		const reason = errOf(error).message.replace(/^YAML Parse error:\s*/, '')
		const line = failingLine(text)
		return Result.err(
			new ValidationError(
				line ? `Invalid YAML at line ${line}: ${reason}` : `Invalid YAML: ${reason}`,
			),
		)
	}
}

/** First line whose prefix no longer parses: where an unclosed quote or bad indent starts. */
function failingLine(text: string): number | null {
	const lines = text.split('\n')
	if (lines.length > MAX_LOCATED_LINES) {
		return null
	}
	for (let n = 1; n <= lines.length; n++) {
		try {
			Bun.YAML.parse(lines.slice(0, n).join('\n'))
		} catch {
			return n
		}
	}
	return null
}
