/**
 * Banner above every page once a newer build is deployed, recommending a
 * reload that bypasses the browser cache.
 */
import { IconRefresh, IconX } from '@tabler/icons-solidjs'
import { type JSX, onMount, Show } from 'solid-js'
import { t } from '../i18n'
import { dismissUpdate, startUpdateCheck, updateAvailable } from '../lib/app_update'

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform)

/** "New version available" notice with the hard-reload shortcut and dismiss. */
export function UpdateBanner(): JSX.Element {
	onMount(startUpdateCheck)

	return (
		<Show when={updateAvailable()}>
			<div class="update-banner" role="status">
				<IconRefresh size={18} aria-hidden="true" />
				<span class="update-banner-text">
					{t('update.banner', { mod: IS_MAC ? '⌘' : t('palette.ctrl') })}
				</span>
				<button type="button" class="icon-btn" onClick={dismissUpdate}>
					<IconX size={16} aria-hidden="true" />
					<span class="visually-hidden">{t('update.dismiss')}</span>
				</button>
			</div>
		</Show>
	)
}
