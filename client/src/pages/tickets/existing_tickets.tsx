import { priorityLabel } from 'shared/src/priority'
import type { OpenTicketJson, TicketListJson } from 'shared/src/types'
import { createEffect, createMemo, createSignal, For, type JSX, on, Show } from 'solid-js'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { PriorityPill } from '../../components/priority_pill'
import { t } from '../../i18n'
import { formatRelative, formatTime } from '../../lib/time'
import { findSimilarTickets } from './similar'

/** Tickets in no other group listed before "Show all". */
const PREVIEW_ROWS = 10

/** One open ticket; opens in a new tab so the unsent ticket stays. */
function TicketItem(props: { ticket: OpenTicketJson; tenantId: number | null }): JSX.Element {
	const changed = (): number | null => props.ticket.modified_at ?? props.ticket.created_at
	return (
		<li>
			<a
				href={`/tickets/${props.ticket.id}?tenant=${props.tenantId}`}
				target="_blank"
				rel="noopener"
			>
				{props.ticket.title}
			</a>
			<div class="existing-ticket-meta text-muted">
				<span>#{props.ticket.id}</span>
				<Show when={props.ticket.status}>
					<span>{props.ticket.status}</span>
				</Show>
				<Show when={props.ticket.priority}>
					{(priority: () => NonNullable<OpenTicketJson['priority']>) => (
						<PriorityPill name={priorityLabel(priority())} color={priority().color} />
					)}
				</Show>
				<Show when={changed()}>
					{(time: () => number) => (
						<span title={formatTime(time())}>{formatRelative(time())}</span>
					)}
				</Show>
			</div>
		</li>
	)
}

/** Tickets under a heading; nothing without tickets. */
function TicketGroup(props: {
	heading: string | null
	tickets: OpenTicketJson[]
	tenantId: number | null
}): JSX.Element {
	return (
		<Show when={props.tickets.length > 0}>
			<Show when={props.heading}>
				<h4 class="existing-tickets-heading">{props.heading}</h4>
			</Show>
			<ul class="existing-tickets">
				<For each={props.tickets}>
					{(ticket: OpenTicketJson) => (
						<TicketItem ticket={ticket} tenantId={props.tenantId} />
					)}
				</For>
			</ul>
		</Show>
	)
}

/**
 * Open tickets of the tenant beside the new ticket form, so an existing one
 * is not reported twice: those with a similar title first, then those of the
 * chosen device, those the chosen employee reported and the others.
 */
export function ExistingTickets(props: {
	tenantId: number | null
	list: TicketListJson | null | undefined
	loading: boolean
	error: string | null
	/** Title typed so far. */
	title: string
	deviceId: number | null
	employeeId: number | null
}): JSX.Element {
	const [showAll, setShowAll] = createSignal(false)
	createEffect(
		on(
			() => props.tenantId,
			() => setShowAll(false),
			{ defer: true },
		),
	)
	const tickets = (): OpenTicketJson[] => props.list?.tickets ?? []
	const similar = createMemo(() => findSimilarTickets(props.title, tickets()))
	const groups = createMemo(() => {
		const device: OpenTicketJson[] = []
		const employee: OpenTicketJson[] = []
		const other: OpenTicketJson[] = []
		for (const ticket of tickets()) {
			if (similar().includes(ticket)) {
				continue
			}
			if (props.deviceId !== null && ticket.device_id === props.deviceId) {
				device.push(ticket)
			} else if (props.employeeId !== null && ticket.employee_id === props.employeeId) {
				employee.push(ticket)
			} else {
				other.push(ticket)
			}
		}
		return { device, employee, other }
	})
	const matched = (): boolean =>
		similar().length + groups().device.length + groups().employee.length > 0

	return (
		<>
			<div class="card-header">
				<h3>
					{t('ticket.openTickets')}{' '}
					<Show when={props.list?.linked}>
						<span class="badge">{tickets().length}</span>
					</Show>
				</h3>
				<Show when={props.list?.fetched_at}>
					{(time: () => number) => (
						<span class="text-muted" title={formatTime(time())}>
							{formatRelative(time())}
						</span>
					)}
				</Show>
			</div>
			<Show when={props.loading && !props.list}>
				<Loading message={t('ticket.loading')} />
			</Show>
			<Show when={props.list?.linked && tickets().length === 0}>
				<Empty message={t('ticket.noOpenTickets')} />
			</Show>
			<TicketGroup
				heading={t('ticket.openSimilar')}
				tickets={similar()}
				tenantId={props.tenantId}
			/>
			<TicketGroup
				heading={t('ticket.openForDevice')}
				tickets={groups().device}
				tenantId={props.tenantId}
			/>
			<TicketGroup
				heading={t('ticket.openForEmployee')}
				tickets={groups().employee}
				tenantId={props.tenantId}
			/>
			<TicketGroup
				heading={matched() ? t('ticket.openOther') : null}
				tickets={showAll() ? groups().other : groups().other.slice(0, PREVIEW_ROWS)}
				tenantId={props.tenantId}
			/>
			<Show when={!showAll() && groups().other.length > PREVIEW_ROWS}>
				<button type="button" class="link-btn" onClick={() => setShowAll(true)}>
					{t('common.showAll', { count: groups().other.length })}
				</button>
			</Show>
			<InlineError message={props.error} />
		</>
	)
}
