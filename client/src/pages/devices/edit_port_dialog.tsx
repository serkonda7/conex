import { IconLinkPlus, IconUnlink } from '@tabler/icons-solidjs'
import type { TraceEndToEnd, TraceLink } from 'shared/src/types'
import type { JSX } from 'solid-js'
import { createSignal, Show } from 'solid-js'
import { delete_cable } from '../../api/cables'
import { type InterfaceJson, update_interface } from '../../api/devices'
import { AddressFields, createAddressFields } from '../../components/address_fields'
import { InlineError } from '../../components/feedback'
import { TextField, ToggleField } from '../../components/form'
import { confirmDiscard, Modal } from '../../components/modal'
import { t } from '../../i18n'
import { useAction } from '../../lib/resource'
import { ConnectPortDialog } from './connect_port_dialog'
import { PortPeer } from './trace_peer'

export interface EditPortDialogProps {
	device_id: number
	iface: InterfaceJson
	/** Network port: show the enabled toggle and the MAC / IP fields. */
	show_enabled: boolean
	/** Current cable of the port; it can be connected or removed from the dialog. */
	link: TraceLink | undefined
	endToEnd: TraceEndToEnd[]
	on_saved: () => void
	/** Opens the next port row; absent on the last one (no save & next). */
	on_next?: () => void
	on_close: () => void
}

const NEXT = 'next'

/**
 * Port edit dialog: rename, (for network ports) enable/disable, MAC and IP, and connect
 * or remove the cable. Cables are changed right away; the dialog stays open.
 * Save & next (Shift+Enter) saves and continues with the next port row.
 */
export function EditPortDialog(props: EditPortDialogProps): JSX.Element {
	const [name, setName] = createSignal(props.iface.name)
	const [enabled, setEnabled] = createSignal(props.iface.enabled)
	const [wan, setWan] = createSignal(props.iface.wan)
	const [provider, setProvider] = createSignal(props.iface.wan_provider ?? '')
	/** Provider as saved: trimmed, none when empty or not a WAN port. */
	const providerValue = (): string | null => (wan() && provider().trim()) || null
	const addresses = createAddressFields(props.iface)
	const [connecting, setConnecting] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)
	let nextButton: HTMLButtonElement | undefined
	const cable = useAction(setError)
	const dirty = (): boolean =>
		name().trim() !== props.iface.name ||
		(props.show_enabled &&
			(enabled() !== props.iface.enabled ||
				wan() !== props.iface.wan ||
				providerValue() !== props.iface.wan_provider ||
				addresses.dirty()))
	const invalid = (): boolean => !name().trim() || (props.show_enabled && !!addresses.error())

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const next = (e.submitter as HTMLButtonElement | null)?.value === NEXT && props.on_next
		const trimmed = name().trim()
		if (invalid()) {
			return
		}
		const input = {
			...(trimmed !== props.iface.name ? { name: trimmed } : {}),
			...(props.show_enabled && enabled() !== props.iface.enabled
				? { enabled: enabled() }
				: {}),
			...(props.show_enabled && wan() !== props.iface.wan ? { wan: wan() } : {}),
			...(props.show_enabled && providerValue() !== props.iface.wan_provider
				? { wan_provider: providerValue() }
				: {}),
			...(props.show_enabled ? addresses.patch() : {}),
		}
		if (Object.keys(input).length === 0) {
			;(next || props.on_close)()
			return
		}
		if (await save.run(() => update_interface(props.device_id, props.iface.id, input))) {
			;(next || props.on_saved)()
		}
	}

	async function handleDisconnect(cableId: number): Promise<void> {
		await cable.run(() => delete_cable(cableId))
	}

	return (
		<>
			<Modal
				title={t('device.editPort', { name: props.iface.name })}
				dirty={dirty()}
				on_close={props.on_close}
			>
				<form
					class="form-stacked"
					onSubmit={handleSave}
					onKeyDown={(e: KeyboardEvent & { currentTarget: HTMLFormElement }): void => {
						if (e.key === 'Enter' && e.shiftKey && nextButton && !nextButton.disabled) {
							e.preventDefault()
							e.currentTarget.requestSubmit(nextButton)
						}
					}}
				>
					<Show when={props.show_enabled}>
						<ToggleField
							id="edit-port-enabled"
							label={t('common.status')}
							checked={enabled()}
							onChange={setEnabled}
							on_text={t('device.enabled')}
							off_text={t('device.disabled')}
							autofocus
						/>
					</Show>
					<TextField
						id="edit-port-name"
						label={t('common.name')}
						value={name()}
						onInput={setName}
						required
						autofocus={!props.show_enabled}
					/>
					<Show when={props.show_enabled}>
						<ToggleField
							id="edit-port-wan"
							label={t('device.wan')}
							checked={wan()}
							onChange={setWan}
							on_text={t('device.wanOn')}
							off_text={t('device.wanOff')}
						/>
						<Show when={wan()}>
							<TextField
								id="edit-port-wan-provider"
								label={t('device.wanProvider')}
								value={provider()}
								onInput={setProvider}
								placeholder={t('device.wanProviderPlaceholder')}
								maxLength={100}
							/>
						</Show>
						<AddressFields id="edit-port" fields={addresses} />
					</Show>
					<div class="field">
						<span class="field-group-label">{t('device.connection')}</span>
						<div class="field-control">
							<span class="panel-port-cell">
								<PortPeer
									link={props.link}
									endToEnd={props.endToEnd}
									iface={{ wan: wan(), wan_provider: providerValue() }}
									compact
								/>
								<Show
									when={props.link}
									fallback={
										<Show when={!props.iface.connected}>
											<button
												type="button"
												class="icon-btn icon-btn-connect"
												title={t('device.connectToPeer', {
													name: props.iface.name,
												})}
												aria-label={t('device.connectCableFor', {
													name: props.iface.name,
												})}
												onClick={(): void => {
													setError(null)
													setConnecting(true)
												}}
											>
												<IconLinkPlus size={20} />
											</button>
										</Show>
									}
								>
									{(link: () => TraceLink): JSX.Element => (
										<button
											type="button"
											class="icon-btn icon-btn-danger"
											disabled={cable.pending()}
											title={t('device.disconnectPort', {
												name: props.iface.name,
											})}
											aria-label={t('device.disconnectPort', {
												name: props.iface.name,
											})}
											onClick={(): void =>
												void handleDisconnect(link().cable_id)
											}
										>
											<IconUnlink size={20} />
										</button>
									)}
								</Show>
							</span>
						</div>
					</div>
					<div class="form-actions modal-actions">
						<div class="btn-group">
							<button type="submit" disabled={invalid() || save.pending()}>
								{t('common.save')}
							</button>
							<button
								ref={nextButton}
								type="submit"
								class="btn-outline"
								name="action"
								value={NEXT}
								title={t('device.connectNextHint')}
								disabled={!props.on_next || invalid() || save.pending()}
							>
								{t('common.saveAndNext')}
							</button>
						</div>
						<button
							type="button"
							onClick={() => confirmDiscard(dirty()) && props.on_close()}
						>
							{t('common.cancel')}
						</button>
					</div>
				</form>
				<InlineError message={error()} alert />
			</Modal>
			<Show when={connecting()}>
				<ConnectPortDialog
					iface={props.iface}
					on_connected={() => setConnecting(false)}
					on_close={() => setConnecting(false)}
				/>
			</Show>
		</>
	)
}
