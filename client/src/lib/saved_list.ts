import { Result } from 'better-result'
import { type Accessor, createSignal } from 'solid-js'
import { createRecord } from './resource'

/**
 * A server-stored list (saved filters or layouts of one table) for a
 * controlled table prop. The stored list is cached per `fetch` and `table`, so
 * pass module-level functions. Changes show at once; saves run in order, and a
 * failed one restores the last stored list and reports through `error`.
 */
export function use_saved_list<T>(
	table: string,
	fetch: (table: string) => Promise<Result<T[], Error>>,
	put: (table: string, next: T[]) => Promise<Result<T[], Error>>,
): {
	items: Accessor<T[]>
	onChange: (next: T[]) => void
	error: Accessor<string | null>
	/** Whether the first answer (or failure) arrived. */
	loaded: Accessor<boolean>
} {
	const [error, setError] = createSignal<string | null>(null)
	const [list, { mutate, refetch }] = createRecord(() => table, fetch, setError)
	/** The list being saved; a refresh answering meanwhile must not replace it. */
	const [draft, setDraft] = createSignal<T[] | null>(null)
	/** Last list known to be stored; null before the first answer. */
	let stored: T[] | null = null
	let saving = 0
	let pending: Promise<void> = Promise.resolve()

	function onChange(next: T[]): void {
		if (saving === 0) {
			stored = list() ?? null
		}
		saving += 1
		setDraft(() => next)
		mutate(next)
		pending = pending.then(async () => {
			const res = await put(table, next)
			saving -= 1
			if (Result.isError(res)) {
				setError(res.error.message)
				if (stored === null) {
					void refetch()
				} else {
					mutate(stored)
				}
				setDraft(null)
				return
			}
			setError(null)
			stored = res.value
			if (saving === 0) {
				mutate(stored)
				setDraft(null)
			}
		})
	}

	return { items: () => draft() ?? list() ?? [], onChange, error, loaded: () => !list.loading }
}
