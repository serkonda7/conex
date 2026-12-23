import { IconPaperclip, IconX } from '@tabler/icons-solidjs'
import { TICKET_FILE_MAX_BYTES, TICKET_FILES_MAX } from 'shared/src/schemas'
import { createSignal, For, type JSX, onCleanup, Show } from 'solid-js'
import { formatSize } from '../../components/attachments'
import { Field, Hint } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { t } from '../../i18n'

/**
 * Files to attach to a ticket or comment: picked, dropped onto the field or
 * pasted anywhere on the page (screenshots). Size and count are checked here; the
 * server checks them again.
 */
export function TicketFilesField(props: {
	files: File[]
	onChange: (files: File[]) => void
	onError: (message: string | null) => void
}): JSX.Element {
	let section!: HTMLElement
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
		// Forms in background tabs stay mounted and must not take the files.
		if (!section.checkVisibility()) {
			return
		}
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
				ref={section}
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
