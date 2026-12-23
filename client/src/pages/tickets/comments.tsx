import { Result } from 'better-result'
import { TICKET_CONTENT_MAX } from 'shared/src/schemas'
import type { TicketCommentJson, TicketWarning } from 'shared/src/types'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { comment_ticket } from '../../api/integrations'
import { Empty, InlineError } from '../../components/feedback'
import { Hint, TextAreaField } from '../../components/form'
import { t } from '../../i18n'
import { useFormState } from '../../lib/form'
import { useLeaveGuard } from '../../lib/router'
import { TICKET_PROVIDER } from './add'
import { contentText, Time } from './content'
import { TicketFilesField } from './files_field'

/** One comment: who wrote it and when, then its text. */
function Comment(props: { comment: TicketCommentJson }): JSX.Element {
	return (
		<li class="card">
			<div class="ticket-comment-head">
				<strong>{props.comment.author ?? t('ticket.unknownAuthor')}</strong>
				<span class="text-muted">
					<Time seconds={props.comment.created_at} />
				</span>
				<Show when={props.comment.internal}>
					<span class="badge">{t('ticket.internal')}</span>
				</Show>
			</div>
			<Show when={props.comment.title}>
				<p class="ticket-comment-title">{props.comment.title}</p>
			</Show>
			<Show when={props.comment.content}>
				{(content: () => string) => <p class="ticket-content">{contentText(content())}</p>}
			</Show>
		</li>
	)
}

/** Form adding a comment, files or both; leaving with anything entered asks first. */
function CommentForm(props: { ticketId: number; tenantId: number | null }): JSX.Element {
	const form = useFormState()
	const [content, setContent] = createSignal('')
	const [files, setFiles] = createSignal<File[]>([])
	const [warnings, setWarnings] = createSignal<TicketWarning[]>([])
	const dirty = (): boolean => content().trim() !== '' || files().length > 0
	useLeaveGuard(dirty, () => t('common.confirmDiscard'))

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		if (!dirty() || form.saving()) {
			return
		}
		form.setError(null)
		setWarnings([])
		form.setSaving(true)
		const res = await comment_ticket(
			TICKET_PROVIDER,
			props.ticketId,
			{ content: content(), files: files() },
			props.tenantId ?? undefined,
		)
		form.setSaving(false)
		if (Result.isError(res)) {
			form.setError(res.error.message)
			return
		}
		// Cleared even with warnings: sending again would duplicate what was stored.
		setContent('')
		setFiles([])
		setWarnings(res.value.warnings)
	}

	return (
		<form class="card form-stacked ticket-comment-form" onSubmit={handleSubmit}>
			<TextAreaField
				id="ticket-comment"
				label={t('ticket.comment')}
				value={content()}
				onInput={setContent}
				rows={4}
				maxLength={TICKET_CONTENT_MAX}
				disabled={form.saving()}
				hint={<Hint>{t('ticket.contentHint')}</Hint>}
			/>
			<TicketFilesField files={files()} onChange={setFiles} onError={form.setError} />
			<For each={warnings()}>
				{(warning: TicketWarning) => (
					<p class="form-warning" role="alert">
						{t('ticket.missingFiles', { error: warning.message })}
					</p>
				)}
			</For>
			<InlineError message={form.error()} alert />
			<div class="form-actions">
				<button type="submit" disabled={form.saving() || !dirty()}>
					{form.saving() ? t('common.saving') : t('ticket.addComment')}
				</button>
			</div>
		</form>
	)
}

/** Comments of a ticket, oldest first, and the form to add one. */
export function TicketComments(props: {
	ticketId: number
	tenantId: number | null
	comments: TicketCommentJson[]
}): JSX.Element {
	return (
		<section aria-labelledby="ticket-comments">
			<div class="section-header">
				<h3 id="ticket-comments">
					{t('common.comments')} <span class="badge">{props.comments.length}</span>
				</h3>
			</div>
			<Show
				when={props.comments.length > 0}
				fallback={<Empty message={t('ticket.noComments')} />}
			>
				<ol class="ticket-comments">
					<For each={props.comments}>
						{(comment: TicketCommentJson) => <Comment comment={comment} />}
					</For>
				</ol>
			</Show>
			<CommentForm ticketId={props.ticketId} tenantId={props.tenantId} />
		</section>
	)
}
