/** Options only the monthly report has. */
import { previousMonth } from 'shared/src/documents'
import { createEffect, createSignal, type JSX } from 'solid-js'
import { t } from '../i18n'
import { Field } from './form'

export function MspReportFields(props: {
	/** The options as query parameters. */
	on_change: (query: Record<string, string>) => void
}): JSX.Element {
	const [period, setPeriod] = createSignal(previousMonth())
	// A cleared field leaves the server's default.
	createEffect(() => {
		const value = period()
		props.on_change(value ? { period: value } : ({} as Record<string, string>))
	})
	return (
		<Field label={t('print.month')} for="print-period">
			<input
				id="print-period"
				type="month"
				pattern="\d{4}-(0[1-9]|1[0-2])"
				placeholder="YYYY-MM"
				required
				value={period()}
				onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
					setPeriod(e.currentTarget.value)
				}
			/>
		</Field>
	)
}
