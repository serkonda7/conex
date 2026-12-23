import type { Permission } from 'shared/src/types'

/**
 * The three inventory/catalog permissions are cumulative on the role form:
 * `read` = view, `write` = view + edit, `manage` = view + edit + delete.
 * `''` grants none of them.
 */
export const OBJECT_ACCESS_LEVELS = ['read', 'write', 'manage'] as const

export type ObjectAccess = (typeof OBJECT_ACCESS_LEVELS)[number] | ''

/** Permissions covered by the object access level. */
export const OBJECT_PERMISSIONS: readonly Permission[] = ['view', 'edit', 'delete']

const GRANTS: Record<ObjectAccess, readonly Permission[]> = {
	'': [],
	read: ['view'],
	write: ['view', 'edit'],
	manage: ['view', 'edit', 'delete'],
}

/** Object permissions granted by `level`. */
export function objectPermissions(level: ObjectAccess): readonly Permission[] {
	return GRANTS[level]
}

/** Highest level a permission set reaches, judged by its strongest object permission. */
export function objectAccess(permissions: Iterable<Permission>): ObjectAccess {
	const set = new Set(permissions)
	if (set.has('delete')) {
		return 'manage'
	}
	if (set.has('edit')) {
		return 'write'
	}
	return set.has('view') ? 'read' : ''
}

/**
 * The integration permissions are cumulative the same way:
 * `write` = `integrations.write` (matching and report pages),
 * `manage` = write + `integrations.manage` (the integrations page: configure
 * and sync providers).
 */
export const INTEGRATION_ACCESS_LEVELS = ['write', 'manage'] as const

export type IntegrationAccess = (typeof INTEGRATION_ACCESS_LEVELS)[number] | ''

/** Permissions covered by the integration access level. */
export const INTEGRATION_PERMISSIONS: readonly Permission[] = [
	'integrations.write',
	'integrations.manage',
]

const INTEGRATION_GRANTS: Record<IntegrationAccess, readonly Permission[]> = {
	'': [],
	write: ['integrations.write'],
	manage: ['integrations.write', 'integrations.manage'],
}

/** Integration permissions granted by `level`. */
export function integrationPermissions(level: IntegrationAccess): readonly Permission[] {
	return INTEGRATION_GRANTS[level]
}

/** Highest integration level a permission set reaches. */
export function integrationAccess(permissions: Iterable<Permission>): IntegrationAccess {
	const set = new Set(permissions)
	if (set.has('integrations.manage')) {
		return 'manage'
	}
	return set.has('integrations.write') ? 'write' : ''
}

/**
 * The ticket permissions are cumulative the same way:
 * `write` = `tickets.write` (open, read and comment tickets),
 * `manage` = write + `tickets.manage` (also read internal comments).
 */
export const TICKET_ACCESS_LEVELS = ['write', 'manage'] as const

export type TicketAccess = (typeof TICKET_ACCESS_LEVELS)[number] | ''

/** Permissions covered by the ticket access level. */
export const TICKET_PERMISSIONS: readonly Permission[] = ['tickets.write', 'tickets.manage']

const TICKET_GRANTS: Record<TicketAccess, readonly Permission[]> = {
	'': [],
	write: ['tickets.write'],
	manage: ['tickets.write', 'tickets.manage'],
}

/** Ticket permissions granted by `level`. */
export function ticketPermissions(level: TicketAccess): readonly Permission[] {
	return TICKET_GRANTS[level]
}

/** Highest ticket level a permission set reaches. */
export function ticketAccess(permissions: Iterable<Permission>): TicketAccess {
	const set = new Set(permissions)
	if (set.has('tickets.manage')) {
		return 'manage'
	}
	return set.has('tickets.write') ? 'write' : ''
}

/**
 * The billing permissions are cumulative the same way:
 * `read` = `billing.read` (the billing page, scoped readers their own tenants),
 * `manage` = read + `billing.manage` (snapshots, finalizing, bundle rules and base price).
 */
export const BILLING_ACCESS_LEVELS = ['read', 'manage'] as const

export type BillingAccess = (typeof BILLING_ACCESS_LEVELS)[number] | ''

/** Permissions covered by the billing access level. */
export const BILLING_PERMISSIONS: readonly Permission[] = ['billing.read', 'billing.manage']

const BILLING_GRANTS: Record<BillingAccess, readonly Permission[]> = {
	'': [],
	read: ['billing.read'],
	manage: ['billing.read', 'billing.manage'],
}

/** Billing permissions granted by `level`. */
export function billingPermissions(level: BillingAccess): readonly Permission[] {
	return BILLING_GRANTS[level]
}

/** Highest billing level a permission set reaches. */
export function billingAccess(permissions: Iterable<Permission>): BillingAccess {
	const set = new Set(permissions)
	if (set.has('billing.manage')) {
		return 'manage'
	}
	return set.has('billing.read') ? 'read' : ''
}
