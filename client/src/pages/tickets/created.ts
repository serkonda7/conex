import type { TicketCreated } from 'shared/src/schemas'

/**
 * Ticket just created by the add form, handed to its detail page so that
 * page can confirm it and show the parts that failed (warnings).
 */
let pending: TicketCreated | null = null

export function rememberCreatedTicket(ticket: TicketCreated): void {
	pending = ticket
}

/** The remembered ticket when it is `id`; read once. */
export function takeCreatedTicket(id: number): TicketCreated | null {
	const ticket = pending?.id === id ? pending : null
	pending = null
	return ticket
}
