import { IconLinkPlus, IconUnlink } from '@tabler/icons-solidjs'
import { WIFI_KINDS } from 'shared/src/ports'
import type {
	TraceEndToEnd,
	TraceLink,
	WirelessLinkJson,
	WirelessMembership,
} from 'shared/src/types'
import type { JSX } from 'solid-js'
import { createMemo, createSignal, Show } from 'solid-js'
import { delete_cable } from '../../api/cables'
import { type InterfaceJson, update_interface } from '../../api/devices'
import { fetch_wireless_networks } from '../../api/wireless_networks'
import { AddressFields, createAddressFields } from '../../components/address_fields'
import { InlineError } from '../../components/feedback'
import { Hint, MultiSelectField, SelectField, TextField, ToggleField } from '../../components/form'
import { confirmDiscard, Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { createRowsFor, useAction } from '../../lib/resource'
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
	/** Wireless networks of a Wi-Fi port. */
	wireless: WirelessLinkJson[]
	/** The device's tenant and site, which limit the networks a Wi-Fi port can take part in. */
	tenant_id: number | null
	site_id: number | null
	on_saved: () => void
	/** Opens the next port row; absent on the last one (no save & next). */
	on_next?: () => void
	on_close: () => void
}

const NEXT = 'next'

/**
 * Port edit dialog: rename, (for network ports) enable/disable, MAC and IP,
 * (for Wi-Fi ports) the networks it broadcasts or joins, and connect or remove the cable. Cables are changed right away; the dialog stays open.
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
	const [error, setError] = createSignal<string | null>(null)
	const wifi = WIFI_KINDS.has(props.iface.kind) && props.iface.side === null
	const idsOf = (role: WirelessLinkJson['role']): string[] =>
		props.wireless
			.filter((link) => link.role === role)
			.map((link) => String(link.wireless_network_id))
	const [joined, setJoined] = createSignal(idsOf('client')[0] ?? '')
	const [broadcast, setBroadcast] = createSignal(idsOf('ap'))
	const [networks] = createRowsFor(
		() => wifi && props.tenant_id,
		(tenant: number) => fetch_wireless_networks({ tenant }),
		setError,
	)
	/** Networks of the device's tenant open to its site. */
	const networkOptions = createMemo(() =>
		(networks() ?? [])
			.filter((n) => n.site_id === null || n.site_id === props.site_id)
			.map((n) => ({ value: String(n.id), label: n.name })),
	)
	const memberships = (): WirelessMembership[] => [
		...broadcast().map((id) => ({ wireless_network_id: Number(id), role: 'ap' as const })),
		...(joined() ? [{ wireless_network_id: Number(joined()), role: 'client' as const }] : []),
	]
	const wirelessDirty = (): boolean =>
		wifi &&
		(joined() !== (idsOf('client')[0] ?? '') ||
			[...broadcast()].sort().join() !== [...idsOf('ap')].sort().join())
	const [connecting, setConnecting] = createSignal(false)
	const save = useAction(setError)
	let nextButton: HTMLButtonElement | undefined
	const cable = useAction(setError)
	const dirty = (): boolean =>
		name().trim() !== props.iface.name ||
		wirelessDirty() ||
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
			...(wirelessDirty() ? { wireless: memberships() } : {}),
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
						<AddressFields
							id="edit-port"
							fields={addresses}
							tenant_id={props.tenant_id}
							site_id={props.site_id}
						/>
					</Show>
					<Show when={wifi}>
						<Show
							when={props.tenant_id !== null}
							fallback={<Hint>{t('wireless.needsTenant')}</Hint>}
						>
							<SelectField
								id="edit-port-wifi-joins"
								label={t('wireless.joins')}
								value={joined()}
								onChange={setJoined}
								options={networkOptions()}
								emptyLabel={t('wireless.noNetwork')}
								add={{
									label: tp('entity.wirelessNetwork', 1),
									href: '/wireless-networks/add',
								}}
							/>
							<MultiSelectField
								id="edit-port-wifi-broadcasts"
								label={t('wireless.broadcasts')}
								values={broadcast()}
								onChange={setBroadcast}
								options={networkOptions()}
							/>
						</Show>
					</Show>
					<div class="field">
						<span class="field-group-label">{t('device.connection')}</span>
						<div class="field-control">
							<span class="panel-port-cell">
								<PortPeer
									link={props.link}
									endToEnd={props.endToEnd}
									iface={{ wan: wan(), wan_provider: providerValue() }}
									wireless={props.wireless}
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
