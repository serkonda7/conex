import { IconPaperclip, IconX } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { priorityLabel } from 'shared/src/priority'
import {
	TICKET_FILE_MAX_BYTES,
	TICKET_FILES_MAX,
	type TicketCreated,
	type TicketWarning,
} from 'shared/src/schemas'
import type { TicketListJson, TicketTargetsJson } from 'shared/src/types'
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	type JSX,
	on,
	onCleanup,
	Show,
} from 'solid-js'
import {
	create_ticket,
	fetch_ticket_targets,
	fetch_tickets,
	type IntegrationProvider,
} from '../../api/integrations'
import { fetch_priorities } from '../../api/service_catalog'
import { formatSize } from '../../components/attachments'
import {
	Field,
	FormPage,
	FormSection,
	Hint,
	SelectField,
	TextAreaField,
	TextField,
} from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { useFormState } from '../../lib/form'
import { userStorageKey } from '../../lib/preferences'
import { createRecord, createRows } from '../../lib/resource'
import { parseId, queryParam, useLeaveGuard, useOpenerPath } from '../../lib/router'
import { sessionEmployeeId } from '../../lib/session'
import { readStoredJson, removeStored, writeStoredJson } from '../../lib/storage'
import { contextTenantRows, homePath, newObjectTenantId } from '../../lib/tenant_context'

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
 * Files to attach to the new ticket: picked, dropped onto the field or pasted
 * anywhere on the form (screenshots). Size and count are checked here; the
 * server checks them again.
 */
function TicketFilesField(props: {
	files: File[]
	onChange: (files: File[]) => void
	onError: (message: string | null) => void
}): JSX.Element {
	const [dragging, setDragging] = createSignal(false)
	const hasFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false

	function add(files: File[]): void {
		const tooLarge = files.find((file) => file.size > TICKET_FILE_MAX_BYTES)
		const next = [...props.files, ...files.filter((file) => file.size <= TICKET_FILE_MAX_BYTES)]
		if (tooLarge) {
			props.onError(
				t('ticket.fileTooLarge', {
					name: tooLarge.name,
					max: formatSize(TICKET_FILE_MAX_BYTES),
				}),
			)
		} else if (next.length > TICKET_FILES_MAX) {
			props.onError(t('ticket.tooManyFiles', { count: TICKET_FILES_MAX }))
		} else {
			props.onError(null)
		}
		props.onChange(next.slice(0, TICKET_FILES_MAX))
	}

	function pick(): void {
		const input = document.createElement('input')
		input.type = 'file'
		input.multiple = true
		input.addEventListener('change', () => add([...(input.files ?? [])]))
		input.click()
	}

	function onDragOver(e: DragEvent): void {
		if (hasFiles(e)) {
			e.preventDefault()
			setDragging(true)
		}
	}

	function onDragLeave(e: DragEvent & { currentTarget: HTMLElement }): void {
		// Moving between children fires leave events too.
		if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
			setDragging(false)
		}
	}

	function onDrop(e: DragEvent): void {
		setDragging(false)
		if (hasFiles(e)) {
			e.preventDefault()
			add([...(e.dataTransfer?.files ?? [])])
		}
	}

	// Pasted files (screenshots) anywhere on the page; pasted text is left alone.
	function onPaste(e: ClipboardEvent): void {
		const files = [...(e.clipboardData?.files ?? [])]
		if (files.length > 0) {
			e.preventDefault()
			add(files)
		}
	}
	document.addEventListener('paste', onPaste)
	onCleanup(() => document.removeEventListener('paste', onPaste))

	return (
		<Field
			label={t('ticket.files')}
			hint={
				<Hint>
					{t('ticket.filesHint', {
						count: TICKET_FILES_MAX,
						max: formatSize(TICKET_FILE_MAX_BYTES),
					})}
				</Hint>
			}
		>
			<section
				class="attachment-drop ticket-files"
				classList={{ dragging: dragging() }}
				aria-label={t('ticket.files')}
				onDragOver={onDragOver}
				onDragLeave={onDragLeave}
				onDrop={onDrop}
			>
				<Show when={props.files.length > 0}>
					<ul class="ticket-file-list">
						<For each={props.files}>
							{(file: File, index: () => number) => (
								<li>
									<span class="ticket-file-name">{file.name}</span>
									<span class="text-muted">{formatSize(file.size)}</span>
									<button
										type="button"
										class="icon-btn"
										title={t('common.removeValue', { value: file.name })}
										aria-label={t('common.removeValue', { value: file.name })}
										onClick={() =>
											props.onChange(
												props.files.filter((_, i) => i !== index()),
											)
										}
									>
										<IconX size={14} aria-hidden="true" />
									</button>
								</li>
							)}
						</For>
					</ul>
				</Show>
				<button
					type="button"
					disabled={props.files.length >= TICKET_FILES_MAX}
					onClick={pick}
				>
					<IconLabel icon={IconPaperclip}>{t('ticket.addFiles')}</IconLabel>
				</button>
				<Show when={dragging()}>
					<p class="attachment-drop-hint">{t('ticket.dropFiles')}</p>
				</Show>
			</section>
		</Field>
	)
}

/**
 * /tickets/add?device=&employee= — new external ticket (`tickets.create`)
 * for the tenant selected in the top bar (scoped users: their own): title,
 * description, priority (preset to the lowest) and the optional device and
 * employee of that tenant (only active ones linked to the ticket system, the
 * others would not reach the ticket), plus attached files. The query preselects device and employee; without
 * one, the requester's own employee is the contact when it belongs to the tenant. A tenant without
 * a company link is flagged up front and blocks creating. On success the ticket
 * number is shown and the form clears for the next ticket. Title and
 * description are kept as a per-user draft across reloads; leaving the page
 * with anything entered asks first and, when confirmed, drops the draft.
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
	const [created, setCreated] = createSignal<TicketCreated | null>(null)
	const tenantId = createMemo(newObjectTenantId)
	const tenantName = (): string | undefined =>
		contextTenantRows().find((row) => row.id === tenantId())?.name
	const [targets] = createRecord(tenantId, fetchTicketTargets, form.setError)
	const devices = (): TicketTargetsJson['devices'] | undefined => targets()?.devices
	const employees = (): TicketTargetsJson['employees'] | undefined => targets()?.employees
	// Same query as the tickets card; only its `linked` flag matters here.
	const [ticketList] = createRecord(tenantId, fetchTenantTickets)
	const notLinked = (): boolean => ticketList()?.linked === false
	const [priorities] = createRows(() => fetch_priorities({ limit: 200 }), form.setError)
	const deviceOptions = createMemo(() =>
		(devices() ?? []).map((row) => ({
			value: row.id,
			label: row.name,
			detail: [row.device_id ? `#${row.device_id}` : '', row.type, row.location ?? ''],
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
		setCreated(null)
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
		// Cleared even with warnings: the ticket exists, saving again would duplicate it.
		setCreated(res.value)
		setTitle('')
		setContent('')
		setFiles([])
		setPriorityId(lowestPriority())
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
		>
			<Show when={notLinked()}>
				<p class="form-warning" role="status">
					{t('ticket.notLinked', { provider: providerLabel(TICKET_PROVIDER) })}
				</p>
			</Show>
			<Show when={created()}>
				{(ticket: () => TicketCreated) => (
					<>
						<p class="text-success" role="status">
							{t('ticket.created', {
								provider: providerLabel(TICKET_PROVIDER),
								id: ticket().id,
							})}
						</p>
						<For each={ticket().warnings}>
							{(warning: TicketWarning) => (
								<p class="form-warning" role="alert">
									{t(
										warning.part === 'priority'
											? 'ticket.missingPriority'
											: 'ticket.missingFiles',
										{ error: warning.message },
									)}
								</p>
							)}
						</For>
					</>
				)}
			</Show>
			<FormSection title={t('ticket.details')}>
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
					maxLength={10000}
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
