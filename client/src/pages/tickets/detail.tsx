import { IconDownload } from '@tabler/icons-solidjs'
import { priorityLabel } from 'shared/src/priority'
import type { TicketCreated, TicketWarning } from 'shared/src/schemas'
import type { TicketDetailJson, TicketFileJson } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_ticket, ticket_file_url } from '../../api/integrations'
import { DetailShell } from '../../components/detail_page'
import { Empty, InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { PriorityPill } from '../../components/priority_pill'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { type Crumb, parseId, queryParam } from '../../lib/router'
import { contextTenantRows, newObjectTenantId } from '../../lib/tenant_context'
import { formatRelative, formatTime } from '../../lib/time'
import { TICKET_PROVIDER } from './add'
import { takeCreatedTicket } from './created'

/**
 * Ticket description as plain text: the ticket system stores HTML, which is
 * never rendered here (it comes from outside); line breaks are kept.
 */
function contentText(content: string): string {
	if (!/<[a-z!/][^>]*>/i.test(content)) {
		return content
	}
	const html = content
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|li|tr|h[1-6])>/gi, (tag: string) => `${tag}\n`)
	const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
	return text.replace(/\n{3,}/g, '\n\n').trim()
}

/** Time as "3 hours ago" with the exact time on hover; `—` when unknown. */
function Time(props: { seconds: number | null }): JSX.Element {
	return (
		<Show when={props.seconds} fallback="—">
			{(seconds: () => number) => (
				<span title={formatTime(seconds())}>{formatRelative(seconds())}</span>
			)}
		</Show>
	)
}

/** Confirmation of a ticket just created by the add form, with what failed. */
function CreatedNotice(props: { ticket: TicketCreated }): JSX.Element {
	return (
		<>
			<p class="text-success" role="status">
				{t('ticket.created', {
					provider: providerLabel(TICKET_PROVIDER),
					id: props.ticket.id,
				})}
			</p>
			<For each={props.ticket.warnings}>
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
	)
}

/**
 * /tickets/:id?tenant= — one external ticket (`tickets.create`) of the given
 * tenant, else of the user's only tenant or the context tenant: status,
 * priority, contact, description and the files customers may see, each
 * downloadable. The add form opens it after creating a ticket.
 */
export function TicketDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const created = takeCreatedTicket(props.id)
	const tenantId = (): number | null => parseId(queryParam('tenant')) ?? newObjectTenantId()
	const [ticket] = createRecord(
		() => ({ id: props.id, tenant: tenantId() ?? undefined }),
		(key: { id: number; tenant: number | undefined }) =>
			fetch_ticket(TICKET_PROVIDER, key.id, key.tenant),
		setError,
	)
	const name = (): string | undefined => {
		const row = ticket()
		return row ? `#${row.id} ${row.title}` : undefined
	}
	const crumbs = (): Crumb[] => {
		const tenant = tenantId()
		const row = contextTenantRows().find((r) => r.id === tenant)
		return row ? [{ label: row.name, href: `/tenants/${row.id}` }] : []
	}
	const fileUrl = (file: TicketFileJson): string =>
		ticket_file_url(TICKET_PROVIDER, props.id, file, tenantId() ?? undefined)

	return (
		<div>
			<Show when={created}>
				{(notice: () => TicketCreated) => <CreatedNotice ticket={notice()} />}
			</Show>
			<DetailShell
				name={name()}
				crumbs={crumbs()}
				record={ticket}
				loadingText={t('ticket.loadingOne')}
				emptyText={t('ticket.notFound')}
			>
				<div class="page-header detail-header">
					<h2>{name()}</h2>
				</div>

				<section class="spec-sheet" aria-label={t('ticket.details')}>
					<section>
						<h4>{t('ticket.details')}</h4>
						<dl>
							<dt>{t('common.status')}</dt>
							<dd>{ticket()?.status ?? '—'}</dd>
							<dt>{t('ticket.priority')}</dt>
							<dd>
								<Show when={ticket()?.priority} fallback="—">
									{(
										priority: () => NonNullable<TicketDetailJson['priority']>,
									) => (
										<PriorityPill
											name={priorityLabel(priority())}
											color={priority().color}
										/>
									)}
								</Show>
							</dd>
						</dl>
					</section>
					<section>
						<h4>{t('ticket.assignment')}</h4>
						<dl>
							<dt>{t('ticket.remitter')}</dt>
							<dd>{ticket()?.remitter ?? '—'}</dd>
							<dt>{tp('entity.device', 1)}</dt>
							<dd>{ticket()?.assignment ?? '—'}</dd>
						</dl>
					</section>
					<section>
						<h4>{t('ticket.timeline')}</h4>
						<dl>
							<dt>{t('ticket.createdAt')}</dt>
							<dd>
								<Time seconds={ticket()?.created_at ?? null} />
							</dd>
							<dt>{t('ticket.modified')}</dt>
							<dd>
								<Time seconds={ticket()?.modified_at ?? null} />
							</dd>
						</dl>
					</section>
					<section class="spec-sheet-notes">
						<h4>{t('common.description')}</h4>
						<Show
							when={ticket()?.content}
							fallback={<p class="text-muted">{t('common.noDescription')}</p>}
						>
							{(content: () => string) => (
								<p class="ticket-content">{contentText(content())}</p>
							)}
						</Show>
					</section>
				</section>

				<section class="component-section" aria-labelledby="ticket-files">
					<div class="card-header">
						<h3 id="ticket-files">
							{t('ticket.files')}{' '}
							<span class="badge">{ticket()?.files.length ?? 0}</span>
						</h3>
					</div>
					<Show
						when={(ticket()?.files.length ?? 0) > 0}
						fallback={<Empty message={t('ticket.noFiles')} />}
					>
						<ul class="ticket-file-list ticket-file-downloads">
							<For each={ticket()?.files}>
								{(file: TicketFileJson) => (
									<li>
										<a
											href={fileUrl(file)}
											download={file.name}
											class="ticket-file-name"
											title={t('ticket.downloadFile', { name: file.name })}
										>
											<IconLabel icon={IconDownload}>{file.name}</IconLabel>
										</a>
										<Show when={file.description}>
											<span class="text-muted">{file.description}</span>
										</Show>
										<span class="text-muted">
											<Time seconds={file.created_at} />
										</span>
									</li>
								)}
							</For>
						</ul>
					</Show>
				</section>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
