import type { DropdownMenuItem } from '@serkonda7/solid-components'
import { IconReplace } from '@tabler/icons-solidjs'
import { portKindsCompatible } from 'shared/src/ports'
import type { DeviceStatus, TraceLink } from 'shared/src/types'
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js'
import {
	type DeviceDetail,
	type DeviceRow,
	fetch_device,
	fetch_interfaces,
	type InterfaceJson,
	migrate_device,
} from '../../api/devices'
import { InlineError, Loading } from '../../components/feedback'
import { CheckboxField, type FormOption, Hint, SelectField } from '../../components/form'
import { Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { deviceRoleLabel, deviceStatusLabel } from '../../i18n/labels'
import { createRecord, createRowsFor, useAction } from '../../lib/resource'
import { navigate } from '../../lib/router'
import { DeviceAssignmentSearch } from './availability'
import { DeviceStatusBadge } from './status'
import { portLabel } from './template_sync_dialog'

/** Statuses the old device can take on, retired first. */
const STATUSES: readonly DeviceStatus[] = ['decommissioned', 'inactive', 'active']

/** Detail page ⋯ menu item that opens the {@link MigrateDeviceDialog}. */
export function migrateDeviceAction(onSelect: () => void): DropdownMenuItem {
	return { label: t('device.migrate.button'), icon: IconReplace, onSelect }
}

export interface MigrateDeviceDialogProps {
	device: DeviceDetail
	/** The device's ports and their cables (by local port id). */
	ports: readonly InterfaceJson[]
	links: ReadonlyMap<number, TraceLink>
	/** Virtual machines the device (or its cluster) hosts. */
	vm_count: number
	on_close: () => void
}

/** A port of the old device with its cable. */
interface CabledPort {
	port: InterfaceJson
	link: TraceLink
}

/** A free port of the new device the cable to `link`'s far end fits on. */
function fits(port: InterfaceJson, link: TraceLink): boolean {
	return (
		port.patched && !port.connected && portKindsCompatible(port.kind, link.peer_interface.kind)
	)
}

/** Last number in a port name: `Gi1/0/5` -> 5, `Port 07` -> 7, `mgmt` -> null. */
function portNumber(name: string): number | null {
	const match = /(\d+)\D*$/.exec(name)
	return match ? Number(match[1]) : null
}

/**
 * Migrates a device to its replacement (a new switch, PC, …): pick the new
 * device, then which cables move to which of its ports (by default the
 * port with the same name, else with the same kind and number), and
 * whether placement, tenant and employees, VMs and the name go along. The
 * old device takes on a new status, decommissioned by default. The server
 * re-validates everything in one transaction.
 */
export function MigrateDeviceDialog(props: MigrateDeviceDialogProps): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [targetId, setTargetId] = createSignal<number | null>(null)
	const [target] = createRecord(targetId, fetch_device, setError)
	const [targetPorts] = createRowsFor(targetId, fetch_interfaces, setError)
	/** Chosen new port per old port id; missing entries take the default. */
	const [choices, setChoices] = createSignal<Record<number, string>>({})
	const [placement, setPlacement] = createSignal(true)
	const [assignment, setAssignment] = createSignal(true)
	const [vms, setVms] = createSignal(true)
	const [name, setName] = createSignal(true)
	const [status, setStatus] = createSignal<string>('decommissioned')
	const save = useAction(setError)
	const cabled = createMemo((): CabledPort[] =>
		props.ports.flatMap((port) => {
			const link = props.links.get(port.id)
			return link ? [{ port, link }] : []
		}),
	)
	/**
	 * Default new port per old port id: the port with the same side and name,
	 * else one with the same side, kind and number, if the cable fits it.
	 * Each new port takes at most one cable.
	 */
	const defaults = createMemo((): Map<number, string> => {
		const free = (targetPorts() ?? []).filter((other) => other.patched && !other.connected)
		const used = new Set<number>()
		const result = new Map<number, string>()
		const assign = (same: (port: InterfaceJson, other: InterfaceJson) => boolean): void => {
			for (const { port, link } of cabled()) {
				if (result.has(port.id)) {
					continue
				}
				const match = free.find(
					(other) =>
						!used.has(other.id) &&
						other.side === port.side &&
						same(port, other) &&
						fits(other, link),
				)
				if (match) {
					used.add(match.id)
					result.set(port.id, String(match.id))
				}
			}
		}
		assign((port, other) => other.name === port.name)
		assign((port, other) => {
			const number = portNumber(port.name)
			return number !== null && other.kind === port.kind && portNumber(other.name) === number
		})
		return result
	})
	const choiceOf = (port: InterfaceJson): string =>
		choices()[port.id] ?? defaults().get(port.id) ?? ''
	/** New port id → old port id it takes the cable of. */
	const taken = createMemo(
		() =>
			new Map(
				cabled().flatMap(({ port }) => {
					const choice = choiceOf(port)
					return choice === '' ? [] : [[choice, port.id] as const]
				}),
			),
	)
	const optionsOf = (port: InterfaceJson, link: TraceLink): FormOption[] =>
		(targetPorts() ?? [])
			.filter((other) => {
				const owner = taken().get(String(other.id))
				return fits(other, link) && (owner === undefined || owner === port.id)
			})
			.map((other) => ({ value: other.id, label: portLabel(other) }))
	const moved = (): number => taken().size

	const source = (): DeviceDetail => props.device
	const hasPlacement = (): boolean =>
		source().site_id !== null || source().location_id !== null || source().rack_id !== null
	const hasAssignment = (): boolean => source().employee_ids.length > 0
	const renames = (): boolean => {
		const row = target()
		return row !== null && row !== undefined && row.name !== source().name
	}
	const takesAssignment = (): boolean => hasAssignment() && assignment()

	const placementHint = (): string =>
		[
			source().site_name,
			source().location_name,
			source().rack_name &&
				(source().position_u === null
					? source().rack_name
					: `${source().rack_name} ${t('common.unitPosition', { u: source().position_u ?? '' })}`),
		]
			.filter(Boolean)
			.join(' · ')

	const assignmentLabel = (): string =>
		t('device.migrate.assignment', {
			employees: tp('device.migrate.employees', source().employee_ids.length),
		})

	/** A node hands over its place in the cluster, which keeps the VMs. */
	const hasVms = (): boolean => source().cluster_id !== null || props.vm_count > 0

	async function handleMigrate(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const row = target()
		if (!row) {
			return
		}
		const input = {
			target_id: row.id,
			ports: [...taken()].map(([to, from]) => ({ from, to: Number(to) })),
			placement: hasPlacement() && placement(),
			assignment: takesAssignment(),
			vms: hasVms() && vms(),
			name: renames() && name(),
			status: status() === '' ? undefined : (status() as DeviceStatus),
		}
		if (await save.run(() => migrate_device(source().id, input))) {
			props.on_close()
			navigate(`/devices/${row.id}`)
		}
	}

	return (
		<Modal
			title={t('device.migrate.title', { name: source().name })}
			class="migrate-dialog"
			resizable
			on_close={props.on_close}
		>
			<Show
				when={targetId() !== null}
				fallback={
					<>
						<p>
							{t(
								source().position_u === null
									? 'device.migrate.pick'
									: 'device.migrate.pickMounted',
								{
									role: deviceRoleLabel({
										name: source().device_role_name,
										key: source().device_role_key,
									}),
								},
							)}
						</p>
						<DeviceAssignmentSearch
							tenant={source().tenant_id}
							initialFilters={{
								role: [source().device_role_id],
								mountable: source().position_u !== null || undefined,
							}}
							exclude={(device: DeviceRow) =>
								device.id === source().id || device.tenant_id !== source().tenant_id
							}
							get_note={(device: DeviceRow) => deviceStatusLabel(device.status)}
							on_select={(device: DeviceRow): void => {
								setError(null)
								setChoices({})
								setTargetId(device.id)
							}}
						/>
					</>
				}
			>
				<Show
					when={target() && targetPorts()}
					fallback={<Loading message={t('device.loadingOne')} />}
				>
					<form class="form-stacked" onSubmit={handleMigrate}>
						<div class="migrate-target">
							<span>
								{t('device.migrate.target')}{' '}
								<a
									href={`/devices/${target()?.id ?? ''}`}
									target="_blank"
									rel="noopener"
								>
									{target()?.name}
								</a>{' '}
								<span class="text-muted">{target()?.device_type_model}</span>{' '}
								<DeviceStatusBadge status={target()?.status ?? 'active'} />
							</span>
							<button
								type="button"
								class="btn-outline"
								onClick={() => setTargetId(null)}
								disabled={save.pending()}
							>
								{t('device.migrate.change')}
							</button>
						</div>

						<h3>{t('device.migrate.cables', { count: cabled().length })}</h3>
						<Show
							when={cabled().length > 0}
							fallback={<Hint>{t('device.migrate.noCables')}</Hint>}
						>
							<For each={cabled()}>
								{({ port, link }: CabledPort): JSX.Element => (
									<SelectField
										id={`migrate-port-${port.id}`}
										label={t('device.migrate.cable', {
											port: portLabel(port),
											peer: `${link.peer_device.name} ${link.peer_interface.name}`,
										})}
										value={choiceOf(port)}
										onChange={(value: string): void => {
											setChoices((all) => ({ ...all, [port.id]: value }))
										}}
										options={optionsOf(port, link)}
										emptyLabel={t('device.migrate.keepCable')}
									/>
								)}
							</For>
							<Hint>
								{t('device.migrate.cablesMoved', {
									moved: moved(),
									count: cabled().length,
								})}
							</Hint>
						</Show>

						<h3>{t('device.migrate.takeOver')}</h3>
						<Show when={hasPlacement()}>
							<CheckboxField
								id="migrate-placement"
								label={t('device.migrate.placement', { where: placementHint() })}
								checked={placement()}
								onChange={setPlacement}
							/>
						</Show>
						<Show when={hasAssignment()}>
							<CheckboxField
								id="migrate-assignment"
								label={assignmentLabel()}
								checked={takesAssignment()}
								onChange={setAssignment}
							/>
						</Show>
						<Show when={hasVms()}>
							<CheckboxField
								id="migrate-vms"
								label={
									source().cluster_id === null
										? tp('device.migrate.vms', props.vm_count)
										: t('device.migrate.cluster', {
												name: source().cluster_name ?? '',
											})
								}
								checked={vms()}
								onChange={setVms}
							/>
						</Show>
						<Show when={renames()}>
							<CheckboxField
								id="migrate-name"
								label={t('device.migrate.name', { name: source().name })}
								checked={name()}
								onChange={setName}
							/>
						</Show>

						<SelectField
							id="migrate-status"
							label={t('device.migrate.status')}
							value={status()}
							onChange={setStatus}
							options={STATUSES.map((value) => ({
								value,
								label: deviceStatusLabel(value),
							}))}
							emptyLabel={t('device.migrate.keepStatus')}
						/>

						<div class="modal-actions">
							<button type="submit" disabled={save.pending()}>
								{t('device.migrate.submit')}
							</button>
							<button
								type="button"
								onClick={props.on_close}
								disabled={save.pending()}
							>
								{t('common.cancel')}
							</button>
						</div>
					</form>
				</Show>
			</Show>
			<InlineError message={error()} alert />
		</Modal>
	)
}
