import { IconCopy, IconSparkles } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { buildAiUpdatePrompt } from 'shared/src/ai_prompt'
import type {
	AiSourceJson,
	DeviceTypeAiUpdateJson,
	DeviceTypeUpdateChange,
	DeviceTypeUpdatePort,
	DeviceTypeUpdatePreview,
	PoeType,
} from 'shared/src/types'
import { createEffect, createSignal, For, type JSX, onCleanup, Show } from 'solid-js'
import { has_status } from '../../api/client'
import { fetch_device_roles } from '../../api/device_roles'
import {
	apply_device_type_update,
	fetch_device_type_yaml,
	generate_device_type_update,
	preview_device_type_update,
} from '../../api/templates'
import { AiChoiceField, createAiChoice } from '../../components/ai_choice'
import { AiSources } from '../../components/ai_sources'
import { InlineError, Loading } from '../../components/feedback'
import { Field, Hint } from '../../components/form'
import { confirmDiscard, Modal } from '../../components/modal'
import { t } from '../../i18n'
import {
	deviceTypeUpdateFieldLabel,
	poeModeLabel,
	poeTypeLabel,
	portKindLabel,
	yesNo,
} from '../../i18n/labels'
import { createAssistant } from '../../lib/assistant'
import { createRecord, createRows, useAction } from '../../lib/resource'
import { portLabel } from '../devices/template_sync_dialog'

function fieldValue(field: DeviceTypeUpdateChange['field'], value: string): string {
	switch (field) {
		case 'kind':
			return portKindLabel(value)
		case 'poe_mode':
			return poeModeLabel(value)
		case 'poe_type':
			return poeTypeLabel(value as PoeType)
		case 'is_full_depth':
			return yesNo(value === 'true')
		default:
			return value
	}
}

/** Marks a value inside the translated change text, so it can be colored. */
const MARK = '\u0000'

/** `field: from → to`, with the old value in red and the new one in green. */
function ChangeText(props: { change: DeviceTypeUpdateChange }): JSX.Element {
	const value = (raw: string | null): string =>
		raw === null ? '—' : fieldValue(props.change.field, raw)
	const parts = (): string[] =>
		t('device.templateSync.change', {
			field: deviceTypeUpdateFieldLabel(props.change.field),
			from: `${MARK}from${MARK}`,
			to: `${MARK}to${MARK}`,
		}).split(MARK)
	return (
		<For each={parts()}>
			{(part: string, i: () => number): JSX.Element => {
				if (i() % 2 === 0) {
					return part
				}
				return part === 'from' ? (
					<del class="diff-removed">{value(props.change.from)}</del>
				) : (
					<ins class="diff-added">{value(props.change.to)}</ins>
				)
			}}
		</For>
	)
}

export function nothingChanges(p: DeviceTypeUpdatePreview): boolean {
	return (
		p.fields.length + p.added_ports.length + p.removed_ports.length + p.changed_ports.length ===
		0
	)
}

function PortList(props: {
	title: string
	ports: DeviceTypeUpdatePort[]
	tone: 'added' | 'removed'
}): JSX.Element {
	return (
		<Show when={props.ports.length > 0}>
			<h3>{props.title}</h3>
			<ul class="template-sync-list">
				<For each={props.ports}>
					{(port: DeviceTypeUpdatePort): JSX.Element => (
						<li class={`diff-${props.tone}`}>
							<code>{portLabel(port)}</code> {portKindLabel(port.kind)}
						</li>
					)}
				</For>
			</ul>
		</Show>
	)
}

function PreviewChanges(props: { preview: DeviceTypeUpdatePreview }): JSX.Element {
	const portsChange = (): boolean =>
		props.preview.added_ports.length +
			props.preview.removed_ports.length +
			props.preview.changed_ports.length >
		0
	return (
		<>
			<Show when={props.preview.fields.length > 0}>
				<h3>{t('deviceType.aiUpdate.fields', { count: props.preview.fields.length })}</h3>
				<ul class="template-sync-list">
					<For each={props.preview.fields}>
						{(change: DeviceTypeUpdateChange): JSX.Element => (
							<li>
								<ChangeText change={change} />
							</li>
						)}
					</For>
				</ul>
			</Show>
			<PortList
				title={t('deviceType.aiUpdate.added', { count: props.preview.added_ports.length })}
				ports={props.preview.added_ports}
				tone="added"
			/>
			<PortList
				title={t('deviceType.aiUpdate.removed', {
					count: props.preview.removed_ports.length,
				})}
				ports={props.preview.removed_ports}
				tone="removed"
			/>
			<Show when={props.preview.changed_ports.length > 0}>
				<h3>
					{t('deviceType.aiUpdate.changed', {
						count: props.preview.changed_ports.length,
					})}
				</h3>
				<ul class="template-sync-list">
					<For each={props.preview.changed_ports}>
						{(port: DeviceTypeUpdatePreview['changed_ports'][number]): JSX.Element => (
							<li>
								<code>{portLabel(port)}</code>{' '}
								<For each={port.changes}>
									{(
										change: DeviceTypeUpdateChange,
										i: () => number,
									): JSX.Element => (
										<>
											{i() > 0 && ', '}
											<ChangeText change={change} />
										</>
									)}
								</For>
							</li>
						)}
					</For>
				</ul>
			</Show>
			<Show when={props.preview.unchanged_ports > 0}>
				<Hint>
					{t('deviceType.aiUpdate.unchanged', { count: props.preview.unchanged_ports })}
				</Hint>
			</Show>
			<Show when={portsChange() && props.preview.device_count > 0}>
				<Hint>
					{t('deviceType.aiUpdate.syncHint', { count: props.preview.device_count })}
				</Hint>
			</Show>
		</>
	)
}

/**
 * Refreshes an existing device type from AI-generated YAML: let the server's AI
 * generate it, or copy a prompt built from the current definition and paste the
 * answer; then review the server's preview and apply it. Editing the YAML
 * discards the preview, so what gets applied is always what was reviewed.
 * `initial_yaml` skips the prompt step's paste. `generated` opens on a result
 * already generated (bulk review): `on_generated` reports a newer one and
 * `on_conflict` an apply the server refused because the data moved on.
 */
export function AiUpdateDialog(props: {
	device_type_id: number
	model: string
	initial_yaml?: string
	generated?: DeviceTypeAiUpdateJson
	on_generated?: (result: DeviceTypeAiUpdateJson) => void
	on_conflict?: () => void
	on_applied: () => void
	on_close: () => void
}): JSX.Element {
	const seed = props.generated
	const seedYaml = seed?.yaml ?? props.initial_yaml ?? ''
	const [error, setError] = createSignal<string | null>(seed?.preview_error ?? null)
	const [yaml, setYaml] = createSignal(seedYaml)
	// Hand edits of a bulk result are lost on close, so closing asks.
	const [kept, setKept] = createSignal(seed?.yaml)
	const edited = (): boolean => kept() !== undefined && yaml() !== kept()
	const [copied, setCopied] = createSignal(false)
	const [preview, setPreview] = createSignal<DeviceTypeUpdatePreview | null>(
		seed?.preview ?? null,
	)
	const [current] = createRecord(() => props.device_type_id, fetch_device_type_yaml, setError)
	const [roles] = createRows(fetch_device_roles, setError)
	const assistant = createAssistant(setError)
	const choice = createAiChoice(assistant)
	const [generating, setGenerating] = createSignal(false)
	const [sources, setSources] = createSignal<AiSourceJson[]>(seed?.sources ?? [])
	const busy = useAction(setError)
	// Closing the dialog aborts a running generation.
	const abort = new AbortController()
	onCleanup(() => abort.abort())

	async function copyPrompt(): Promise<void> {
		const base = current()
		if (!base) {
			return
		}
		setCopied(false)
		setCopied(
			await busy.run(() =>
				Result.tryPromise({
					try: () =>
						navigator.clipboard.writeText(
							buildAiUpdatePrompt(base.yaml, roles() ?? []),
						),
					catch: () => new Error(t('import.promptCopyFailed')),
				}),
			),
		)
	}

	// Without an assistant, copy once on open as soon as the prompt's inputs load,
	// unless the YAML is already given.
	let autoCopy = !seedYaml.trim()
	createEffect(() => {
		if (autoCopy && assistant.known() && current() && !roles.loading) {
			autoCopy = false
			if (!assistant.available()) {
				void copyPrompt()
			}
		}
	})

	async function generate(): Promise<void> {
		setCopied(false)
		setPreview(null)
		setSources([])
		setGenerating(true)
		await busy.run(async () => {
			const res = await generate_device_type_update(
				props.device_type_id,
				choice.body(),
				abort.signal,
			)
			if (Result.isOk(res)) {
				setYaml(res.value.yaml)
				setPreview(res.value.preview)
				setSources(res.value.sources)
				// A refused preview keeps the YAML, to be fixed and reviewed by hand.
				setError(res.value.preview_error)
				if (props.on_generated) {
					setKept(res.value.yaml)
					props.on_generated(res.value)
				}
			}
			return res
		})
		setGenerating(false)
	}

	async function review(): Promise<void> {
		if (!yaml().trim()) {
			setError(t('deviceType.aiUpdate.pasteFirst'))
			return
		}
		await busy.run(async () => {
			const res = await preview_device_type_update(props.device_type_id, yaml())
			if (Result.isOk(res)) {
				setPreview(res.value)
			}
			return res
		})
	}

	async function apply(reviewed: DeviceTypeUpdatePreview): Promise<void> {
		let conflict = false
		const applied = await busy.run(async () => {
			const res = await apply_device_type_update(props.device_type_id, {
				yaml: yaml(),
				revision: reviewed.revision,
			})
			conflict = Result.isError(res) && has_status(res.error, 409)
			return res
		})
		if (applied) {
			props.on_applied()
			return
		}
		// A refused apply may rest on a stale preview, so it has to be redone.
		setPreview(null)
		if (conflict && props.on_conflict) {
			setError(t('aiUpdate.outdated'))
			props.on_conflict()
		}
	}

	function handleSubmit(e: SubmitEvent): void {
		e.preventDefault()
		const reviewed = preview()
		void (reviewed ? apply(reviewed) : review())
	}

	return (
		<Modal
			title={t('aiUpdate.title', { name: props.model })}
			class="ai-update-dialog"
			dirty={edited()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSubmit}>
				<AiChoiceField
					id="ai-update-model"
					assistant={assistant}
					choice={choice}
					disabled={busy.pending()}
				/>
				<div class="form-actions">
					<Show when={assistant.available()}>
						<button
							type="button"
							// The next step until there is YAML to review.
							classList={{ 'btn-primary': !yaml().trim() }}
							disabled={busy.pending()}
							onClick={() => void generate()}
						>
							<IconSparkles size={16} aria-hidden="true" /> {t('aiUpdate.generate')}
						</button>
					</Show>
					<button
						type="button"
						disabled={!current() || roles.loading || busy.pending()}
						onClick={() => void copyPrompt()}
					>
						<IconCopy size={16} aria-hidden="true" />{' '}
						{t('deviceType.aiUpdate.copyPrompt')}
					</button>
					<Show when={copied()}>
						<span class="text-success" role="status">
							{t('import.promptCopied')}
						</span>
					</Show>
				</div>
				<Show when={generating()}>
					<div role="status">
						<Loading message={t('aiUpdate.generating')} />
					</div>
				</Show>
				<Field label={t('deviceType.aiUpdate.yaml')} for="ai-update-yaml">
					<textarea
						id="ai-update-yaml"
						class="ai-update-yaml"
						rows={10}
						readOnly={generating() || busy.pending()}
						value={yaml()}
						onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) => {
							setYaml(e.currentTarget.value)
							setPreview(null)
						}}
					/>
				</Field>
				<Show when={preview()}>
					{(p: () => DeviceTypeUpdatePreview) => (
						<Show
							when={!nothingChanges(p())}
							fallback={<Hint>{t('deviceType.aiUpdate.upToDate')}</Hint>}
						>
							<PreviewChanges preview={p()} />
						</Show>
					)}
				</Show>
				<AiSources sources={sources()} />
				<InlineError message={error()} alert />
				<div class="form-actions template-sync-actions">
					<Show
						when={preview()}
						fallback={
							<button
								type="submit"
								disabled={
									busy.pending() || (assistant.available() && !yaml().trim())
								}
							>
								{busy.pending() && !generating()
									? t('deviceType.aiUpdate.reviewing')
									: t('deviceType.aiUpdate.review')}
							</button>
						}
					>
						{(p: () => DeviceTypeUpdatePreview) => (
							<button type="submit" disabled={nothingChanges(p()) || busy.pending()}>
								{t('aiUpdate.apply')}
							</button>
						)}
					</Show>
					<button
						type="button"
						onClick={() => {
							if (confirmDiscard(edited())) {
								props.on_close()
							}
						}}
						disabled={busy.pending() && !generating()}
					>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		</Modal>
	)
}
