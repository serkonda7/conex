import { Result } from 'better-result'
import { priorityLabel } from 'shared/src/priority'
import { formatDeviceId, TICKET_CONTENT_MAX } from 'shared/src/schemas'
import type { TicketListJson, TicketTargetsJson } from 'shared/src/types'
import { createEffect, createMemo, createSignal, type JSX, on, Show } from 'solid-js'
import {
	create_ticket,
	fetch_ticket_targets,
	fetch_tickets,
	type IntegrationProvider,
} from '../../api/integrations'
import { fetch_priorities } from '../../api/service_catalog'
import {
	FormPage,
	FormSection,
	Hint,
	SelectField,
	TextAreaField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { useFormState } from '../../lib/form'
import { userStorageKey } from '../../lib/preferences'
import { createRecord, createRows } from '../../lib/resource'
import { navigate, parseId, queryParam, useLeaveGuard, useOpenerPath } from '../../lib/router'
import { sessionEmployeeId } from '../../lib/session'
import { readStoredJson, removeStored, writeStoredJson } from '../../lib/storage'
import { contextTenantRows, homePath, newObjectTenantId } from '../../lib/tenant_context'
import { rememberCreatedTicket } from './created'
import { ExistingTickets } from './existing_tickets'
import { TicketFilesField } from './files_field'

/** Ticket system; TANSS is the only one so far. */
export const TICKET_PROVIDER: IntegrationProvider = 'tanss'

/** Unsent title and description, per user (files cannot be stored). */
const DRAFT_KEY = 'conex:ticket-draft'

interface TicketDraft {
	title: string
	content: string
}

/** Shared loader: the add form, the tickets card and the company link reuse one query. */
export function fetchTenantTickets(tenant: number): Promise<Result<TicketListJson, Error>> {
	return fetch_tickets(TICKET_PROVIDER, tenant)
}

/** Devices and employees a ticket of `tenant` can name. */
function fetchTicketTargets(tenant: number): Promise<Result<TicketTargetsJson, Error>> {
	return fetch_ticket_targets(TICKET_PROVIDER, tenant)
}

/**
 * /tickets/add?device=&employee= — new external ticket (`tickets.create`)
 * for the tenant selected in the top bar (scoped users: their own): title,
 * description, priority (preset to the lowest) and the optional device and
 * employee of that tenant (only active ones linked to the ticket system, the
 * others would not reach the ticket), plus attached files. The query preselects device and employee; without
 * one, the requester's own employee is the contact when it belongs to the tenant. A tenant without
 * a company link is flagged up front and blocks creating. On success the
 * ticket's detail page opens, confirming it and naming what failed. Title and
 * description are kept as a per-user draft across reloads; leaving the page
 * with anything entered asks first and, when confirmed, drops the draft.
 * The tenant's open tickets are listed beside the form to avoid duplicates.
 */
export function TicketAddPage(): JSX.Element {
	const form = useFormState()
	const openerPath = useOpenerPath()
	const [deviceId, setDeviceId] = createSignal(queryParam('device'))
	const [employeeId, setEmployeeId] = createSignal(queryParam('employee'))
	const [priorityId, setPriorityId] = createSignal('')
	const draftKey = userStorageKey(DRAFT_KEY)
	const draft = draftKey === null ? null : readStoredJson<Partial<TicketDraft>>(draftKey, {})
	const [title, setTitle] = createSignal(typeof draft?.title === 'string' ? draft.title : '')
	const [content, setContent] = createSignal(
		typeof draft?.content === 'string' ? draft.content : '',
	)
	const [files, setFiles] = createSignal<File[]>([])
	const tenantId = createMemo(newObjectTenantId)
	const tenantName = (): string | undefined =>
		contextTenantRows().find((row) => row.id === tenantId())?.name
	const [targets] = createRecord(tenantId, fetchTicketTargets, form.setError)
	const devices = (): TicketTargetsJson['devices'] | undefined => targets()?.devices
	const employees = (): TicketTargetsJson['employees'] | undefined => targets()?.employees
	const [listError, setListError] = createSignal<string | null>(null)
	// Same query as the tickets card.
	const [ticketList] = createRecord(tenantId, fetchTenantTickets, setListError)
	const notLinked = (): boolean => ticketList()?.linked === false
	const [priorities] = createRows(() => fetch_priorities({ limit: 200 }), form.setError)
	const deviceOptions = createMemo(() =>
		(devices() ?? []).map((row) => ({
			value: row.id,
			label: row.name,
			detail: [
				row.device_id ? `#${formatDeviceId(row.device_id)}` : '',
				row.type,
				row.location ?? '',
			],
		})),
	)
	const employeeOptions = createMemo(() =>
		(employees() ?? []).map((row) => ({
			value: row.id,
			label: row.name,
			detail: row.title ?? '',
		})),
	)
	const priorityOptions = createMemo(() =>
		(priorities() ?? []).map((row) => ({ value: row.id, label: priorityLabel(row) })),
	)
	// Sorted by rank, most urgent first.
	const lowestPriority = (): string => String(priorities()?.at(-1)?.id ?? '')

	createEffect(
		on(priorities, () => {
			if (priorityId() === '') {
				setPriorityId(lowestPriority())
			}
		}),
	)

	// A preselected device or employee that cannot go on the ticket is dropped;
	// the requester is the default contact.
	createEffect(
		on(targets, (loaded) => {
			if (!loaded) {
				return
			}
			const listed = (rows: { id: number }[], id: string): boolean =>
				rows.some((row) => String(row.id) === id)
			if (!listed(loaded.devices, deviceId())) {
				setDeviceId('')
			}
			if (!listed(loaded.employees, employeeId())) {
				setEmployeeId('')
			}
			const own = sessionEmployeeId()
			if (employeeId() === '' && own !== null && listed(loaded.employees, String(own))) {
				setEmployeeId(String(own))
			}
		}),
	)

	// Title and description survive a reload or a timed-out session as a draft.
	createEffect(() => {
		const next: TicketDraft = { title: title(), content: content() }
		if (draftKey === null) {
			return
		}
		if (next.title.trim() === '' && next.content.trim() === '') {
			removeStored(draftKey)
		} else {
			writeStoredJson(draftKey, next)
		}
	})

	// Files cannot be kept in a draft; leaving in-app discards the draft too.
	useLeaveGuard(
		() => title().trim() !== '' || content().trim() !== '' || files().length > 0,
		() => t('common.confirmDiscard'),
		() => {
			if (draftKey !== null) {
				removeStored(draftKey)
			}
		},
	)

	// Device and employee belong to one tenant; a new context drops them.
	createEffect(
		on(
			tenantId,
			() => {
				setDeviceId('')
				setEmployeeId('')
			},
			{ defer: true },
		),
	)

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const tenant = tenantId()
		// The form blocks submitting without a tenant.
		if (tenant === null) {
			return
		}
		if (!title().trim()) {
			form.setError(t('ticket.titleRequired'))
			return
		}
		const device = parseId(deviceId())
		const employee = parseId(employeeId())
		const priority = parseId(priorityId())
		form.setError(null)
		form.setSaving(true)
		const res = await create_ticket(TICKET_PROVIDER, {
			tenant_id: tenant,
			...(device !== null ? { device_id: device } : {}),
			...(employee !== null ? { employee_id: employee } : {}),
			...(priority !== null ? { priority_id: priority } : {}),
			title: title(),
			content: content(),
			files: files(),
		})
		form.setSaving(false)
		if (Result.isError(res)) {
			form.setError(res.error.message)
			return
		}
		// Left even with warnings: the ticket exists, saving again would duplicate it.
		setTitle('')
		setContent('')
		setFiles([])
		if (draftKey !== null) {
			removeStored(draftKey)
		}
		rememberCreatedTicket(res.value)
		navigate(`/tickets/${res.value.id}?tenant=${tenant}`)
	}

	const pageTitle = (): string => {
		const tenant = tenantName()
		return tenant === undefined
			? t('ticket.createTitle')
			: t('ticket.createTitleFor', { tenant })
	}

	return (
		<FormPage
			form={form}
			title={pageTitle()}
			cancelTo={openerPath() ?? homePath()}
			singleton
			tenant="required"
			blocked={notLinked()}
			onSubmit={handleSubmit}
			aside={
				<ExistingTickets
					tenantId={tenantId()}
					list={ticketList()}
					loading={ticketList.loading}
					error={listError()}
					title={title()}
					deviceId={parseId(deviceId())}
					employeeId={parseId(employeeId())}
				/>
			}
		>
			<Show when={notLinked()}>
				<p class="form-warning" role="status">
					{t('ticket.notLinked', { provider: providerLabel(TICKET_PROVIDER) })}
				</p>
			</Show>
			<FormSection title={t('common.details')}>
				<TextField
					id="ticket-title"
					label={t('ticket.title')}
					value={title()}
					onInput={setTitle}
					maxLength={200}
					required
					autofocus
				/>
				<SelectField
					id="ticket-priority"
					label={tp('entity.priority', 1)}
					value={priorityId()}
					onChange={setPriorityId}
					options={priorityOptions()}
					disabled={priorities.loading || priorityOptions().length === 0}
				/>
				<TextAreaField
					id="ticket-content"
					label={t('common.description')}
					value={content()}
					onInput={setContent}
					rows={8}
					maxLength={TICKET_CONTENT_MAX}
					hint={<Hint>{t('ticket.contentHint')}</Hint>}
				/>
				<TicketFilesField files={files()} onChange={setFiles} onError={form.setError} />
			</FormSection>
			<FormSection title={t('ticket.assignment')}>
				<SelectField
					id="ticket-device"
					label={tp('entity.device', 1)}
					value={deviceId()}
					onChange={setDeviceId}
					options={deviceOptions()}
					emptyLabel={t('common.selectPlaceholder')}
					disabled={tenantId() === null || targets.loading}
				/>
				<SelectField
					id="ticket-employee"
					label={tp('entity.employee', 1)}
					value={employeeId()}
					onChange={setEmployeeId}
					options={employeeOptions()}
					emptyLabel={t('common.selectPlaceholder')}
					disabled={tenantId() === null || targets.loading}
				/>
			</FormSection>
		</FormPage>
	)
}
