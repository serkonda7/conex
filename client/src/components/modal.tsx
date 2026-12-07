import { Modal as BaseModal } from '@serkonda7/solid-components'
import type { JSX } from 'solid-js'
import { t } from '../i18n'

export interface ModalProps {
	title: string
	/** Extra class on the dialog box, e.g. to widen it. */
	class?: string
	/** Unsaved changes: Escape, a backdrop click and the close button ask first. */
	dirty?: boolean
	/** Question asked then, when it is not about unsaved changes. */
	discard_message?: string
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
	return (
		<BaseModal
			open
			title={props.title}
			class={props.class}
			onBeforeClose={() => confirmDiscard(props.dirty, props.discard_message)}
			onClose={props.on_close}
			closeLabel={t('common.close')}
		>
			{props.children}
		</BaseModal>
	)
}
