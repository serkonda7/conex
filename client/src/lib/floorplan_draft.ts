/**
 * Where the floor-plan editor keeps unsaved drafts: localStorage, one entry
 * per signed-in user and plan. Content and validation live with the editor
 * (`drawn_plan_editor/drafts`); this part is small enough for the app shell.
 */
import { readStoredJson, removeStored, storedKeys } from './storage'

const PREFIX = 'conex:floorplan-draft:'

/** Drafts older than this are dropped. */
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

let user: string | null = null

const userPrefix = (name: string): string => `${PREFIX}${encodeURIComponent(name)}:`

/** Records whose drafts to read and write; expired ones of every user are removed. */
export function setDraftUser(name: string | null): void {
	user = name
	if (name === null) {
		return
	}
	for (const key of storedKeys(PREFIX)) {
		const draft = readStoredJson<{ saved_at?: unknown } | null>(key, null)
		if (typeof draft?.saved_at !== 'number' || Date.now() - draft.saved_at > DRAFT_MAX_AGE_MS) {
			removeStored(key)
		}
	}
}

/** Storage key of the signed-in user's draft of a plan; `null` while signed out. */
export function draftKey(planId: number): string | null {
	return user === null ? null : `${userPrefix(user)}${planId}`
}

export function removeDraft(planId: number): void {
	const key = draftKey(planId)
	if (key !== null) {
		removeStored(key)
	}
}

/** Removes all drafts of the signed-in user (explicit logout). */
export function clearDrafts(): void {
	if (user !== null) {
		for (const key of storedKeys(userPrefix(user))) {
			removeStored(key)
		}
	}
}
