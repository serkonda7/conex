import { IconX } from '@tabler/icons-solidjs'
import type { ComboboxOption } from '@serkonda7/solid-components'
import { Result } from 'better-result'
import { createResource, createSignal, For, type JSX, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { create_cable_path } from '../../api/cables'
import type { DeviceListDevice, DevicePortJson } from '../../api/devices'
import { Combobox } from '../../components/combobox'
import { InlineError, Loading } from '../../components/feedback'
import { Modal, ModalFormActions } from '../../components/modal'
import { ObjectSearch } from '../../components/object_selector'
import { t } from '../../i18n'
import { portSideLabel } from '../../i18n/labels'
import { useAction } from '../../lib/resource'
import {
	type PathInput,
	type PathPass,
	type PathPlan,
	type PathStop,
	pathDeviceLoader,
	planPath,
} from './connect_path'
import { deviceLabel, deviceLoader } from './device_search'

export type ConnectPathTarget = Pick<
	PathInput,
	'device_id' | 'port_id' | 'peer_device_id' | 'peer_port_id'
>

export interface ConnectPathDialogProps extends ConnectPathTarget {
	on_connected: () => void
	on_close: () => void
}

const portOptions = (ports: readonly DevicePortJson[]): ComboboxOption[] =>
	ports.map((port) => ({
		value: port.id,
		label: port.name,
		detail: port.side === null ? '' : portSideLabel(port.side),
	}))

/**
 * Connects a port to a known peer device, directly or through patch panels
 * and PoE injectors. Shows the whole path, existing cabling included; saving
 * creates the cables it lacks.
 */
export function ConnectPathDialog(props: ConnectPathDialogProps): JSX.Element {
	const [stops, setStops] = createStore<PathStop[]>([])
	const [exits, setExits] = createSignal<Record<number, number>>({})
	const [peerPortId, setPeerPortId] = createSignal(props.peer_port_id)
	/** The device search for another stop is open. */
	const [adding, setAdding] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)

	const load = pathDeviceLoader()
	const [planned] = createResource(
		(): PathInput => ({
			device_id: props.device_id,
			port_id: props.port_id,
			stops: stops.map((stop) => ({ ...stop })),
			exits: exits(),
			peer_device_id: props.peer_device_id,
			peer_port_id: peerPortId(),
		}),
		(input: PathInput) => planPath(load, input),
	)
	/** The last plan stays visible while the next one is computed. */
	const plan = (): PathPlan | undefined => {
		const result = planned.latest
		return result && Result.isOk(result) ? result.value : undefined
	}
	const problem = (): string | null => {
		const result = planned.latest
		return result && Result.isError(result) ? result.error.message : (plan()?.problem ?? null)
	}
	const ready = (): boolean =>
		!planned.loading && problem() === null && (plan()?.cables.length ?? 0) > 0

	function addStop(device: DeviceListDevice): void {
		setAdding(false)
		setStops(stops.length, { device_id: device.id, name: device.name, port_id: null })
	}

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const cables = plan()?.cables ?? []
		if (ready() && !save.pending() && (await save.run(() => create_cable_path(cables)))) {
			props.on_connected()
		}
	}

	/** Way through a panel or injector: its ports, or a picker for the open one. */
	const passPorts = (pass: PathPass, entered = false): JSX.Element => {
		const port = (side: DevicePortJson | null): JSX.Element => {
			const { pick } = pass
			return pick && side?.id !== pick.arrival_id ? (
				<Combobox
					value={String(pick.port_id ?? '')}
					onChange={(value: string): void => {
						setExits((all) => ({ ...all, [pick.arrival_id]: Number(value) }))
					}}
					options={portOptions(pick.ports)}
					ariaLabel={t('connectPath.outPort', { name: pass.device.name })}
					placeholder={t('connectPath.pickOut')}
				/>
			) : (
				<code>{side?.name}</code>
			)
		}
		return (
			<>
				<Show when={!entered}>{port(pass.in)}</Show>
				<span aria-hidden="true">→</span>
				{port(pass.out)}
			</>
		)
	}

	const existing = (passes: readonly PathPass[]): JSX.Element => (
		<For each={passes}>
			{(pass: PathPass): JSX.Element => (
				<li class="text-muted">
					<span class="connect-path-device">{pass.device.name}</span>
					<span class="connect-path-ports">{passPorts(pass)}</span>
				</li>
			)}
		</For>
	)

	const stopRow = (stop: PathStop, index: () => number): JSX.Element => {
		const state = (): PathPlan['stops'][number] | undefined => plan()?.stops[index()]
		return (
			<>
				<li>
					<span class="connect-path-device">{stop.name}</span>
					<span class="connect-path-ports">
						<Combobox
							value={String(stop.port_id ?? '')}
							onChange={(value: string): void => {
								setStops(index(), 'port_id', value === '' ? null : Number(value))
							}}
							options={portOptions(state()?.ports ?? [])}
							ariaLabel={t('connectPath.inPort', { name: stop.name })}
							placeholder={t('connectPath.pickIn')}
						/>
						<Show when={state()?.passes[0]}>
							{(pass: () => PathPass): JSX.Element => <>{passPorts(pass(), true)}</>}
						</Show>
					</span>
					<button
						type="button"
						class="btn-small"
						aria-label={t('common.removeValue', { value: stop.name })}
						onClick={(): void => {
							setStops((list) => list.filter((other) => other !== stop))
						}}
					>
						<IconX size={14} />
					</button>
				</li>
				{existing(state()?.passes.slice(1) ?? [])}
			</>
		)
	}

	return (
		<Modal
			title={t('connectPath.title', {
				name: plan() ? `${plan()?.start.device.name}: ${plan()?.start.port.name}` : '',
			})}
			class="connect-path-dialog"
			dirty={stops.length > 0}
			on_close={props.on_close}
		>
			<form class="connect-path-form" onSubmit={handleSave}>
				<Show
					when={plan()}
					fallback={
						<Show when={planned.loading}>
							<Loading message={t('common.loading')} />
						</Show>
					}
				>
					{(path: () => PathPlan): JSX.Element => (
						<ol class="connect-path">
							<li>
								<strong class="connect-path-device">
									{path().start.device.name}
								</strong>
								<span class="connect-path-ports">
									<code>{path().start.port.name}</code>
								</span>
							</li>
							{existing(path().start_passes)}
							<For each={stops}>{stopRow}</For>
							{existing(path().end_passes)}
							<li>
								<strong class="connect-path-device">{path().peer.name}</strong>
								<span class="connect-path-ports">
									<Show
										when={props.peer_port_id === null}
										fallback={<code>{path().peer_port?.name}</code>}
									>
										<Combobox
											value={String(path().peer_port?.id ?? '')}
											onChange={(value: string): void => {
												setPeerPortId(value === '' ? null : Number(value))
											}}
											options={portOptions(path().peer_ports)}
											ariaLabel={t('connectPath.peerPort', {
												name: path().peer.name,
											})}
											placeholder={t('connectPath.pickPeer')}
										/>
									</Show>
								</span>
							</li>
						</ol>
					)}
				</Show>
				<Show
					when={adding() && plan()?.open_port}
					fallback={
						<Show when={plan()?.open_port}>
							<div>
								<button type="button" onClick={() => setAdding(true)}>
									{t('connectPath.addStop')}
								</button>
							</div>
						</Show>
					}
				>
					{(open: () => DevicePortJson): JSX.Element => (
						<div>
							<ObjectSearch
								placeholder={t('connectPath.addStop')}
								load={deviceLoader(
									{ compatible_with: open().id, pass_through: true },
									() => true,
								)}
								get_label={deviceLabel}
								get_detail={(device: DeviceListDevice) => device.device_type_model}
								get_note={(device: DeviceListDevice) =>
									device.rack_name ?? device.location_name ?? undefined
								}
								on_select={(device: DeviceListDevice): void => addStop(device)}
							/>
						</div>
					)}
				</Show>
				<InlineError message={problem()} />
				<ModalFormActions
					disabled={!ready() || save.pending()}
					submitLabel={t('device.connect')}
					on_close={props.on_close}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
