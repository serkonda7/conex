import { createSignal } from 'solid-js'
import { readStored, readStoredJson, writeStoredJson } from './storage'

const STORAGE_PREFIX = 'conex:columns:'
const HIDDEN_STORAGE_PREFIX = 'conex:hidden-columns:'
const ORDER_STORAGE_PREFIX = 'conex:column-order:'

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

/**
 * Adds the `reference` keys missing from `order`, each after its predecessor
 * in `reference` without splitting a group: a key joins the others of its
 * group, and a new group goes behind the predecessor's.
 */
export function merge_column_order(
	order: string[],
	reference: string[],
	group_of: (key: string) => string = (key) => key,
): string[] {
	const merged = [...order]
	for (const [i, key] of reference.entries()) {
		if (merged.includes(key)) {
			continue
		}
		const group = group_of(key)
		const previous = reference[i - 1]
		let at = previous === undefined ? -1 : merged.indexOf(previous)
		if (previous === undefined || group_of(previous) !== group) {
			const sibling = merged.findLastIndex((k) => group_of(k) === group)
			if (sibling !== -1) {
				at = sibling
			} else if (previous !== undefined) {
				const previous_group = group_of(previous)
				while (
					at + 1 < merged.length &&
					group_of(merged[at + 1] ?? '') === previous_group
				) {
					at += 1
				}
			}
		}
		merged.splice(at + 1, 0, key)
	}
	return merged
}

/**
 * Controlled `columnOrder` state for a DataTable, persisted to localStorage
 * under `conex:column-order:<key>`. Columns may come and go with the data:
 * absent ones keep their place, new ones are placed by {@link merge_column_order}.
 */
export function use_column_order(
	key: string,
	all_keys: () => string[],
	group_of?: (key: string) => string,
): [() => string[], (order: string[]) => void] {
	const storage_key = `${ORDER_STORAGE_PREFIX}${key}`
	const [stored, setStored] = createSignal<string[]>(load_columns(storage_key) ?? [])

	function handle_change(order: string[]): void {
		const next = merge_column_order(order, stored(), group_of)
		setStored(next)
		writeStoredJson(storage_key, next)
	}

	return [() => merge_column_order(stored(), all_keys(), group_of), handle_change]
}
