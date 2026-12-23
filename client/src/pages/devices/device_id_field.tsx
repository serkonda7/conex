import { Result } from 'better-result'
import { formatDeviceId } from 'shared/src/schemas'
import { createResource, type JSX, Show } from 'solid-js'
import { fetch_next_device_id } from '../../api/devices'
import { TextField } from '../../components/form'
import { t } from '../../i18n'

/** Six-digit device ID input; its hint fills in the next free ID. */
export function DeviceIdField(props: {
	id: string
	value: string
	onInput: (value: string) => void
}): JSX.Element {
	const [next] = createResource(async (): Promise<string | null> => {
		const res = await fetch_next_device_id()
		return Result.isOk(res) ? formatDeviceId(res.value.device_id) : null
	})
	return (
		<TextField
			id={props.id}
			label={t('device.deviceId')}
			placeholder="123 456"
			inputmode="numeric"
			maxLength={7}
			pattern="\d{3} ?\d{3}"
			value={props.value}
			onInput={props.onInput}
			hint={
				<Show when={next()}>
					{(id: () => string): JSX.Element => (
						<button type="button" class="link-btn" onClick={() => props.onInput(id())}>
							{t('device.useNextDeviceId', { id: id() })}
						</button>
					)}
				</Show>
			}
		/>
	)
}
