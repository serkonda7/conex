import { createSignal } from 'solid-js'
import { readStored, readStoredJson, writeStoredJson } from './storage'

const STORAGE_PREFIX = 'conex:columns:'
const HIDDEN_STORAGE_PREFIX = 'conex:hidden-columns:'

/** Reads persisted column keys, or null when unset/corrupt. */
function load_columns(storage_key: string): string[] | null {
	if (!readStored(storage_key)) {
		return null
	}
	const parsed = readStoredJson<unknown>(storage_key, null)
	if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === 'string')) {
		return null
	}
	return parsed as string[]
}

function save_visible_columns(key: string, visible: string[]): void {
	writeStoredJson(`${STORAGE_PREFIX}${key}`, visible)
}

/**
 * Controlled `visibleColumns` state for a DataTable column customizer,
 * persisted to localStorage under `conex:columns:<key>`. Unknown stored
 * keys (from an older column set) are dropped; when nothing valid is
 * stored, every column starts visible unless default_keys is provided.
 */
export function use_visible_columns(
	key: string,
	all_keys: string[],
	default_keys: string[] = all_keys,
): [() => string[], (visible: string[]) => void] {
	const stored = load_columns(`${STORAGE_PREFIX}${key}`)?.filter((k) => all_keys.includes(k))
	const defaults = all_keys.filter((k) => default_keys.includes(k))
	const [visible, setVisible] = createSignal<string[]>(stored ?? defaults)

	function handle_change(next: string[]): void {
		// Keep the DataTable's canonical column order; the customizer may
		// hand back keys in toggle order.
		const ordered = all_keys.filter((k) => next.includes(k))
		setVisible(ordered)
		save_visible_columns(key, ordered)
	}

	return [visible, handle_change]
}

/**
 * Like {@link use_visible_columns} for tables whose columns come from data.
 * Persists the hidden keys instead (`conex:hidden-columns:<key>`), so new
 * columns start visible and absent ones stay hidden when they return.
 */
export function use_dynamic_visible_columns(
	key: string,
	all_keys: () => string[],
): [() => string[], (visible: string[]) => void] {
	const storage_key = `${HIDDEN_STORAGE_PREFIX}${key}`
	const [hidden, setHidden] = createSignal<string[]>(load_columns(storage_key) ?? [])

	function handle_change(visible: string[]): void {
		const all = all_keys()
		const next = [
			...hidden().filter((k) => !all.includes(k)),
			...all.filter((k) => !visible.includes(k)),
		]
		setHidden(next)
		writeStoredJson(storage_key, next)
	}

	return [() => all_keys().filter((k) => !hidden().includes(k)), handle_change]
}
