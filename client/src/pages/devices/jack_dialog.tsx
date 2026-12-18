import { SegmentedControl } from '@serkonda7/solid-components'
import { IconPencil, IconUnlink } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { invalidJackNameChars, JACK_NAME_MAX_LENGTH } from 'shared/src/schemas'
import type { JSX } from 'solid-js'
import { createMemo, createSignal, For, Show } from 'solid-js'
import {
	create_jack,
	delete_jack,
	type InterfaceJson,
	type PanelJackJson,
	update_jack,
} from '../../api/devices'
import { InlineError } from '../../components/feedback'
import { Hint, TextField } from '../../components/form'
import { Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { useAction } from '../../lib/resource'
import { isOutlet } from './outlet'

/** Default jack name: its port names without leading zeros (`03` + `04` → `3/4`). */
function jackName(ports: InterfaceJson[]): string {
	return ports.map((port) => port.name.replace(/^0+(?=\d)/, '')).join('/')
}

/** One existing jack: edit it in the form below, or ungroup it. */
function JackRow(props: {
	jack: PanelJackJson
	ports: InterfaceJson[]
	editing: boolean
	pending: boolean
	on_edit: () => void
	on_ungroup: () => void
}): JSX.Element {
	return (
		<li class="jack-row" classList={{ 'jack-row-editing': props.editing }}>
			<span class="jack-row-name">{props.jack.name}</span>
			<span class="jack-row-ports">
				<For each={props.ports}>{(port: InterfaceJson) => <code>{port.name}</code>}</For>
			</span>
			<button
				type="button"
				class="icon-btn"
				disabled={props.pending || props.editing}
				title={t('device.jacks.edit', { name: props.jack.name })}
				aria-label={t('device.jacks.edit', { name: props.jack.name })}
				onClick={props.on_edit}
			>
				<IconPencil size={18} />
			</button>
			<button
				type="button"
				class="icon-btn icon-btn-danger"
				disabled={props.pending}
				title={t('device.jacks.ungroup', { name: props.jack.name })}
				aria-label={t('device.jacks.ungroup', { name: props.jack.name })}
				onClick={props.on_ungroup}
			>
				<IconUnlink size={18} />
			</button>
		</li>
	)
}

/** Outlets per jack offered by "group all". */
const BULK_SIZES = [2, 3, 4] as const

/**
 * Splits `outlets` (port order) into jacks of `size` neighbouring free outlets:
 * a run breaks at an outlet that is in a jack or unpatched; a run's rest that
 * cannot fill a jack stays free.
 */
function bulkGroups(outlets: InterfaceJson[], size: number): InterfaceJson[][] {
	const groups: InterfaceJson[][] = []
	let run: InterfaceJson[] = []
	for (const port of [...outlets, null]) {
		if (port && port.jack_id === null && port.patched) {
			run.push(port)
			continue
		}
		for (let i = 0; i + size <= run.length; i += size) {
			groups.push(run.slice(i, i + size))
		}
		run = []
	}
	return groups
}

/** One faceplate tile: an outlet to pick, a jack's port to load, or an unpatched outlet. */
function OutletTile(props: {
	port: InterfaceJson
	/** The jack it belongs to, unless it is free or in the form. */
	jack: PanelJackJson | null
	/** Second tint, so neighbouring jacks stand apart. */
	alt: boolean
	picked: boolean
	/** Name shown under the port: its jack's, or the form's while picked. */
	label: string
	on_click: (e: MouseEvent) => void
}): JSX.Element {
	const unpatched = (): boolean => props.jack === null && !props.port.patched && !props.picked
	const title = (): string | undefined =>
		props.jack
			? t('device.jacks.edit', { name: props.jack.name })
			: unpatched()
				? t('device.jacks.unpatched')
				: undefined
	return (
		<button
			type="button"
			class="jack-tile"
			classList={{ 'jack-tile-in-jack': props.jack !== null, 'jack-tile-alt': props.alt }}
			disabled={unpatched()}
			aria-pressed={props.jack ? undefined : props.picked}
			title={title()}
			onClick={(e: MouseEvent) => props.on_click(e)}
		>
			<span class="jack-tile-port">{props.port.name}</span>
			<span class="jack-tile-jack">{props.label || '\u00a0'}</span>
		</button>
	)
}

/** True when both lists hold the same ids, in any order. */
function sameIds(a: readonly number[], b: readonly number[]): boolean {
	const set = new Set(a)
	return set.size === new Set(b).size && b.every((id) => set.has(id))
}

/**
 * Jacks of a patch panel: its outlets (single-position rear ports) grouped
 * behind one faceplate. Lists the jacks to edit or ungroup; the form shows
 * the panel's outlets as a faceplate to pick from (Shift: range), where a
 * jack's tile loads that jack into the form. Neighbouring free outlets can
 * also be grouped all at once, by 2, 3 or 4. Each change is saved right away.
 */
export function JackDialog(props: {
	device_id: number
	device_name: string
	ports: InterfaceJson[]
	jacks: PanelJackJson[]
	on_close: () => void
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const action = useAction(setError)
	const [picked, setPicked] = createSignal<ReadonlySet<number>>(new Set())
	const [name, setName] = createSignal('')
	const [nameEdited, setNameEdited] = createSignal(false)
	const [editingId, setEditingId] = createSignal<number | null>(null)
	/** Last clicked outlet: the start of a Shift-click range. */
	const [anchor, setAnchor] = createSignal<number | null>(null)
	const [bulkSize, setBulkSize] = createSignal<number>(2)

	const outlets = createMemo(() => props.ports.filter(isOutlet))
	/** Unjacked outlets that can be grouped: unpatched ones have no front port. */
	const freeOutlets = createMemo(() =>
		outlets().filter((port) => port.jack_id === null && port.patched),
	)
	/** The form can group: a jack is being edited, or two outlets are free. */
	const canGroup = (): boolean => editing() !== null || freeOutlets().length >= 2
	const portsOf = (jack: PanelJackJson): InterfaceJson[] =>
		outlets().filter((port) => port.jack_id === jack.id)
	/** The jack in the form, while it still exists. */
	const editing = createMemo(() => props.jacks.find((jack) => jack.id === editingId()) ?? null)
	/** Outlets to pick from: the free ones, plus the edited jack's. */
	const choices = createMemo(() => {
		const jack = editing()
		return outlets().filter(
			(port) =>
				(port.jack_id === null && port.patched) ||
				(jack !== null && port.jack_id === jack.id),
		)
	})
	const pickedPorts = (): InterfaceJson[] => choices().filter((port) => picked().has(port.id))
	const jackOf = (port: InterfaceJson): PanelJackJson | null =>
		props.jacks.find((jack) => jack.id === port.jack_id) ?? null
	/** Neighbouring free outlets split into jacks of the chosen size ("group all"). */
	const bulk = createMemo(() => bulkGroups(outlets(), bulkSize()))
	const shownName = (): string => (nameEdited() ? name() : jackName(pickedPorts()))
	/** Characters of the name the server would reject, shown while typing. */
	const invalidChars = (): string[] => invalidJackNameChars(shownName().trim())
	/** True when a typed name repeats the panel's: the jack is always shown with it. */
	const repeatsPanel = (): boolean => {
		const panel = props.device_name.trim().toLowerCase()
		return nameEdited() && panel.length > 1 && shownName().toLowerCase().includes(panel)
	}
	/** Edit mode: true when the form differs from the edited jack. */
	const changed = (): boolean => {
		const jack = editing()
		return (
			jack !== null &&
			(shownName().trim() !== jack.name ||
				!sameIds(
					jack.interface_ids,
					pickedPorts().map((port) => port.id),
				))
		)
	}

	/** Click: toggle the outlet; Shift-click: pick every outlet from the last clicked one. */
	function pick(port: InterfaceJson, e: MouseEvent): void {
		const next = new Set(picked())
		const list = choices()
		const from = list.findIndex((choice) => choice.id === anchor())
		const to = list.findIndex((choice) => choice.id === port.id)
		if (e.shiftKey && from >= 0) {
			for (const choice of list.slice(Math.min(from, to), Math.max(from, to) + 1)) {
				next.add(choice.id)
			}
		} else if (next.has(port.id)) {
			next.delete(port.id)
		} else {
			next.add(port.id)
		}
		setAnchor(port.id)
		setPicked(next)
	}

	/** A tile's click: pick it, or load the jack it belongs to into the form. */
	function clickTile(port: InterfaceJson, e: MouseEvent): void {
		const jack = jackOf(port)
		if (jack && jack.id !== editingId()) {
			startEdit(jack)
		} else {
			pick(port, e)
		}
	}

	function resetForm(): void {
		setEditingId(null)
		setAnchor(null)
		setPicked(new Set<number>())
		setName('')
		setNameEdited(false)
	}

	function startEdit(jack: PanelJackJson): void {
		setEditingId(jack.id)
		setAnchor(null)
		setPicked(new Set(jack.interface_ids))
		setName(jack.name)
		// A default name follows the picked ports, a custom one stays.
		setNameEdited(jack.name !== jackName(portsOf(jack)))
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const jack = editing()
		const ids = pickedPorts().map((port) => port.id)
		const trimmed = shownName().trim()
		const ok = await action.run(() =>
			jack
				? update_jack(props.device_id, jack.id, {
						name: trimmed !== jack.name ? trimmed : undefined,
						interface_ids: sameIds(jack.interface_ids, ids) ? undefined : ids,
					})
				: create_jack(props.device_id, { name: trimmed, interface_ids: ids }),
		)
		if (ok) {
			resetForm()
		}
	}

	/** Creates the jacks of `bulk()` one by one; stops at the first failure. */
	async function groupAll(): Promise<void> {
		const groups = bulk()
		const ok = await action.run(async () => {
			for (const ports of groups) {
				const created = await create_jack(props.device_id, {
					name: jackName(ports),
					interface_ids: ports.map((port) => port.id),
				})
				if (Result.isError(created)) {
					return created
				}
			}
			return Result.ok(undefined)
		})
		if (ok) {
			resetForm()
		}
	}

	return (
		<Modal
			title={t('device.jacks.title', { name: props.device_name })}
			class="jack-dialog"
			on_close={props.on_close}
		>
			<section class="jack-dialog-section">
				<h3>{t('entity.jack.other')}</h3>
				<Show when={props.jacks.length > 0} fallback={<p>{t('device.jacks.empty')}</p>}>
					<ul class="jack-list">
						<For each={props.jacks}>
							{(jack: PanelJackJson) => (
								<JackRow
									jack={jack}
									ports={portsOf(jack)}
									editing={editing()?.id === jack.id}
									pending={action.pending()}
									on_edit={() => startEdit(jack)}
									on_ungroup={async () => {
										const ok = await action.run(() =>
											delete_jack(props.device_id, jack.id),
										)
										if (ok && editingId() === jack.id) {
											resetForm()
										}
									}}
								/>
							)}
						</For>
					</ul>
				</Show>
			</section>
			<Show when={outlets().length > 0}>
				<section class="jack-dialog-section">
					<h3>
						{editing()
							? t('device.jacks.edit', { name: editing()?.name ?? '' })
							: canGroup()
								? t('device.jacks.new')
								: t('device.jacks.outlets')}
					</h3>
					<form class="form-stacked" onSubmit={handleSubmit}>
						<fieldset class="jack-outlets">
							<legend class="visually-hidden">{t('device.jacks.outlets')}</legend>
							<div class="jack-faceplate">
								<For each={outlets()}>
									{(port: InterfaceJson) => {
										const jack = (): PanelJackJson | null => {
											const owner = jackOf(port)
											return owner && owner.id !== editingId() ? owner : null
										}
										const isPicked = (): boolean => picked().has(port.id)
										return (
											<OutletTile
												port={port}
												jack={jack()}
												alt={
													props.jacks.findIndex(
														(other) => other.id === port.jack_id,
													) %
														2 ===
													1
												}
												picked={isPicked()}
												label={
													jack()?.name ?? (isPicked() ? shownName() : '')
												}
												on_click={(e: MouseEvent) => clickTile(port, e)}
											/>
										)
									}}
								</For>
							</div>
							<Hint>{t('device.jacks.pickHint')}</Hint>
						</fieldset>
						<Show when={canGroup()}>
							<TextField
								id="jack-name"
								label={t('common.name')}
								value={shownName()}
								onInput={(value: string) => {
									setName(value)
									setNameEdited(true)
								}}
								maxLength={JACK_NAME_MAX_LENGTH}
								required
								hint={
									<>
										<Show when={invalidChars().length > 0}>
											<p class="field-hint field-hint-error" role="status">
												{t('device.jacks.nameInvalid', {
													chars: invalidChars()
														.map((ch) =>
															ch === ' '
																? t('device.jacks.space')
																: ch,
														)
														.join(' '),
												})}
											</p>
										</Show>
										<Show when={repeatsPanel()}>
											<Hint>{t('device.jacks.namePanel')}</Hint>
										</Show>
									</>
								}
							/>
							<div class="modal-actions">
								<button
									type="submit"
									disabled={
										pickedPorts().length < 2 ||
										shownName().trim() === '' ||
										invalidChars().length > 0 ||
										(editing() !== null && !changed()) ||
										action.pending()
									}
								>
									{editing() ? t('common.save') : t('device.jacks.create')}
								</button>
								<Show when={editing()}>
									<button type="button" onClick={resetForm}>
										{t('common.cancel')}
									</button>
								</Show>
							</div>
						</Show>
					</form>
				</section>
			</Show>
			<Show when={editing() === null && bulk().length > 0}>
				<section class="jack-dialog-section">
					<h3 id="jack-bulk-label">{t('device.jacks.bulk')}</h3>
					<div class="jack-bulk">
						<SegmentedControl
							name="jack-bulk-size"
							labelledBy="jack-bulk-label"
							options={BULK_SIZES.map((size) => ({
								value: String(size),
								label: tp('device.jacks.bulkSize', size),
							}))}
							value={String(bulkSize())}
							onChange={(value: string) => setBulkSize(Number(value))}
						/>
						<p class="field-hint jack-bulk-preview">
							{tp('device.jacks.bulkPreview', bulk().length, {
								names: bulk()
									.slice(0, 3)
									.map(jackName)
									.concat(bulk().length > 3 ? ['…'] : [])
									.join(', '),
							})}
						</p>
						<button type="button" disabled={action.pending()} onClick={groupAll}>
							{t('device.jacks.bulkCreate')}
						</button>
					</div>
				</section>
			</Show>
			<div class="modal-actions">
				<button type="button" onClick={props.on_close}>
					{t('common.close')}
				</button>
			</div>
			<InlineError message={error()} alert />
		</Modal>
	)
}
