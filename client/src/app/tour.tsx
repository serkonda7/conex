/**
 * Guided tour of the app shell: where navigation, search, tickets, help and
 * the account settings are. Starts once on sign-in until the user finishes
 * or skips it (`users.tour_version` below `TOUR_VERSION`), and again on
 * request from the account settings.
 *
 * Steps follow the session, not role names: each one is left out when its
 * permission is missing, and the sidebar steps cover only the groups the
 * user can open. While it runs, the sidebar shows full width with every
 * group unfolded. So a technician sees the catalog and quick-add
 * steps, a tenant-scoped customer login sees its own tenant and the ticket
 * button. A step whose element is not on screen (e.g. the sidebar on narrow
 * screens) shows as a centered card.
 *
 * Tours of a page ({@link runTour}) are started from the account settings
 * and not tracked per user.
 */

import { Result } from 'better-result'
import { createEffect, createSignal, type JSX, on, onCleanup, onMount, Show } from 'solid-js'
import { markTourSeen, type SessionUser } from '../api/auth'
import { t } from '../i18n'
import { path, routeSegments } from '../lib/router'
import { can, isScoped, sessionTenantIds } from '../lib/session'
import { APP_TITLE } from './auth_page'
import { modifierKey } from './command_palette'
import { setTourExpanded, tourDashboardElement, tourNavGroups } from './sidebar'

/** Raise to offer the tour again to everyone, e.g. after the navigation changed. */
export const TOUR_VERSION = 1

type Placement = 'right' | 'bottom'

export interface TourStep {
	title: string
	body: string
	/** Element to highlight; a step without one shows centered. */
	target?: () => Element | null
	/** Further element highlighted with the target, e.g. a panel it opened. */
	also?: () => Element | null
	/** Runs before the step shows (e.g. opens a panel); the returned function undoes it on leaving. */
	enter?: () => (() => void) | undefined
	placement?: Placement
	/** Shows the target as hovered (e.g. a sidebar entry with its hover actions). */
	hover?: boolean
}

/** Element marked `data-tour="<id>"` in the shell. */
export function marked(id: string): () => Element | null {
	return () => document.querySelector(`[data-tour="${id}"]`)
}

/** Steps for the signed-in session, in display order. */
function tourSteps(user: SessionUser): TourStep[] {
	const scoped = isScoped()
	const steps: TourStep[] = [
		{
			title: t('tour.welcome.title', { app: APP_TITLE }),
			body: t('tour.welcome.body', { role: user.view_as?.name ?? user.role.name }),
		},
		{
			title: t('entity.dashboard'),
			body: t(scoped ? 'tour.dashboard.scoped' : 'tour.dashboard.body'),
			target: tourDashboardElement,
			placement: 'right',
		},
	]
	// Customization belongs to the list tour, beside the saved filters and layouts.
	for (const group of tourNavGroups().filter((g) => g.key !== 'app.navGroup.customization')) {
		steps.push({
			title: group.label,
			body: group.description,
			target: group.element,
			placement: 'right',
		})
	}
	if (can('edit')) {
		steps.push({
			title: t('tour.quickAdd.title'),
			body: t('tour.quickAdd.body'),
			target: () =>
				document
					.querySelector('.app-sidebar .nav-sidebar-action:first-of-type:not(:disabled)')
					?.closest('.nav-sidebar-item') ?? null,
			placement: 'right',
			hover: true,
		})
	}
	const fixedTenant = scoped && (sessionTenantIds()?.length ?? 0) <= 1
	steps.push({
		title: t(fixedTenant ? 'tour.tenant.fixedTitle' : 'tour.tenant.title'),
		body: t(fixedTenant ? 'tour.tenant.fixed' : 'tour.tenant.body'),
		target: marked('tenant'),
		placement: 'bottom',
	})
	if (can('tickets.create')) {
		steps.push({
			title: t('ticket.create'),
			body: t('tour.ticket.body'),
			target: marked('ticket'),
			placement: 'bottom',
		})
	}
	steps.push(
		{
			title: t('palette.title'),
			body: t('tour.search.body', { key: `${modifierKey()}+K` }),
			target: marked('search'),
			placement: 'bottom',
		},
		{
			title: t('app.help'),
			body: t('tour.help.body'),
			target: marked('help'),
			placement: 'bottom',
		},
		{
			title: t('account.settings'),
			body: t('tour.account.body'),
			target: marked('account'),
			placement: 'bottom',
		},
	)
	return steps
}

/** The running tour: the app shell tour, or the steps of a page tour. */
const [running, setRunning] = createSignal<'app' | (() => TourStep[]) | null>(null)

/** Starts the app shell tour (from the account settings). */
export function startTour(): void {
	setRunning('app')
}

/** Starts a tour of the current page, e.g. after opening a page to show. */
export function runTour(steps: () => TourStep[]): void {
	setRunning(() => steps)
}

/** Usernames the tour was offered to on sign-in in this page load (the shell remounts on a language switch). */
const offered = new Set<string>()

/** Forms opened by a deep link keep their focus; the tour waits for the next sign-in. */
function onForm(routePath: string): boolean {
	const last = routeSegments(routePath).at(-1)
	return last === 'add' || last === 'edit' || last === 'import'
}

/** A target's on-screen box; null when missing or not rendered. */
function visibleRect(el: Element | null | undefined): DOMRect | null {
	const rect = el?.getBoundingClientRect()
	return rect && rect.width > 0 && rect.height > 0 ? rect : null
}

/** The box around both, or whichever is there. */
function unionRect(a: DOMRect | null, b: DOMRect | null): DOMRect | null {
	if (!a || !b) {
		return a ?? b
	}
	const left = Math.min(a.left, b.left)
	const top = Math.min(a.top, b.top)
	return new DOMRect(
		left,
		top,
		Math.max(a.right, b.right) - left,
		Math.max(a.bottom, b.bottom) - top,
	)
}

const GAP = 12
const MARGIN = 8
/** Space around the highlighted element. */
const PAD = 4

/** Card position next to `rect`, kept inside the viewport. */
function cardPosition(
	rect: DOMRect | null,
	card: { width: number; height: number },
	placement: Placement,
): { left: number; top: number } {
	const vw = window.innerWidth
	const vh = window.innerHeight
	const clamp = (v: number, max: number): number => Math.max(MARGIN, Math.min(v, max - MARGIN))
	if (!rect) {
		return { left: (vw - card.width) / 2, top: (vh - card.height) / 2 }
	}
	const fitsRight = rect.right + GAP + card.width <= vw - MARGIN
	if (placement === 'right' && fitsRight) {
		return { left: rect.right + GAP, top: clamp(rect.top, vh - card.height) }
	}
	const below = rect.bottom + GAP + card.height <= vh - MARGIN
	return {
		left: clamp(rect.left, vw - card.width),
		top: below ? rect.bottom + GAP : clamp(rect.top - GAP - card.height, vh - card.height),
	}
}

/** Tour overlay, mounted once in the signed-in shell. */
export function GuidedTour(props: { user: SessionUser }): JSX.Element {
	onMount(() => {
		const user = props.user
		if (
			offered.has(user.username) ||
			user.view_as !== null ||
			(user.tour_version ?? 0) >= TOUR_VERSION ||
			onForm(path())
		) {
			return
		}
		offered.add(user.username)
		startTour()
	})

	function end(app: boolean): void {
		setRunning(null)
		if (!app) {
			return
		}
		void markTourSeen(TOUR_VERSION).then((res) => {
			if (Result.isError(res)) {
				console.error('Saving the tour state failed', res.error)
			}
		})
	}

	return (
		<Show when={running()} keyed>
			{(tour: 'app' | (() => TourStep[])) => (
				<TourDialog
					steps={tour === 'app' ? tourSteps(props.user) : tour()}
					expandSidebar={tour === 'app'}
					onEnd={() => end(tour === 'app')}
				/>
			)}
		</Show>
	)
}

function TourDialog(props: {
	steps: TourStep[]
	/** Unfolds the sidebar for steps on its entries. */
	expandSidebar: boolean
	onEnd: () => void
}): JSX.Element {
	const steps = props.steps
	const [index, setIndex] = createSignal(0)
	const [rect, setRect] = createSignal<DOMRect | null>(null)
	const [position, setPosition] = createSignal<{ left: number; top: number } | null>(null)
	let dialog: HTMLDialogElement | undefined
	let card: HTMLDivElement | undefined
	let primary: HTMLButtonElement | undefined

	const step = (): TourStep => steps[index()] ?? (steps[0] as TourStep)
	const last = (): boolean => index() === steps.length - 1

	function layout(): void {
		const current = unionRect(visibleRect(step().target?.()), visibleRect(step().also?.()))
		setRect(current)
		if (card) {
			setPosition(
				cardPosition(
					current,
					{ width: card.offsetWidth, height: card.offsetHeight },
					step().placement ?? 'bottom',
				),
			)
		}
	}

	// Per step: bring the target into view, then place the card once it rendered.
	createEffect(
		on(index, () => {
			const leave = step().enter?.()
			if (leave) {
				onCleanup(leave)
			}
			const target = step().target?.()
			target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
			if (step().hover && target) {
				target.classList.add('tour-hover')
				onCleanup(() => target.classList.remove('tour-hover'))
			}
			setPosition(null)
			requestAnimationFrame(() => {
				layout()
				primary?.focus()
			})
		}),
	)

	// Unfold the sidebar before the first step measures its targets.
	if (props.expandSidebar) {
		setTourExpanded(true)
		onCleanup(() => setTourExpanded(false))
	}

	onMount(() => {
		dialog?.showModal()
		window.addEventListener('resize', layout)
		window.addEventListener('scroll', layout, true)
		onCleanup(() => {
			window.removeEventListener('resize', layout)
			window.removeEventListener('scroll', layout, true)
		})
	})

	function end(): void {
		dialog?.close()
		props.onEnd()
	}

	function onKeyDown(e: KeyboardEvent): void {
		if (e.key === 'ArrowRight' && !last()) {
			setIndex(index() + 1)
		} else if (e.key === 'ArrowLeft' && index() > 0) {
			setIndex(index() - 1)
		}
	}

	return (
		<dialog
			ref={dialog}
			class="tour"
			aria-labelledby="tour-title"
			aria-describedby="tour-body"
			onCancel={(e: Event) => {
				e.preventDefault()
				end()
			}}
			onKeyDown={onKeyDown}
			// Keeps panels a step opened from closing on outside presses.
			on:pointerdown={(e: PointerEvent) => e.stopPropagation()}
		>
			<div
				class="tour-backdrop"
				classList={{ 'tour-spotlight': rect() !== null }}
				style={(() => {
					const r = rect()
					return r
						? {
								left: `${r.left - PAD}px`,
								top: `${r.top - PAD}px`,
								width: `${r.width + 2 * PAD}px`,
								height: `${r.height + 2 * PAD}px`,
							}
						: {}
				})()}
			/>
			<div
				ref={card}
				class="tour-card"
				style={{
					left: `${position()?.left ?? 0}px`,
					top: `${position()?.top ?? 0}px`,
					visibility: position() ? 'visible' : 'hidden',
				}}
			>
				<p class="tour-progress">
					{t('tour.progress', { step: index() + 1, total: steps.length })}
				</p>
				<h3 id="tour-title">{step().title}</h3>
				<p id="tour-body">{step().body}</p>
				<div class="tour-actions">
					<button
						ref={primary}
						type="button"
						class="btn-primary"
						onClick={() => (last() ? end() : setIndex(index() + 1))}
					>
						{last() ? t('tour.finish') : t('tour.next')}
					</button>
					<Show when={index() > 0}>
						<button type="button" onClick={() => setIndex(index() - 1)}>
							{t('common.back')}
						</button>
					</Show>
					<Show when={!last()}>
						<button type="button" class="tour-skip" onClick={end}>
							{t('tour.skip')}
						</button>
					</Show>
				</div>
			</div>
		</dialog>
	)
}
