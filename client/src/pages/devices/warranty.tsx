import { type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import { formatDate, warrantyState } from '../../lib/time'

/** Warranty end date of a device, as a warning pill once expired or about to. */
export function WarrantyEnd(props: { date: string | null | undefined }): JSX.Element {
	return (
		<Show when={props.date} fallback="—">
			{(date: () => string): JSX.Element => (
				<Show when={warrantyState(date())} fallback={formatDate(date())}>
					{(state: () => 'expired' | 'expiring'): JSX.Element => (
						<span class="badge badge-warning">
							{t(
								state() === 'expired'
									? 'device.warranty.expiredOn'
									: 'device.warranty.expiresOn',
								{ date: formatDate(date()) },
							)}
						</span>
					)}
				</Show>
			)}
		</Show>
	)
}
