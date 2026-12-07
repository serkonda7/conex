import { Result } from 'better-result'
import { ValidationError } from '../db/errors'
import type { AiProvider, AiSource } from './provider'

/** Fence tags of the block languages a task can ask for. */
const FENCE_TAGS = { yaml: 'ya?ml', json: 'json' } as const

export type AiBlockLanguage = keyof typeof FENCE_TAGS

export interface AiBlockReply {
	/** Content of the one fenced block. */
	block: string
	sources: AiSource[]
	/** Model that answered. */
	model: string
}

/** The content of the one block the model was asked for. */
function extractBlock(text: string, language: AiBlockLanguage): Result<string, Error> {
	const fence = new RegExp(
		`^[ \\t]*\`\`\`${FENCE_TAGS[language]}[ \\t]*\\r?\\n([\\s\\S]*?)^[ \\t]*\`\`\`[ \\t]*\\r?$`,
		'gim',
	)
	const blocks = [...text.matchAll(fence)]
	const block = blocks[0]?.[1]
	if (blocks.length !== 1 || !block?.trim()) {
		return Result.err(
			new ValidationError(
				`The AI reply does not contain exactly one ${language.toUpperCase()} block, try again`,
			),
		)
	}
	return Result.ok(block)
}

/**
 * One structured generation: a prompt answered with one fenced block, with web
 * research when the provider has it. Errors: those of the provider;
 * `ValidationError` for a cut-off reply or one without exactly that block.
 */
export async function generateBlock(
	provider: AiProvider,
	task: { system: string; prompt: string; language: AiBlockLanguage },
	signal?: AbortSignal,
): Promise<Result<AiBlockReply, Error>> {
	const reply = await provider.generate(
		{
			system: task.system,
			messages: [{ role: 'user', text: task.prompt }],
			web: provider.web,
		},
		signal,
	)
	if (Result.isError(reply)) {
		return reply
	}
	const { text, truncated, sources, model } = reply.value
	if (truncated) {
		return Result.err(new ValidationError('The AI reply was cut off at the output token limit'))
	}
	const block = extractBlock(text, task.language)
	return Result.isError(block) ? block : Result.ok({ block: block.value, sources, model })
}
