import { IconSparkles } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type {
	ManufacturerAiChange,
	ManufacturerAiField,
	ManufacturerAiSkipped,
	ManufacturerAiUpdateJson,
} from 'shared/src/types'
import { createSignal, For, type JSX, onCleanup, Show } from 'solid-js'
import { has_status } from '../../api/client'
import { apply_manufacturer_ai_update, generate_manufacturer_update } from '../../api/templates'
import { AiChoiceField, createAiChoice } from '../../components/ai_choice'
import { AiSources } from '../../components/ai_sources'
import { InlineError, Loading } from '../../components/feedback'
import { CheckboxField, Hint } from '../../components/form'
import { Modal } from '../../components/modal'
import { type MessageKey, t } from '../../i18n'
import { createAssistant } from '../../lib/assistant'
import { useAction } from '../../lib/resource'

export const FIELD_LABELS: Record<ManufacturerAiField, MessageKey> = {
	description: 'common.description',
	website: 'manufacturer.website',
	support_url: 'manufacturer.supportUrl',
}

function changeText(change: ManufacturerAiChange): string {
	return t('device.templateSync.change', {
		field: t(FIELD_LABELS[change.field]),
		from: change.from ?? '—',
		to: change.to,
	})
}

/**
 * Lets the server's AI check a manufacturer's details on request, shows what
 * would change and applies the ticked fields. `generated` opens on a result
 * already generated (bulk review): `on_generated` reports a newer one and
 * `on_conflict` an apply the server refused because the data moved on.
 */
export function ManufacturerAiUpdateDialog(props: {
	manufacturer_id: number
	name: string
	generated?: ManufacturerAiUpdateJson
	on_generated?: (result: ManufacturerAiUpdateJson) => void
	on_conflict?: () => void
	on_applied: () => void
	on_close: () => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [proposal, setProposal] = createSignal<ManufacturerAiUpdateJson | null>(
		props.generated ?? null,
	)
	const [unticked, setUnticked] = createSignal<ReadonlySet<ManufacturerAiField>>(new Set())
	const [generating, setGenerating] = createSignal(false)
	const assistant = createAssistant(setError)
	const choice = createAiChoice(assistant)
	const busy = useAction(setError)
	// Closing the dialog aborts a running generation.
	const abort = new AbortController()
	onCleanup(() => abort.abort())

	const ticked = (): ManufacturerAiChange[] =>
		(proposal()?.changes ?? []).filter((change) => !unticked().has(change.field))

	function tick(field: ManufacturerAiField, checked: boolean): void {
		const next = new Set(unticked())
		if (checked) {
			next.delete(field)
		} else {
			next.add(field)
		}
		setUnticked(next)
	}

	async function generate(): Promise<void> {
		setProposal(null)
		setUnticked(new Set<ManufacturerAiField>())
		setGenerating(true)
		await busy.run(async () => {
			const res = await generate_manufacturer_update(
				props.manufacturer_id,
				choice.body(),
				abort.signal,
			)
			if (Result.isOk(res)) {
				setProposal(res.value)
				props.on_generated?.(res.value)
			}
			return res
		})
		setGenerating(false)
	}

	async function apply(reviewed: ManufacturerAiUpdateJson): Promise<void> {
		let conflict = false
		const applied = await busy.run(async () => {
			const res = await apply_manufacturer_ai_update(props.manufacturer_id, {
				revision: reviewed.revision,
				fields: Object.fromEntries(ticked().map((change) => [change.field, change.to])),
			})
			conflict = Result.isError(res) && has_status(res.error, 409)
			return res
		})
		if (applied) {
			props.on_applied()
			return
		}
		// A refused apply may rest on a stale proposal, so it has to be redone.
		setProposal(null)
		if (conflict && props.on_conflict) {
			setError(t('aiUpdate.outdated'))
			props.on_conflict()
		}
	}

	function handleSubmit(e: SubmitEvent): void {
		e.preventDefault()
		const reviewed = proposal()
		void (reviewed ? apply(reviewed) : generate())
	}

	return (
		<Modal
			title={t('aiUpdate.title', { name: props.name })}
			class="ai-update-dialog"
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSubmit}>
				<Show when={!proposal()}>
					<AiChoiceField
						id="ai-update-model"
						assistant={assistant}
						choice={choice}
						disabled={busy.pending()}
					/>
				</Show>
				<Show when={generating()}>
					<div role="status">
						<Loading message={t('aiUpdate.generating')} />
					</div>
				</Show>
				<Show when={proposal()}>
					{(p: () => ManufacturerAiUpdateJson) => (
						<>
							<Show
								when={p().changes.length > 0}
								fallback={<Hint>{t('aiUpdate.noChanges')}</Hint>}
							>
								<For each={p().changes}>
									{(change: ManufacturerAiChange): JSX.Element => (
										<CheckboxField
											id={`ai-update-${change.field}`}
											label={changeText(change)}
											checked={!unticked().has(change.field)}
											onChange={(checked: boolean) =>
												tick(change.field, checked)
											}
											disabled={busy.pending()}
										/>
									)}
								</For>
							</Show>
							<For each={p().skipped}>
								{(skipped: ManufacturerAiSkipped): JSX.Element => (
									<Hint>
										{t('aiUpdate.skipped', {
											field: t(FIELD_LABELS[skipped.field]),
											reason: skipped.reason,
										})}
									</Hint>
								)}
							</For>
							<AiSources sources={p().sources} />
						</>
					)}
				</Show>
				<InlineError message={error()} alert />
				<div class="form-actions template-sync-actions">
					<Show
						when={proposal()}
						fallback={
							<button
								type="submit"
								disabled={!assistant.available() || busy.pending()}
							>
								<IconSparkles size={16} aria-hidden="true" />{' '}
								{t('aiUpdate.generate')}
							</button>
						}
					>
						<button type="submit" disabled={ticked().length === 0 || busy.pending()}>
							{t('aiUpdate.apply')}
						</button>
					</Show>
					<button
						type="button"
						onClick={props.on_close}
						disabled={busy.pending() && !generating()}
					>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		</Modal>
	)
}
