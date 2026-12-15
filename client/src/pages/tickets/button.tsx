import { IconTicket } from '@tabler/icons-solidjs'
import { type JSX, Show } from 'solid-js'
import { fetch_device } from '../../api/devices'
import { IconLabel } from '../../components/icon_label'
import { t } from '../../i18n'
import { createRecord } from '../../lib/resource'
import { navigate, path, routeSegments } from '../../lib/router'
import { can } from '../../lib/session'
import { contextTenantId } from '../../lib/tenant_context'

/** Id of the device shown by the current route (`/devices/:id`), else null. */
function openDeviceId(): number | null {
	const [section, id, ...rest] = routeSegments(path())
	return section === 'devices' && rest.length === 0 && id !== undefined && /^\d+$/.test(id)
		? Number(id)
		: null
}

/**
 * Top-bar "Ticket" button next to the tenant context (`tickets.create`):
 * opens `/tickets/add` as its own page, which uses the user's only tenant
 * or the selected tenant context. The device shown by the current route is
 * preselected, along with its employee when exactly one is assigned, when it
 * belongs to that tenant.
 */
export function CreateTicketButton(props: { scopeTenantId: number | null }): JSX.Element {
	const [device] = createRecord(
		() => (can('tickets.create') ? openDeviceId() : null),
		fetch_device,
	)
	const target = (): string => {
		const d = device()
		const query = new URLSearchParams()
		if (d && d.tenant_id === (props.scopeTenantId ?? contextTenantId())) {
			query.set('device', String(d.id))
			// A ticket names one contact: preselected only when unambiguous.
			const [employee, ...others] = d.employee_ids
			if (employee !== undefined && others.length === 0) {
				query.set('employee', String(employee))
			}
		}
		const qs = query.toString()
		return qs === '' ? '/tickets/add' : `/tickets/add?${qs}`
	}
	return (
		<Show when={can('tickets.create')}>
			<button
				type="button"
				class="app-topbar-ticket"
				data-tour="ticket"
				title={t('ticket.create')}
				aria-label={t('ticket.create')}
				onClick={() => navigate(target())}
			>
				<IconLabel icon={IconTicket}>{t('entity.ticket.one')}</IconLabel>
			</button>
		</Show>
	)
}
