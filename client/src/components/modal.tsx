import { Modal as BaseModal } from '@serkonda7/solid-components'
import { createUniqueId, type JSX, onCleanup, onMount } from 'solid-js'
import { t } from '../i18n'

export interface ModalProps {
	title: string
	/** Extra class on the dialog box, e.g. to widen it. */
	class?: string
	/** Unsaved changes: Escape, a backdrop click and the close button ask first. */
	dirty?: boolean
	/** Question asked then, when it is not about unsaved changes. */
	discard_message?: string
	/** Corner grip to resize it, e.g. for pickers with long lists. */
	resizable?: boolean
	on_close: () => void
	children: JSX.Element
}

/** True when the dialog may close: nothing is unsaved, or the user discards it. */
export function confirmDiscard(
	dirty: boolean | undefined,
	message: string = t('common.confirmDiscard'),
): boolean {
	return !dirty || window.confirm(message)
}

/**
 * The solid-components `Modal`, open while mounted and with its close label
 * localized. Pages import it from here instead of the package.
 */
export function Modal(props: ModalProps): JSX.Element {
	const id = createUniqueId()
	onMount(() => {
		const dialog = document.querySelector(`#${CSS.escape(id)}`)
		if (!props.resizable || !dialog) {
			return
		}
		// Open dropdowns are viewport-fixed and only follow their field on
		// scroll or window resize, so a resize of the dialog reads as a scroll.
		const observer = new ResizeObserver(() => dialog.dispatchEvent(new Event('scroll')))
		observer.observe(dialog)
		onCleanup(() => observer.disconnect())
	})
	return (
		<BaseModal
			open
			id={id}
			title={props.title}
			class={props.class}
			resizable={props.resizable}
			onBeforeClose={() => confirmDiscard(props.dirty, props.discard_message)}
			onClose={props.on_close}
			closeLabel={t('common.close')}
		>
			{props.children}
		</BaseModal>
	)
}

/** Standard submit and cancel row. Validation only disables submit. */
export function ModalFormActions(props: {
	disabled: boolean
	submitLabel?: string
	deleteAction?: JSX.Element
	on_close: () => void
}): JSX.Element {
	return (
		<div class="modal-actions">
			<button type="submit" disabled={props.disabled}>
				{props.submitLabel ?? t('common.save')}
			</button>
			<button type="button" onClick={props.on_close}>
				{t('common.cancel')}
			</button>
			{props.deleteAction}
		</div>
	)
}
