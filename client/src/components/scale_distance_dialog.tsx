/** Dialog of the floor plan editor's scale tool: the real distance between two points. */
import { createSignal, type JSX } from 'solid-js'
import { t } from '../i18n'
import { TextField } from './form'
import { Modal } from './modal'

/** Modal asking the real distance between the two scale points. */
export function ScaleDistanceDialog(props: {
	centimeters: number | null
	on_save: (centimeters: number) => void
	on_close: () => void
}): JSX.Element {
	const [value, setValue] = createSignal(
		props.centimeters === null ? '' : String(props.centimeters),
	)
	const parsed = (): number => Number(value())
	const valid = (): boolean =>
		/^\d+$/.test(value().trim()) && parsed() >= 1 && parsed() <= 10_000_000
	return (
		<Modal title={t('floorplan.scaleTitle')} on_close={props.on_close}>
			<form
				class="form-stacked"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					if (valid()) {
						props.on_save(parsed())
					}
				}}
			>
				<TextField
					id="floorplan-scale-centimeters"
					label={t('floorplan.scaleDistance')}
					value={value()}
					onInput={setValue}
					inputmode="numeric"
					hint={t('floorplan.scaleDistanceHint')}
					required
					autofocus
				/>
				<div class="modal-actions">
					<button type="submit" disabled={!valid()}>
						{t('common.save')}
					</button>
					<button type="button" onClick={props.on_close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		</Modal>
	)
}
