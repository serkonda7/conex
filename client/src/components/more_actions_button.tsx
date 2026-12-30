/**
 * The "more actions" menu shared by row actions and the detail header.
 *
 * Three horizontal dots (`⋯`) on purpose: that is the desktop table
 * convention for per-row overflow (Gmail, GitHub, Linear) and reads as
 * "this row's actions continue". The vertical stack (`⋮`) is Material's
 * app-level overflow glyph, a wider scope than a single row's menu.
 */
import {
	DropdownMenu,
	type DropdownMenuEntry,
	type DropdownMenuItem,
} from '@serkonda7/solid-components'
import { IconCopy, IconDots, IconTrash } from '@tabler/icons-solidjs'
import type { JSX } from 'solid-js'
import { t } from '../i18n'
import { navigate } from '../lib/router'

/** Square icon chip with a menu of `items`; nothing without any item. */
export function MoreActionsButton(props: {
	/** Row or record name the menu acts on, used in the accessible label. */
	name: string
	items: readonly DropdownMenuEntry[]
}): JSX.Element {
	return (
		<DropdownMenu
			class="icon-btn"
			ariaLabel={t('common.moreActionsFor', { name: props.name })}
			items={props.items}
		>
			<IconDots size={16} />
		</DropdownMenu>
	)
}

/** "Clone" entry opening the pre-filled add form at `href`. */
export function cloneItem(href: string): DropdownMenuItem {
	return { label: t('common.clone'), icon: IconCopy, onSelect: () => navigate(href) }
}

/** "Delete" entry; `onSelect` asks for confirmation. */
export function deleteItem(onSelect: () => void): DropdownMenuItem {
	return { label: t('common.delete'), icon: IconTrash, danger: true, onSelect }
}
