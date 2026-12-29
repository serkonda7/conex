/**
 * Writes of the integrations page. Everything saves at once; the page shows
 * the last write with an Undo when it can be taken back (links, ignores,
 * accepted differences). Writes to an external system and imports cannot.
 */
import { Result } from 'better-result'
import { type Accessor, createSignal } from 'solid-js'
import {
	type IntegrationProvider,
	ignore_external,
	ignore_local,
	type LinkEntityType,
	link_external,
	start_sync,
	unlink_external,
} from '../../api/integrations'
import { useAction } from '../../lib/resource'
import { IGNORE } from './boards'

export type Undo = () => Promise<Result<unknown, Error>>

/** A finished write: what happened and, when possible, how to take it back. */
export interface Written {
	message: string
	undo: Undo | null
}

export interface Writer {
	pending: Accessor<boolean>
	last: Accessor<Written | null>
	/** Runs `request`, then shows `message` with the Undo it resolved to. */
	run: (message: string, request: () => Promise<Result<Undo | null, Error>>) => Promise<boolean>
	/** Runs `requests` in order up to the first failure; Undo covers the finished ones. */
	runAll: (
		message: (count: number) => string,
		requests: (() => Promise<Result<Undo | null, Error>>)[],
	) => Promise<void>
	undo: () => Promise<void>
	clear: () => void
}

/** Takes `undos` back, last write first. */
function undoAll(undos: Undo[]): Undo | null {
	if (undos.length === 0) {
		return null
	}
	return async () => {
		for (const undo of undos.toReversed()) {
			const res = await undo()
			if (Result.isError(res)) {
				return res
			}
		}
		return Result.ok(undefined)
	}
}

export function useWriter(setError: (message: string | null) => void): Writer {
	const action = useAction(setError)
	const [last, setLast] = createSignal<Written | null>(null)
	return {
		pending: action.pending,
		last,
		run: async (
			message: string,
			request: () => Promise<Result<Undo | null, Error>>,
		): Promise<boolean> => {
			let undo: Undo | null = null
			setLast(null)
			const ok = await action.run(async () => {
				const res = await request()
				if (Result.isOk(res)) {
					undo = res.value
				}
				return res
			})
			if (ok) {
				setLast({ message, undo })
			}
			return ok
		},
		runAll: async (
			message: (count: number) => string,
			requests: (() => Promise<Result<Undo | null, Error>>)[],
		): Promise<void> => {
			const undos: Undo[] = []
			let count = 0
			setLast(null)
			await action.run(async () => {
				for (const request of requests) {
					const res = await request()
					if (Result.isError(res)) {
						return res
					}
					count += 1
					if (res.value) {
						undos.push(res.value)
					}
				}
				return Result.ok(undefined)
			})
			if (count > 0) {
				setLast({ message: message(count), undo: undoAll(undos) })
			}
		},
		undo: async (): Promise<void> => {
			const undo = last()?.undo
			if (undo && !action.pending() && (await action.run(undo))) {
				setLast(null)
			}
		},
		clear: (): void => {
			setLast(null)
		},
	}
}

/** Request without an undo. */
export async function final(
	request: Promise<Result<unknown, Error>>,
): Promise<Result<null, Error>> {
	return (await request).map(() => null)
}

export interface LinkTarget {
	provider: IntegrationProvider
	type: LinkEntityType
	id: number
	/** Value before the write (see `linkValue`), and its link row if it has one. */
	from: string
	link_id: number | null
}

/**
 * Links the object to external `to`, ignores it (`IGNORE`) or unlinks it (`''`).
 * A newly linked tenant or site has its devices fetched right away.
 */
export async function setLinkValue(
	target: LinkTarget,
	to: string,
): Promise<Result<Undo | null, Error>> {
	const { provider, type, id, from, link_id } = target
	const write = (value: string): Promise<Result<{ id: number }, Error>> =>
		value === IGNORE
			? ignore_local(provider, type, id)
			: link_external(provider, type, id, value)
	// Ignored without a link row is the default of inactive objects.
	const restorable = from !== '' && !(from === IGNORE && link_id === null)
	if (to === '') {
		if (link_id === null) {
			return Result.ok(null)
		}
		return (await unlink_external(provider, link_id)).map(() =>
			restorable ? (): Promise<Result<unknown, Error>> => write(from) : null,
		)
	}
	const res = await write(to)
	if (Result.isError(res)) {
		return res
	}
	if (to !== IGNORE && (type === 'tenant' || type === 'site')) {
		// A run already in progress answers 409; the next sync covers the link.
		// Site ids are no tenant filter: those sync everything.
		void start_sync(provider, type === 'tenant' ? id : undefined)
	}
	const linkId = res.value.id
	return Result.ok(() => (restorable ? write(from) : unlink_external(provider, linkId)))
}

/** Marks an external object as not wanted in conex. */
export async function ignoreExternal(
	provider: IntegrationProvider,
	type: LinkEntityType,
	externalId: string,
): Promise<Result<Undo | null, Error>> {
	return (await ignore_external(provider, type, externalId)).map(
		(link) => () => unlink_external(provider, link.id),
	)
}
