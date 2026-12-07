import { Result, type Result as ResultType } from 'better-result'
import type { InputEventAndTarget } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { createResource, createSignal, For, onCleanup, Show } from 'solid-js'
import { t } from '../i18n'
import { Empty, Loading } from './feedback'
import { Modal } from './modal'

/** Typing pause before the search asks the server. */
const SEARCH_DEBOUNCE_MS = 200

export interface ObjectSearchProps<T extends { id: number }> {
	placeholder?: string
	load: (search: string) => Promise<ResultType<T[], Error>>
	get_label: (object: T) => string
	/** Column next to the label, aligned across results (e.g. the type). */
	get_detail?: (object: T) => JSX.Element | undefined
	/** Second line under the label (e.g. existing cables, placement). */
	get_note?: (object: T) => JSX.Element | undefined
	on_select: (object: T) => void
}

/** Search input with a result list; the body of `ObjectSelector`. */
export function ObjectSearch<T extends { id: number }>(props: ObjectSearchProps<T>): JSX.Element {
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
	const [objects] = createResource(query, async (value: string) => {
		const result = await props.load(value)
		return Result.isError(result) ? [] : result.value
	})

	return (
		<>
			<input
				// `autofocus` only fires on page load, not for inputs mounted later.
				ref={(el: HTMLInputElement): void => queueMicrotask(() => el.focus())}
				class="object-selector-search"
				placeholder={props.placeholder ?? t('common.search')}
				aria-label={t('common.searchObjects')}
				value={search()}
				onInput={(e: InputEventAndTarget) => type(e.currentTarget.value)}
			/>
			<div class="object-selector-results">
				<Show when={!objects.loading} fallback={<Loading message={t('common.loading')} />}>
					<Show
						when={(objects() ?? []).length > 0}
						fallback={<Empty message={t('common.noMatchingObjects')} />}
					>
						<ul>
							<For each={objects() ?? []}>
								{(object: T) => (
									<li>
										<button
											type="button"
											class="object-selector-option"
											onClick={() => props.on_select(object)}
										>
											<span class="object-selector-label">
												{props.get_label(object)}
											</span>
											<small class="object-selector-detail">
												{props.get_detail?.(object)}
											</small>
											<small class="object-selector-id">#{object.id}</small>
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
				</Show>
			</div>
		</>
	)
}

export interface ObjectSelectorProps<T extends { id: number }> extends ObjectSearchProps<T> {
	label: string
	on_close: () => void
}

/** Small NetBox-style searchable object picker. */
export function ObjectSelector<T extends { id: number }>(
	props: ObjectSelectorProps<T>,
): JSX.Element {
	return (
		<Modal title={props.label} class="object-selector" on_close={props.on_close}>
			<ObjectSearch
				placeholder={props.placeholder}
				load={props.load}
				get_label={props.get_label}
				get_detail={props.get_detail}
				get_note={props.get_note}
				on_select={props.on_select}
			/>
		</Modal>
	)
}
