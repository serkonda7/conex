import { IconX } from '@tabler/icons-solidjs'
import { Result, type Result as ResultType } from 'better-result'
import type { InputEventAndTarget } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { t } from '../i18n'
import { Empty, InlineError, Loading } from './feedback'
import { Modal } from './modal'

/** Typing pause before the search asks the server. */
const SEARCH_DEBOUNCE_MS = 200

export interface ObjectSearchProps<T> {
	placeholder?: string
	load: (
		search: string,
		page: number,
	) => Promise<ResultType<{ items: T[]; next?: number }, Error>>
	empty_message?: (search: string) => string
	empty_action?: JSX.Element
	get_label: (object: T) => JSX.Element
	/** Column next to the label, aligned across results (e.g. the type). */
	get_detail?: (object: T) => JSX.Element | undefined
	/** Second line under the label (e.g. existing cables, placement). */
	get_note?: (object: T) => JSX.Element | undefined
	on_select: (object: T) => void
}

/** Search input with a result list; the body of `ObjectSelector`. */
export function ObjectSearch<T>(props: ObjectSearchProps<T>): JSX.Element {
	const [search, setSearch] = createSignal('')
	// What the results are for; trails `search` while typing.
	const [query, setQuery] = createSignal('')
	let timer: ReturnType<typeof setTimeout> | undefined
	onCleanup(() => clearTimeout(timer))
	function type(value: string): void {
		setSearch(value)
		clearTimeout(timer)
		timer = setTimeout(() => setQuery(value), SEARCH_DEBOUNCE_MS)
	}
	const [objects, setObjects] = createSignal<T[]>([])
	const [loading, setLoading] = createSignal(true)
	const [error, setError] = createSignal<string | null>(null)
	const [next, setNext] = createSignal<number>()
	let input!: HTMLInputElement
	let results!: HTMLDivElement
	// Only the latest search or tab may append rows or report errors.
	let generation = 0
	onCleanup(() => generation++)

	async function loadPage(page: number): Promise<void> {
		const request = ++generation
		const previous = objects().length
		setLoading(true)
		setError(null)
		const result = await props
			.load(query(), page)
			.catch(() => Result.err(new Error(t('common.searchFailed'))))
		if (request !== generation) {
			return
		}
		if (Result.isError(result)) {
			setError(result.error.message)
		} else {
			setObjects((rows) => [...rows, ...result.value.items])
			setNext(result.value.next)
		}
		setLoading(false)
		if (document.activeElement === document.body && !waiting()) {
			;(options()[previous] ?? input).focus()
		}
	}

	createEffect(
		on([query, (): ObjectSearchProps<T>['load'] => props.load], () => {
			setObjects([])
			setNext(1)
			results.scrollTop = 0
			void loadPage(1)
		}),
	)

	function options(): NodeListOf<HTMLButtonElement> {
		return results.querySelectorAll('button:not(:disabled)')
	}
	function navigate(event: KeyboardEvent): void {
		if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
			return
		}
		const buttons = options()
		if (event.target === input && event.key === 'Enter') {
			event.preventDefault()
			if (objects().length) {
				buttons[0]?.click()
			}
			return
		}
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
			return
		}
		event.preventDefault()
		const index = Array.from(buttons).indexOf(event.target as HTMLButtonElement)
		if (event.key === 'ArrowDown') {
			buttons[index + 1]?.focus()
		} else if (index === 0) {
			input.focus()
		} else {
			buttons[index < 0 ? buttons.length - 1 : index - 1]?.focus()
		}
	}
	function clear(): void {
		clearTimeout(timer)
		setSearch('')
		setQuery('')
		input.focus()
	}
	const waiting = (): boolean => search() !== query()

	return (
		<>
			<div class="object-selector-input">
				<input
					ref={(el: HTMLInputElement): void => {
						input = el
						queueMicrotask(() => el.focus())
					}}
					class="object-selector-search"
					placeholder={props.placeholder ?? t('common.search')}
					aria-label={props.placeholder ?? t('common.searchObjects')}
					value={search()}
					onKeyDown={navigate}
					onInput={(e: InputEventAndTarget) => type(e.currentTarget.value)}
				/>
				<Show when={search()}>
					<button type="button" aria-label={t('common.clearSearch')} onClick={clear}>
						<IconX size={16} />
					</button>
				</Show>
			</div>
			<div ref={results} class="object-selector-results">
				<Show when={!waiting()}>
					<Show when={objects().length}>
						<ul>
							<For each={objects()}>
								{(object: T) => (
									<li>
										<button
											type="button"
											class="object-selector-option"
											onKeyDown={navigate}
											onClick={() => props.on_select(object)}
										>
											<span class="object-selector-label">
												{props.get_label(object)}
											</span>
											<small class="object-selector-detail">
												{props.get_detail?.(object)}
											</small>
											<Show when={props.get_note?.(object)}>
												{(note: () => JSX.Element): JSX.Element => (
													<small class="object-selector-note">
														{note()}
													</small>
												)}
											</Show>
										</button>
									</li>
								)}
							</For>
						</ul>
					</Show>
					<Show when={!loading() && !error() && !objects().length}>
						<Empty
							message={
								props.empty_message?.(query()) ?? t('common.noMatchingObjects')
							}
						/>
						{props.empty_action}
					</Show>
					<InlineError message={error()} alert />
					<Show when={!loading() && next()}>
						<button
							class="object-selector-more"
							type="button"
							onKeyDown={navigate}
							onClick={() => void loadPage(next() ?? 1)}
						>
							{error() ? t('common.retry') : t('common.loadMore')}
						</button>
					</Show>
				</Show>
				<div role="status">
					<Show when={waiting() || loading()}>
						<Loading message={t('common.loading')} />
					</Show>
				</div>
			</div>
		</>
	)
}

export interface ObjectSelectorProps<T> extends ObjectSearchProps<T> {
	label: string
	on_close: () => void
}

/** Small NetBox-style searchable object picker. */
export function ObjectSelector<T>(props: ObjectSelectorProps<T>): JSX.Element {
	return (
		<Modal title={props.label} class="object-selector" resizable on_close={props.on_close}>
			<ObjectSearch {...props} />
		</Modal>
	)
}
