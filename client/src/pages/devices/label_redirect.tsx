import { Result } from 'better-result'
import { createResource, type JSX, Show } from 'solid-js'
import { fetch_device_by_device_id } from '../../api/devices'
import { InlineError, Loading } from '../../components/feedback'
import { t } from '../../i18n'
import { navigate } from '../../lib/router'

/**
 * Target of a device's QR code label (`/d/<device ID>`): opens the device
 * holding that ID in place of the short link.
 */
export function DeviceLabelRedirect(props: { id: number }): JSX.Element {
	const [error] = createResource(
		() => props.id,
		async (id: number): Promise<string | null> => {
			const res = await fetch_device_by_device_id(String(id).padStart(6, '0'))
			if (Result.isError(res)) {
				return res.error.message
			}
			navigate(`/devices/${res.value.id}`, { replace: true })
			return null
		},
	)
	return (
		<Show when={error()} fallback={<Loading message={t('common.loading')} />}>
			{(message: () => string): JSX.Element => <InlineError message={message()} />}
		</Show>
	)
}
