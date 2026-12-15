import type { NotificationSubjectJson, NotificationSubjectType } from 'shared/src/schemas'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_notification, type NotificationJson } from '../../api/notifications'
import { DetailCard, DetailShell } from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { t, tp } from '../../i18n'
import { notificationKindLabel, providerLabel } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { formatTime } from '../../lib/time'
import {
	NotificationStateBadge,
	NotificationStateButton,
	notificationMessage,
	notificationTenant,
} from './common'

const SUBJECT_ROUTES: Record<NotificationSubjectType, string> = {
	device: 'devices',
	employee: 'employees',
}

function subjectLabel(type: NotificationSubjectType): string {
	return tp(type === 'device' ? 'entity.device' : 'entity.employee', 1)
}

/**
 * /notifications/:id — one background result: what happened, when and for
 * which tenant, and every object it touched with what it was matched to, to
 * check one by one before marking it done.
 */
export function NotificationDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [notification] = createRecord(() => props.id, fetch_notification, setError)

	return (
		<div>
			<DetailShell
				name={t('notifications.title', { id: props.id })}
				record={notification}
				loadingText={t('notifications.loadingOne')}
				emptyText={t('notifications.notFound')}
			>
				<Show when={notification()}>
					{(n: () => NotificationJson): JSX.Element => (
						<>
							<div class="page-header">
								<h2>
									{notificationMessage(n())}{' '}
									<NotificationStateBadge state={n().state} />
								</h2>
								<NotificationStateButton
									notification={n()}
									setError={setError}
									class={n().state === 'open' ? 'btn-primary' : undefined}
								/>
							</div>

							<DetailCard label={t('notifications.summary')}>
								<dt>{t('changelog.time')}</dt>
								<dd>{formatTime(n().created_at)}</dd>
								<dt>{t('common.type')}</dt>
								<dd>{notificationKindLabel(n().kind)}</dd>
								<dt>{t('notifications.source')}</dt>
								<dd>
									{n().provider === null
										? t('changelog.system')
										: providerLabel(n().provider ?? '')}
								</dd>
								<dt>{t('entity.tenant.one')}</dt>
								<dd>{notificationTenant(n())}</dd>
								<Show when={n().resolved_at}>
									{(at: () => number): JSX.Element => (
										<>
											<dt>{t('notifications.doneBy')}</dt>
											<dd>
												{t('notifications.doneByValue', {
													user: n().resolved_by ?? t('changelog.system'),
													time: formatTime(at()),
												})}
											</dd>
										</>
									)}
								</Show>
							</DetailCard>

							<section aria-label={t('notifications.subjects')}>
								<div class="page-header">
									<h3>{t('notifications.subjects')}</h3>
								</div>
								<Show
									when={n().subjects.length > 0}
									fallback={
										<p class="text-muted">{t('notifications.noSubjects')}</p>
									}
								>
									<table class="changelog-diff">
										<thead>
											<tr>
												<th>{t('common.type')}</th>
												<th>{t('changelog.object')}</th>
												<th>{t('notifications.matchedWith')}</th>
											</tr>
										</thead>
										<tbody>
											<For each={n().subjects}>
												{(s: NotificationSubjectJson): JSX.Element => (
													<tr>
														<td>{subjectLabel(s.type)}</td>
														<td>
															<a
																href={`/${SUBJECT_ROUTES[s.type]}/${s.id}`}
															>
																{s.name}
															</a>
														</td>
														<td>{s.detail ?? '—'}</td>
													</tr>
												)}
											</For>
										</tbody>
									</table>
									<Show
										when={Number(n().params.count ?? 0) > n().subjects.length}
									>
										<p class="text-muted">
											{t('notifications.subjectsCapped', {
												shown: n().subjects.length,
												count: n().params.count ?? 0,
											})}
										</p>
									</Show>
								</Show>
							</section>
						</>
					)}
				</Show>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
