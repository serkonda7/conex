/** Opens print pages of documents in a new tab. */
import { IconPrinter } from '@tabler/icons-solidjs'
import type { DocumentKind } from 'shared/src/documents'
import type { JSX } from 'solid-js'
import { t } from '../i18n'
import { IconLabel } from './icon_label'

export function openPrintPage(
	kind: DocumentKind,
	id: number,
	/** The kind's own options. */
	query: Record<string, string> = {},
): void {
	const search = new URLSearchParams(query).toString()
	window.open(`/print/${kind}/${id}${search ? `?${search}` : ''}`, '_blank', 'noopener')
}

/** Header button that opens the print page of an object's sheet. */
export function PrintButton(props: { kind: DocumentKind; id: number }): JSX.Element {
	return (
		<button type="button" onClick={() => openPrintPage(props.kind, props.id)}>
			<IconLabel icon={IconPrinter}>{t('print.action')}</IconLabel>
		</button>
	)
}
