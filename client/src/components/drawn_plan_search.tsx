/**
 * Search of the plan view: racks, devices, outlets, rooms, desks and
 * employees (by their desk) on this plan and, below, on the building's other
 * floors. `/` focuses it, the arrow keys and Enter pick, Escape clears. A hit
 * of this plan is shown in place; one on another floor opens that plan there.
 * Other floors and employees load once a search starts.
 */
import {
	IconArmchair,
	IconBox,
	IconDoor,
	IconPlug,
	IconSearch,
	IconServer,
	IconUser,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { InputEventAndTarget } from 'shared/src/types'
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	type JSX,
	on,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { Dynamic } from 'solid-js/web'
import {
	type FloorplanDrawingJson,
	type FloorplanOccupantsJson,
	fetch_drawing,
	fetch_drawing_occupants,
	fetch_drawing_stack,
} from '../api/floorplan_drawings'
import { type MessageKey, t } from '../i18n'
import { type FloorplanFocus, floorplanHref } from '../lib/floorplan_link'
import type { IconComponent } from '../lib/icons'
import { floorHits, type HitKind, matchHits, type SearchHit } from './drawn_plan_search_index'
import { InlineError, Loading } from './feedback'
import { settled } from './floorplan_popover'
import { typingIn } from './zoom_viewport'

/** Hits listed per floor; more are counted. */
const FLOOR_MAX = 20

const KINDS: Record<HitKind, { icon: IconComponent; label: MessageKey }> = {
	rack: { icon: IconBox, label: 'drawnPlan.kindRack' },
	device: { icon: IconServer, label: 'drawnPlan.kindDevice' },
	outlet: { icon: IconPlug, label: 'drawnPlan.kindOutlet' },
	room: { icon: IconDoor, label: 'drawnPlan.kindRoom' },
	desk: { icon: IconArmchair, label: 'drawnPlan.kindDesk' },
	employee: { icon: IconUser, label: 'drawnPlan.kindEmployee' },
}

/** What loads once a search starts. */
interface Building {
	floors: FloorplanDrawingJson[]
	occupants: FloorplanOccupantsJson | null
	error: string | null
}

/** The other floors' plans (lowest first) and the occupants; keeps what did load. */
async function loadBuilding(id: number): Promise<Building> {
	const [stack, occupants] = await Promise.all([
		settled(() => fetch_drawing_stack(id)),
		settled(() => fetch_drawing_occupants(id)),
	])
	const floors = Result.isError(stack)
		? []
		: await Promise.all(stack.value.map((floor) => settled(() => fetch_drawing(floor.id))))
	const results: Result<unknown, Error>[] = [stack, occupants, ...floors]
	const failed = results.find((result) => Result.isError(result))
	return {
		floors: floors.flatMap((floor) => (Result.isError(floor) ? [] : [floor.value])),
		occupants: Result.isError(occupants) ? null : occupants.value,
		error: failed && Result.isError(failed) ? failed.error.message : null,
	}
}

interface Group {
	drawing: FloorplanDrawingJson
	hits: (SearchHit & { index: number })[]
	more: number
}

export function PlanSearch(props: {
	drawing: FloorplanDrawingJson
	/** Shows a hit of this plan. */
	on_pick: (focus: FloorplanFocus) => void
}): JSX.Element {
	const listId = createUniqueId()
	const [query, setQuery] = createSignal('')
	const [open, setOpen] = createSignal(false)
	const [active, setActive] = createSignal(0)
	// Signals, not a resource: reading a loading one would suspend the page.
	const [building, setBuilding] = createSignal<Building>()
	const [loading, setLoading] = createSignal(false)
	let input!: HTMLInputElement
	let list: HTMLDivElement | undefined

	const load = async (): Promise<void> => {
		setLoading(true)
		setBuilding(await loadBuilding(props.drawing.id))
		setLoading(false)
	}

	const floors = createMemo(() => {
		const loaded = building()
		const occupants = loaded?.occupants ?? null
		return [props.drawing, ...(loaded?.floors ?? [])].map((drawing) => ({
			drawing,
			hits: floorHits(drawing, occupants),
		}))
	})
	const groups = createMemo((): Group[] => {
		let index = 0
		return floors().flatMap(({ drawing, hits }) => {
			const found = matchHits(hits, query())
			if (found.length === 0) {
				return []
			}
			return [
				{
					drawing,
					hits: found.slice(0, FLOOR_MAX).map((entry) => ({ ...entry, index: index++ })),
					more: Math.max(0, found.length - FLOOR_MAX),
				},
			]
		})
	})
	const count = (): number => groups().reduce((sum, group) => sum + group.hits.length, 0)
	const shown = (): boolean => open() && query().trim() !== ''

	createEffect(on(query, () => setActive(0)))
	createEffect(() => {
		active()
		list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
	})

	const change = (next: string): void => {
		const restarted = query() === ''
		setQuery(next)
		setOpen(true)
		// Once; a failed load is tried again when a new search starts.
		const retry = restarted && building()?.error
		if (next.trim() !== '' && !loading() && (!building() || retry)) {
			void load()
		}
	}

	const href = (group: Group, entry: SearchHit): string =>
		floorplanHref(group.drawing.id, entry.focus)

	const onKeyDown = (e: KeyboardEvent): void => {
		if (e.isComposing) {
			return
		}
		if (e.key === 'Escape') {
			// Its own: an open popover stays.
			e.preventDefault()
			e.stopPropagation()
			if (query() === '') {
				input.blur()
			} else {
				change('')
			}
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault()
			setOpen(true)
			const step = e.key === 'ArrowDown' ? 1 : -1
			setActive(count() === 0 ? 0 : (active() + step + count()) % count())
		} else if (e.key === 'Enter' && shown()) {
			e.preventDefault()
			// The link's click handles the pick, on this floor or another.
			list?.querySelector<HTMLAnchorElement>('[aria-selected="true"]')?.dispatchEvent(
				new MouseEvent('click', {
					bubbles: true,
					cancelable: true,
					ctrlKey: e.ctrlKey,
					metaKey: e.metaKey,
				}),
			)
		}
	}

	const onPick = (e: MouseEvent, group: Group, entry: SearchHit): void => {
		// Modified clicks open the plan in a new tab.
		if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) {
			return
		}
		setOpen(false)
		if (group.drawing.id === props.drawing.id) {
			e.preventDefault()
			props.on_pick(entry.focus)
		}
	}

	onMount(() => {
		const onShortcut = (e: KeyboardEvent): void => {
			if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typingIn(e.target)) {
				e.preventDefault()
				input.focus()
				input.select()
			}
		}
		window.addEventListener('keydown', onShortcut)
		onCleanup(() => window.removeEventListener('keydown', onShortcut))
	})

	return (
		<search class="drawn-plan-search">
			<div class="drawn-plan-search-field">
				<IconSearch size={14} aria-hidden="true" />
				<input
					ref={input}
					type="text"
					role="combobox"
					aria-label={t('drawnPlan.search')}
					aria-expanded={shown()}
					aria-controls={listId}
					aria-autocomplete="list"
					aria-activedescendant={
						shown() && count() > 0 ? `${listId}-${active()}` : undefined
					}
					aria-keyshortcuts="/"
					placeholder={t('drawnPlan.search')}
					title={t('drawnPlan.withKey', { name: t('drawnPlan.search'), key: '/' })}
					autocomplete="off"
					spellcheck={false}
					value={query()}
					onInput={(e: InputEventAndTarget) => change(e.currentTarget.value)}
					onFocus={() => setOpen(true)}
					onBlur={() => setOpen(false)}
					onKeyDown={onKeyDown}
				/>
			</div>
			<div
				class="drawn-plan-search-results"
				hidden={!shown()}
				// Keeps the focus in the input, also on the scrollbar.
				ref={(el: HTMLDivElement) =>
					el.addEventListener('mousedown', (e: MouseEvent) => e.preventDefault())
				}
			>
				<div ref={list} id={listId} role="listbox" aria-label={t('drawnPlan.search')}>
					<For each={groups()}>
						{(group: Group) => (
							// a listbox group, not a form's fieldset
							<div role="group" aria-label={group.drawing.owner_name}>
								<div class="drawn-plan-search-floor" aria-hidden="true">
									{group.drawing.owner_name}
								</div>
								<For each={group.hits}>
									{(entry: SearchHit & { index: number }) => (
										<a
											href={href(group, entry)}
											id={`${listId}-${entry.index}`}
											class="drawn-plan-search-option"
											role="option"
											tabIndex={-1}
											aria-selected={entry.index === active()}
											onPointerMove={() => setActive(entry.index)}
											on:click={(e: MouseEvent) => onPick(e, group, entry)}
										>
											<Dynamic
												component={KINDS[entry.kind].icon}
												size={14}
												aria-label={t(KINDS[entry.kind].label)}
											/>
											<span class="drawn-plan-search-label">
												{entry.label}
											</span>
											<Show when={entry.detail}>
												<span class="drawn-plan-search-detail">
													{entry.detail}
												</span>
											</Show>
										</a>
									)}
								</For>
								<Show when={group.more > 0}>
									<div class="drawn-plan-search-note">
										{t('drawnPlan.moreItems', { count: group.more })}
									</div>
								</Show>
							</div>
						)}
					</For>
				</div>
				<Show when={loading()}>
					<Loading message={t('common.loading')} />
				</Show>
				<Show when={!loading() && count() === 0}>
					<div class="drawn-plan-search-note" role="status">
						{t('common.noMatchingObjects')}
					</div>
				</Show>
				<InlineError message={building()?.error ?? null} />
			</div>
		</search>
	)
}
