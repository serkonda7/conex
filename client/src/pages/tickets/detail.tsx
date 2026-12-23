import { IconFile, IconPhoto } from '@tabler/icons-solidjs'
import { priorityLabel } from 'shared/src/priority'
import type { TicketCreated, TicketWarning } from 'shared/src/schemas'
import type { TicketDetailJson, TicketFileJson } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_ticket, ticket_file_url } from '../../api/integrations'
import { DetailShell } from '../../components/detail_page'
import { ExternalPageLinks } from '../../components/external_system_link'
import { Empty, InlineError } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { PriorityPill } from '../../components/priority_pill'
import { t, tp } from '../../i18n'
import { providerLabel } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { type Crumb, goTo, parseId, queryParam } from '../../lib/router'
import { can } from '../../lib/session'
import { contextTenantRows, newObjectTenantId } from '../../lib/tenant_context'
import { TICKET_PROVIDER } from './add'
import { TicketComments } from './comments'
import { contentText, Time } from './content'
import { takeCreatedTicket } from './created'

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

/** Name linked to its conex page when it is known and viewable; `—` without a name. */
function ObjectLink(props: {
	name: string | null | undefined
	id: number | null | undefined
	path: string
}): JSX.Element {
	const href = (): string | null =>
		props.name && props.id && can('view') ? `${props.path}/${props.id}` : null
	return (
		<Show when={href()} fallback={props.name ?? '—'}>
			{(to: () => string) => (
				<a href={to()} onClick={(e: MouseEvent) => goTo(e, to())}>
					{props.name}
				</a>
			)}
		</Show>
	)
}

/**
 * /tickets/:id?tenant= — one external ticket (`tickets.write`) of the given
 * tenant, else of the user's only tenant or the context tenant: description
 * and comments with a form to add to them, beside the details and the files
 * customers may see, each downloadable. Internal comments are listed for
 * `tickets.manage` only (filtered by the server). The add form opens it after creating
 * a ticket.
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
					<h2>{ticket()?.title}</h2>
				</div>
				<div class="detail-subheading">
					<span class="page-subtitle">#{props.id}</span>
					<Show when={ticket()?.status}>
						{(status: () => string) => (
							<span>
								<span class="badge">{status()}</span>
							</span>
						)}
					</Show>
					<Show when={ticket()?.priority}>
						{(priority: () => NonNullable<TicketDetailJson['priority']>) => (
							<span>
								<PriorityPill
									name={priorityLabel(priority())}
									color={priority().color}
								/>
							</span>
						)}
					</Show>
					<Show when={ticket()?.url}>
						{(url: () => string) => (
							<ExternalPageLinks
								pages={[{ provider: TICKET_PROVIDER, url: url() }]}
							/>
						)}
					</Show>
				</div>

				<div class="ticket-layout">
					<div class="ticket-main">
						<section class="card" aria-labelledby="ticket-description">
							<div class="card-header">
								<h3 id="ticket-description">{t('common.description')}</h3>
							</div>
							<Show
								when={ticket()?.content}
								fallback={<p class="text-muted">{t('common.noDescription')}</p>}
							>
								{(content: () => string) => (
									<p class="ticket-content">{contentText(content())}</p>
								)}
							</Show>
						</section>
						<TicketComments
							ticketId={props.id}
							tenantId={tenantId()}
							comments={ticket()?.comments ?? []}
						/>
					</div>

					<aside class="ticket-aside">
						<section class="card" aria-labelledby="ticket-details">
							<div class="card-header">
								<h3 id="ticket-details">{t('common.details')}</h3>
							</div>
							<dl class="ticket-facts">
								<dt>{t('ticket.remitter')}</dt>
								<dd>
									<ObjectLink
										name={ticket()?.remitter}
										id={ticket()?.employee_id}
										path="/employees"
									/>
								</dd>
								<dt>{tp('entity.device', 1)}</dt>
								<dd>
									<ObjectLink
										name={ticket()?.assignment}
										id={ticket()?.device_id}
										path="/devices"
									/>
								</dd>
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

						<section class="card" aria-labelledby="ticket-files">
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
								<ul class="ticket-downloads">
									<For each={ticket()?.files}>
										{(file: TicketFileJson) => (
											<li>
												<a
													href={fileUrl(file)}
													download={file.name}
													title={t('ticket.downloadFile', {
														name: file.name,
													})}
												>
													<IconLabel
														icon={
															file.kind === 'image'
																? IconPhoto
																: IconFile
														}
													>
														{file.name}
													</IconLabel>
												</a>
												<Show when={file.description}>
													<span>{file.description}</span>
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
					</aside>
				</div>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
