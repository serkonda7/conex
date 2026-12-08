/**
 * AI updates for several checked list rows: the browser generates them one
 * after the other through the single-entry endpoints, then each result is
 * reviewed and applied on its own. Nothing is stored or applied on the way.
 */
import { IconSparkles } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { AiGenerate } from 'shared/src/types'
import { type Component, createSignal, For, type JSX, onCleanup, Show } from 'solid-js'
import { has_status } from '../api/client'
import { type MessageKey, t, tp } from '../i18n'
import { type Assistant, createAssistant } from '../lib/assistant'
import type { ErrorSink } from '../lib/resource'
import { AiChoiceField, createAiChoice } from './ai_choice'
import { InlineError, Loading } from './feedback'
import type { RowSelection } from './list_page'
import { confirmDiscard, Modal } from './modal'

/** Most entries of one run; each is a billed AI request. */
const BULK_LIMIT = 10

interface BulkItem {
	id: number
	name: string
}

/** The single-entry review dialog, opened on a result of the run. */
export interface BulkReviewProps<R> {
	id: number
	name: string
	result: R
	/** The dialog generated a newer result. */
	on_generated: (result: R) => void
	/** The server refused the apply: the data changed since generating. */
	on_conflict: () => void
	on_applied: () => void
	on_close: () => void
}

/** What a run needs to know about the entries of one list. */
export interface BulkAiKind<R> {
	generate: (id: number, choice: AiGenerate, signal: AbortSignal) => Promise<Result<R, Error>>
	/** Whether there is something to review. */
	changes: (result: R) => boolean
	/** Shown below the entry. */
	note: (result: R) => string | null
	Review: Component<BulkReviewProps<R>>
}

export interface BulkAi {
	assistant: Assistant
	selection: RowSelection
	count: () => number
	clear: () => void
	open: () => void
	/** Entries of the open run, or null. */
	items: () => BulkItem[] | null
	/** Closes the run; the `done` entries leave the selection. */
	close: (done: number[]) => void
}

/** Row selection and run state of a list page. */
export function createBulkAi(onError: ErrorSink): BulkAi {
	const assistant = createAssistant(onError)
	const [selected, setSelected] = createSignal<ReadonlyMap<number, string>>(new Map())
	const [items, setItems] = createSignal<BulkItem[] | null>(null)
	return {
		assistant,
		selection: {
			active: assistant.available,
			has: (id: number) => selected().has(id),
			toggle: (id: number, name: string, checked: boolean): void => {
				const next = new Map(selected())
				if (checked) {
					next.set(id, name)
				} else {
					next.delete(id)
				}
				setSelected(next)
			},
		},
		count: () => selected().size,
		clear: () => setSelected(new Map<number, string>()),
		open: () => setItems([...selected()].map(([id, name]) => ({ id, name }))),
		items,
		close: (done: number[]): void => {
			setSelected(new Map([...selected()].filter(([id]) => !done.includes(id))))
			setItems(null)
		},
	}
}

/** Header buttons of the selection. */
export function BulkAiActions(props: { bulk: BulkAi }): JSX.Element {
	const count = (): number => props.bulk.count()
	return (
		<Show when={props.bulk.selection.active()}>
			<Show when={count() > BULK_LIMIT}>
				<span class="page-header-hint">{t('bulkAi.limit', { max: BULK_LIMIT })}</span>
			</Show>
			<button
				type="button"
				disabled={count() === 0 || count() > BULK_LIMIT}
				title={count() === 0 ? t('bulkAi.selectFirst') : undefined}
				onClick={() => props.bulk.open()}
			>
				<IconSparkles size={16} aria-hidden="true" />{' '}
				{count() > 0 ? t('bulkAi.button', { count: count() }) : t('aiUpdate.button')}
			</button>
			<Show when={count() > 0}>
				<button type="button" onClick={() => props.bulk.clear()}>
					{t('bulkAi.clear')}
				</button>
			</Show>
		</Show>
	)
}

export function BulkAiDialog<R>(props: { bulk: BulkAi; kind: BulkAiKind<R> }): JSX.Element {
	return (
		<Show when={props.bulk.items()}>
			{(items: () => BulkItem[]) => (
				<BulkRun
					kind={props.kind}
					assistant={props.bulk.assistant}
					items={items()}
					on_close={props.bulk.close}
				/>
			)}
		</Show>
	)
}

type EntryState<R> =
	| { status: 'waiting' | 'generating' | 'applied' }
	| { status: 'ready' | 'unchanged'; result: R }
	| { status: 'error'; message: string }

const STATUS: Record<EntryState<never>['status'], { label: MessageKey; badge: string }> = {
	waiting: { label: 'bulkAi.waiting', badge: '' },
	generating: { label: 'bulkAi.generating', badge: 'badge-warning' },
	ready: { label: 'bulkAi.ready', badge: 'badge-planned' },
	unchanged: { label: 'bulkAi.unchanged', badge: '' },
	applied: { label: 'bulkAi.applied', badge: 'badge-active' },
	error: { label: 'bulkAi.error', badge: 'badge-inactive' },
}

/** One run over `items`; its results live only as long as the dialog. */
function BulkRun<R>(props: {
	kind: BulkAiKind<R>
	assistant: Assistant
	items: BulkItem[]
	on_close: (done: number[]) => void
}): JSX.Element {
	const choice = createAiChoice(props.assistant)
	const [states, setStates] = createSignal<ReadonlyMap<number, EntryState<R>>>(new Map())
	const [running, setRunning] = createSignal(false)
	const [limited, setLimited] = createSignal(false)
	const [reviewing, setReviewing] = createSignal<(BulkItem & { result: R }) | null>(null)
	// Closing the dialog aborts the running request and skips the rest.
	const abort = new AbortController()
	onCleanup(() => abort.abort())

	const stateOf = (id: number): EntryState<R> => states().get(id) ?? { status: 'waiting' }
	function setState(id: number, state: EntryState<R>): void {
		setStates((previous) => new Map(previous).set(id, state))
	}
	const finished = (result: R): EntryState<R> => ({
		status: props.kind.changes(result) ? 'ready' : 'unchanged',
		result,
	})
	const nextWaiting = (): BulkItem | undefined =>
		props.items.find((item) => stateOf(item.id).status === 'waiting')
	// Results are only kept here, so closing asks while some are unapplied or
	// a (billed) request is running.
	const unapplied = (): boolean =>
		running() || props.items.some((item) => stateOf(item.id).status === 'ready')

	function close(): void {
		const done = props.items.filter((item) =>
			['applied', 'unchanged'].includes(stateOf(item.id).status),
		)
		props.on_close(done.map((item) => item.id))
	}

	/** Generates the waiting entries, one request at a time. */
	async function run(): Promise<void> {
		if (running()) {
			return
		}
		setRunning(true)
		setLimited(false)
		for (let item = nextWaiting(); item; item = nextWaiting()) {
			setState(item.id, { status: 'generating' })
			const res = await props.kind.generate(item.id, choice.body(), abort.signal)
			if (abort.signal.aborted) {
				return
			}
			if (Result.isOk(res)) {
				setState(item.id, finished(res.value))
			} else if (has_status(res.error, 429)) {
				// The rest would be refused too; "Continue" picks them up.
				setState(item.id, { status: 'waiting' })
				setLimited(true)
				break
			} else {
				setState(item.id, { status: 'error', message: res.error.message })
			}
		}
		setRunning(false)
	}

	function Entry(entry: { item: BulkItem }): JSX.Element {
		const state = (): EntryState<R> => stateOf(entry.item.id)
		const note = (): string | null => {
			const current = state()
			if (current.status === 'error') {
				return current.message
			}
			return 'result' in current ? props.kind.note(current.result) : null
		}
		function review(): void {
			const current = state()
			if (current.status === 'ready') {
				setReviewing(() => ({ ...entry.item, result: current.result }))
			}
		}
		return (
			<li>
				<span>{entry.item.name}</span>
				<span class={`badge ${STATUS[state().status].badge}`}>
					{t(STATUS[state().status].label)}
				</span>
				<Show when={state().status === 'ready'}>
					<button
						type="button"
						aria-label={t('bulkAi.reviewNamed', { name: entry.item.name })}
						onClick={review}
					>
						{t('bulkAi.review')}
					</button>
				</Show>
				<Show when={state().status === 'error'}>
					<button
						type="button"
						aria-label={t('bulkAi.retryNamed', { name: entry.item.name })}
						onClick={() => {
							setState(entry.item.id, { status: 'waiting' })
							void run()
						}}
					>
						{t('aiUpdate.regenerate')}
					</button>
				</Show>
				<Show when={note()}>
					<span class="bulk-ai-note">{note()}</span>
				</Show>
			</li>
		)
	}

	return (
		<>
			<Modal
				title={tp('bulkAi.title', props.items.length)}
				class="ai-update-dialog"
				dirty={unapplied()}
				discard_message={t('bulkAi.confirmDiscard')}
				on_close={close}
			>
				<form
					class="form-stacked"
					onSubmit={(e: SubmitEvent) => {
						e.preventDefault()
						void run()
					}}
				>
					<AiChoiceField
						id="bulk-ai-model"
						assistant={props.assistant}
						choice={choice}
						disabled={running()}
					/>
					<ul class="bulk-ai-list">
						<For each={props.items}>
							{(item: BulkItem): JSX.Element => <Entry item={item} />}
						</For>
					</ul>
					<Show when={running()}>
						<div role="status">
							<Loading message={t('aiUpdate.generating')} />
						</div>
					</Show>
					<InlineError message={limited() ? t('bulkAi.rateLimited') : null} alert />
					<div class="form-actions template-sync-actions">
						<Show when={!running() && nextWaiting()}>
							<button type="submit">
								{limited() ? t('bulkAi.continue') : t('aiUpdate.generate')}
							</button>
						</Show>
						<button
							type="button"
							onClick={() => {
								if (confirmDiscard(unapplied(), t('bulkAi.confirmDiscard'))) {
									close()
								}
							}}
						>
							{running() || nextWaiting() ? t('common.cancel') : t('common.close')}
						</button>
					</div>
				</form>
			</Modal>
			<Show when={reviewing()} keyed>
				{(entry: BulkItem & { result: R }) => (
					<props.kind.Review
						id={entry.id}
						name={entry.name}
						result={entry.result}
						on_generated={(result: R) => setState(entry.id, finished(result))}
						on_conflict={() =>
							setState(entry.id, { status: 'error', message: t('aiUpdate.outdated') })
						}
						on_applied={() => {
							setState(entry.id, { status: 'applied' })
							// A late apply must not close another entry's review.
							if (reviewing()?.id === entry.id) {
								setReviewing(null)
							}
						}}
						on_close={() => setReviewing(null)}
					/>
				)}
			</Show>
		</>
	)
}
