/**
 * Logo of the MSP or of a customer: the current image, upload or replace, and
 * remove. Changes save at once, not with the form's Save, like attachments.
 * The owner decides the endpoints; this shows the result through `onChanged`.
 */
import { Result } from 'better-result'
import { createSignal, type JSX, Show } from 'solid-js'
import { logo_file_url } from '../api/attachments'
import { t } from '../i18n'
import { useAction } from '../lib/resource'
import { checkFile, pickFiles } from './attachments'
import { InlineError } from './feedback'
import { Hint } from './form'

/** An owner whose logo id changes with its logo. */
export interface LogoHolder {
	logo_attachment_id: number | null
}

export function LogoField<T extends LogoHolder>(props: {
	id: string
	/** Alt text of the image. */
	alt: string
	logoId: number | null
	hint: string
	upload: (file: File) => Promise<Result<T, Error>>
	remove: () => Promise<Result<T, Error>>
	onChanged: (next: T) => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const action = useAction(setError)

	async function change(run: () => Promise<Result<T, Error>>): Promise<void> {
		await action.run(async () => {
			const res = await run()
			if (Result.isOk(res)) {
				props.onChanged(res.value)
			}
			return res
		})
	}

	function pick(): void {
		pickFiles(false, (files: File[]) => {
			const file = files[0]
			if (!file) {
				return
			}
			const invalid = checkFile(file)
			if (invalid !== null) {
				setError(invalid)
				return
			}
			void change(() => props.upload(file))
		})
	}

	return (
		<div class="logo-field" id={props.id}>
			<Show when={props.logoId} fallback={<span class="logo-empty">{t('logo.empty')}</span>}>
				{(id: () => number) => (
					<img class="logo-preview" src={logo_file_url(id())} alt={props.alt} />
				)}
			</Show>
			<div class="logo-actions">
				<button type="button" disabled={action.pending()} onClick={pick}>
					{action.pending()
						? t('logo.uploading')
						: props.logoId === null
							? t('logo.upload')
							: t('logo.replace')}
				</button>
				<Show when={props.logoId !== null}>
					<button
						type="button"
						class="btn-outline"
						disabled={action.pending()}
						onClick={() => void change(props.remove)}
					>
						{t('common.remove')}
					</button>
				</Show>
			</div>
			<Hint>{props.hint}</Hint>
			<InlineError message={error()} />
		</div>
	)
}
