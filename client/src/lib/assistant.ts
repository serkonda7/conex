/** Whether the server's AI can be offered for catalog updates. */
import type { AiStatusJson } from 'shared/src/types'
import { fetch_ai_status } from '../api/ai'
import { createRecord, type ErrorSink } from './resource'
import { can, canGlobal } from './session'

/** Generating a catalog update needs the rights to change the catalog and to use the AI. */
function mayGenerate(): boolean {
	return canGlobal('edit') && can('ai.use')
}

export interface Assistant {
	/** False while the status is still on its way for a user who may generate. */
	known: () => boolean
	/** The user may generate and the server has the AI configured. */
	available: () => boolean
	/** Defaults and the model and effort choices; undefined until loaded. */
	status: () => AiStatusJson | null | undefined
}

export function createAssistant(onError?: ErrorSink): Assistant {
	const [status] = createRecord(mayGenerate, fetch_ai_status, onError)
	return {
		known: () => !mayGenerate() || status() !== undefined,
		available: () => mayGenerate() && status()?.enabled === true,
		status,
	}
}
