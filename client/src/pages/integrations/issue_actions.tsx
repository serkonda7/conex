/**
 * What can be done about one issue of the open list, all in its line: the
 * ways to settle a difference, or a picker of the counterpart.
 */
import { IconAlertTriangle, IconCircleCheck } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	ACCEPTABLE_MISMATCH_FIELDS,
	EMPLOYEE_PUSH_FIELDS,
	type EmployeePushField,
	type ExternalPullField,
	type ExternalPushField,
	type IntegrationFinding,
	type PortLinkState,
	type PortPeerState,
} from 'shared/src/schemas'
import { createMemo, createSignal, type JSX, Show } from 'solid-js'
import { create_cable } from '../../api/cables'
import {
	fetch_interfaces,
	type InterfaceJson,
	update_device,
	update_interface,
} from '../../api/devices'
import { update_employee } from '../../api/employees'
import {
	accept_mismatch,
	assign_external_employee,
	create_external_device,
	create_external_employee,
	deactivate_external_device,
	deactivate_external_employee,
	type ExternalTenantListItem,
	type IntegrationProvider,
	import_external_employees,
	type LinkBoardExternal,
	unlink_external,
	update_external_device,
	update_external_employee,
	update_external_port,
} from '../../api/integrations'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import {
	compareFieldLabel,
	compareValueLabel,
	deviceStatusLabel,
	externalTenantLabel,
	providerLabel,
} from '../../i18n/labels'
import { createRecord, useAction } from '../../lib/resource'
import { can, canGlobal } from '../../lib/session'
import { formatRelative } from '../../lib/time'
import { ConnectPortDialog } from '../devices/connect_port_dialog'
import {
	columnOf,
	IGNORE,
	isTopLevel,
	linkOptions,
	linkValue,
	loadBoard,
	localOptions,
} from './boards'
import { ExternalTenantPicker } from './external_tenant_picker'
import { type Issue, issueType, localObject } from './findings'
import { ImportDeviceDialog } from './import_device_dialog'
import { ImportNeighborDialog, type ImportNeighborDialogProps } from './import_neighbor_dialog'
import { LinkPicker } from './link_picker'
import { final, ignoreExternal, setLinkValue, type Writer } from './link_writes'

/** Field of a mismatch that can be written to the external system. */
function pushField(
	f: IntegrationFinding,
	pushable: readonly ExternalPushField[],
): ExternalPushField | null {
	return f.kind === 'device_mismatch' && f.local !== null && isOneOf(pushable, f.field)
		? f.field
		: null
}

/** Field of a device mismatch whose external value can be taken into conex. */
function pullField(
	f: IntegrationFinding,
	pullable: readonly ExternalPullField[],
): ExternalPullField | null {
	return f.kind === 'device_mismatch' && f.remote !== null && isOneOf(pullable, f.field)
		? f.field
		: null
}

function isOneOf<T extends string>(values: readonly T[], value: string | null): value is T {
	return (values as readonly string[]).includes(value ?? '')
}

/** Field of an employee mismatch that can be written to the external system. */
function employeePushField(f: IntegrationFinding): EmployeePushField | null {
	return f.kind === 'employee_mismatch' &&
		f.local !== null &&
		(EMPLOYEE_PUSH_FIELDS as readonly string[]).includes(f.field ?? '')
		? (f.field as EmployeePushField)
		: null
}

/** Company a tenant mismatch can assign the external employee to: the tenant's only linked one. */
function assignTarget(f: IntegrationFinding): string | null {
	return f.kind === 'employee_mismatch' &&
		f.field === 'tenant' &&
		f.local !== null &&
		!f.local.includes(',') &&
		f.employee_id !== null
		? f.local
		: null
}

/** A link seen this recently counts as the port being in use. */
const RECENT_LINK_SECONDS = 30 * 86_400

/** Why disabling a port may cut a connection; empty when nothing uses it. */
function portInUse(port: PortLinkState, provider: IntegrationProvider): string[] {
	const reasons: string[] = []
	const block = portDisableBlock(port, provider)
	if (block !== null) {
		reasons.push(block)
	}
	if (port.cabled) {
		reasons.push(t('integration.portLinkCabled'))
	}
	const seen = port.last_seen
	if (!port.up && seen !== null && Date.now() / 1000 - seen < RECENT_LINK_SECONDS) {
		reasons.push(
			t('integration.portLinkSeen', {
				provider: providerLabel(provider),
				time: formatRelative(seen),
			}),
		)
	}
	return reasons
}

/** Why the switch port must not be disabled in the external system; null when it may be. */
function portDisableBlock(port: PortLinkState, provider: IntegrationProvider): string | null {
	if (port.uplink) {
		return t('integration.portUplink')
	}
	return port.up ? t('integration.portLinkUp', { provider: providerLabel(provider) }) : null
}

/** Conex and external value of a difference, as text. */
function valueTexts(f: IntegrationFinding): { local: string; remote: string } {
	const activeLabel = (value: string | null): string =>
		value === 'active' ? t('integration.active') : t('integration.inactive')
	if (f.field === 'status') {
		return {
			local: f.kind.startsWith('employee_')
				? activeLabel(f.local)
				: deviceStatusLabel(f.local ?? ''),
			remote: activeLabel(f.remote),
		}
	}
	const label = (value: string | null): string =>
		f.field === null ? '—' : (compareValueLabel(f.field, value) ?? '—')
	return { local: label(f.local), remote: label(f.remote) }
}

/** What an issue says beyond its kind: the differing values, or what a suggestion matched by. */
export function IssueDetails(props: { issue: Issue }): JSX.Element {
	const { finding: f, provider } = props.issue
	if (f.field === null) {
		return null
	}
	if (f.kind === 'device_suggestion' || f.kind === 'employee_suggestion') {
		return (
			<>
				<b>{f.external_name ?? f.external_id}</b>{' '}
				<span class="text-muted">
					{t('integration.matchedBy', { field: compareFieldLabel(f.field) })}
				</span>
			</>
		)
	}
	if (f.kind === 'priority_tag_missing') {
		return <span class="text-muted">{tp('entity.priority', 1)}</span>
	}
	const clients = f.field === 'port_peer' ? f.peer?.clients : undefined
	return (
		<>
			<span class="text-muted">{compareFieldLabel(f.field, f.port_number)}</span>{' '}
			<small class="text-muted">conex</small> <span>{valueTexts(f).local}</span>
			{' ≠ '}
			<small class="text-muted">{providerLabel(provider)}</small>{' '}
			{clients === undefined ? (
				<span>{valueTexts(f).remote}</span>
			) : (
				<span class="text-warning">
					<IconLabel icon={IconAlertTriangle}>
						{t('integration.portSeveralClients', { count: clients })}
					</IconLabel>
				</span>
			)}
		</>
	)
}

/** Switch port and preselected peer device of the connect dialog. */
interface ConnectTarget {
	iface: InterfaceJson
	peerDeviceId: number
}

/** External device being imported into conex. */
interface ImportTarget {
	issue: Issue
	row: LinkBoardExternal
}

export interface IssueActions {
	/** Buttons at the end of the issue's line. */
	buttons: (issue: Issue) => JSX.Element
	/** Dialogs the buttons open; render once. */
	dialogs: () => JSX.Element
	/** Links a suggestion; for bulk accepting. */
	accept: (issue: Issue) => ReturnType<typeof setLinkValue>
}

export function createIssueActions(opts: {
	writer: Writer
	setError: (message: string | null) => void
}): IssueActions {
	const { writer } = opts
	// Loads for a dialog: no write, so nothing to undo.
	const dialog = useAction(opts.setError)
	const [linking, setLinking] = createSignal<Issue | null>(null)
	const [importingDevice, setImportingDevice] = createSignal<ImportTarget | null>(null)

	const nameOf = (f: IntegrationFinding): string =>
		f.device_name ?? f.employee_name ?? f.site_name ?? f.external_name ?? f.tenant_name ?? ''
	const resolved = (f: IntegrationFinding): string =>
		t('integration.doneResolved', { name: nameOf(f) })
	const linkedMessage = (issue: Issue): string =>
		t('integration.doneLinked', {
			name: nameOf(issue.finding),
			provider: providerLabel(issue.provider),
		})
	const ignoredMessage = (issue: Issue): string =>
		t('integration.doneIgnored', {
			name: nameOf(issue.finding),
			provider: providerLabel(issue.provider),
		})
	const editable = (issue: Issue): boolean =>
		isTopLevel(issue.kind) ? canGlobal('integrations.write') : can('integrations.write')

	/** Links or ignores the issue's conex object, which has no link yet. */
	const setLink = (issue: Issue, to: string): ReturnType<typeof setLinkValue> =>
		setLinkValue(
			{
				provider: issue.provider,
				type: issue.kind,
				id: localObject(issue)?.id ?? 0,
				from: '',
				link_id: null,
			},
			to,
		)
	const accept = (issue: Issue): ReturnType<typeof setLinkValue> =>
		setLink(issue, issue.finding.external_id ?? '')

	/** A write settled by one click. */
	function button(
		label: string,
		onClick: () => void,
		look: { primary?: boolean; title?: string } = {},
	): JSX.Element {
		return (
			<button
				type="button"
				class="btn-small"
				classList={{ 'btn-primary': look.primary === true }}
				title={look.title}
				disabled={writer.pending() || dialog.pending()}
				onClick={onClick}
			>
				{label}
			</button>
		)
	}

	const ignoreButton = (issue: Issue): JSX.Element =>
		button(t('integration.ignore'), () => {
			void writer.run(ignoredMessage(issue), () =>
				localObject(issue) === null
					? ignoreExternal(issue.provider, issue.kind, issue.finding.external_id ?? '')
					: setLink(issue, IGNORE),
			)
		})

	const unlinkButton = (issue: Issue): JSX.Element => (
		<Show when={issue.finding.link_id !== null}>
			{button(t('integration.unlink'), () => {
				void writer.run(resolved(issue.finding), () =>
					// A link to a vanished object cannot be restored; others can.
					issueType(issue.finding.kind) === 'gone'
						? final(unlink_external(issue.provider, issue.finding.link_id ?? 0))
						: setLinkValue(
								{
									provider: issue.provider,
									type: issue.kind,
									id: localObject(issue)?.id ?? 0,
									from: issue.finding.external_id ?? '',
									link_id: issue.finding.link_id,
								},
								'',
							),
				)
			})}
		</Show>
	)

	const deactivateEmployeeButton = ({ finding: f, provider }: Issue): JSX.Element =>
		button(t('integration.deactivateExternal', { provider: providerLabel(provider) }), () => {
			if (
				f.external_id !== null &&
				window.confirm(
					t('integration.confirmDeactivateEmployee', {
						name: f.external_name ?? f.external_id,
						provider: providerLabel(provider),
						tenants: externalTenantLabel(provider, 2),
					}),
				)
			) {
				void writer.run(resolved(f), () =>
					final(deactivate_external_employee(provider, f.external_id ?? '')),
				)
			}
		})

	const deactivateDeviceButton = ({ finding: f, provider }: Issue): JSX.Element =>
		button(t('integration.deactivateExternal', { provider: providerLabel(provider) }), () => {
			if (
				f.external_id !== null &&
				window.confirm(
					t('integration.confirmDeactivateDevice', {
						name: f.external_name ?? f.external_id,
						provider: providerLabel(provider),
					}),
				)
			) {
				void writer.run(resolved(f), () =>
					final(deactivate_external_device(provider, f.external_id ?? '')),
				)
			}
		})

	/**
	 * Opens the import dialog of an external device. The report does not know
	 * virtual machines: when the board suggests one, offer to link it instead
	 * of creating a second object.
	 */
	async function openImport(issue: Issue): Promise<void> {
		const { provider, finding: f } = issue
		let board = null as ReturnType<typeof columnOf> | null
		const loaded = await dialog.run(async () => {
			const res = await loadBoard({ provider, kind: 'device', tenant: f.tenant_id })
			if (Result.isOk(res)) {
				board = columnOf(res.value)
			}
			return res
		})
		const row = board?.external.get(f.external_id ?? '')
		if (!loaded || !board || !row) {
			if (loaded) {
				opts.setError(t('integration.externalGone'))
			}
			return
		}
		const vm = board.board.local.find(
			(l) => l.vm === true && l.suggestion?.external_id === row.external_id,
		)
		if (vm && window.confirm(t('integration.confirmLinkVm', { name: vm.name }))) {
			await writer.run(linkedMessage(issue), () =>
				setLinkValue(
					{ provider, type: 'virtual_machine', id: vm.id, from: '', link_id: null },
					row.external_id,
				),
			)
			return
		}
		setImportingDevice({ issue, row })
	}

	function buttons(issue: Issue): JSX.Element {
		const { finding: f, provider } = issue
		const { capabilities } = issue.integration
		if (!editable(issue)) {
			return null
		}
		switch (f.kind) {
			case 'tenant_unlinked':
			case 'site_unlinked':
				return (
					<>
						{button(t('integration.link'), () => setLinking(issue), { primary: true })}
						{ignoreButton(issue)}
					</>
				)
			case 'tenant_missing_in_conex':
				return (
					<>
						<LocalPicker issue={issue} />
						{ignoreButton(issue)}
					</>
				)
			case 'tenant_stale':
			case 'device_stale':
			case 'employee_stale':
				return unlinkButton(issue)
			case 'device_suggestion':
			case 'employee_suggestion':
				return (
					<>
						{button(
							t('integration.confirmLink'),
							() => void writer.run(linkedMessage(issue), () => accept(issue)),
							{ primary: true },
						)}
						<MatchPicker issue={issue} placeholder={t('integration.matchOther')} />
						{f.kind === 'employee_suggestion' &&
							capabilities.push &&
							f.remote === 'active' &&
							deactivateEmployeeButton(issue)}
						{ignoreButton(issue)}
					</>
				)
			case 'device_missing_in_conex':
				return (
					<>
						<Show when={f.tenant_id !== null}>
							<LocalPicker issue={issue} />
						</Show>
						<Show when={can('edit') && f.tenant_id !== null}>
							{button(t('integration.importDevice'), () => void openImport(issue))}
						</Show>
						{capabilities.deactivate_device &&
							f.external_id !== null &&
							deactivateDeviceButton(issue)}
						{ignoreButton(issue)}
					</>
				)
			case 'employee_missing_in_conex':
				return (
					<>
						<Show when={f.tenant_id !== null}>
							<LocalPicker issue={issue} />
						</Show>
						<Show when={can('edit') && f.tenant_id !== null}>
							{button(t('integration.importDevice'), () => {
								void writer.run(resolved(f), () =>
									final(
										import_external_employees(provider, f.tenant_id ?? 0, [
											f.external_id ?? '',
										]),
									),
								)
							})}
						</Show>
						{capabilities.push &&
							f.external_id !== null &&
							deactivateEmployeeButton(issue)}
						{ignoreButton(issue)}
					</>
				)
			case 'device_missing_in_external':
			case 'employee_missing_in_external': {
				const device = f.kind === 'device_missing_in_external'
				return (
					<>
						<MatchPicker issue={issue} placeholder={t('integration.match')} />
						<Show
							when={
								device ? capabilities.create_device : capabilities.create_employee
							}
						>
							{button(
								t('integration.createExternal', {
									provider: providerLabel(provider),
								}),
								() => {
									void writer.run(resolved(f), () =>
										final(
											device
												? create_external_device(provider, f.device_id ?? 0)
												: create_external_employee(
														provider,
														f.employee_id ?? 0,
													),
										),
									)
								},
							)}
						</Show>
						{ignoreButton(issue)}
					</>
				)
			}
			case 'employee_inactive_in_external':
				return (
					<Show when={can('edit')}>
						{button(t('integration.deactivateInConex'), () => {
							void writer.run(resolved(f), async () =>
								(await update_employee(f.employee_id ?? 0, { active: false })).map(
									() => () =>
										update_employee(f.employee_id ?? 0, { active: true }),
								),
							)
						})}
					</Show>
				)
			case 'device_mismatch':
			case 'employee_mismatch':
				return settle(issue)
			default:
				return null
		}
	}

	/**
	 * Fix buttons of a port state mismatch: take the external state into
	 * conex, or write the conex state to the switch. A button that disables
	 * the port warns (and asks) when it is cabled or recently had a link, and
	 * shows a check when it is unused. The switch port is never disabled
	 * while it has a link or is the uplink (the server refuses it as well).
	 */
	function portActions(
		f: IntegrationFinding,
		port: PortLinkState,
		portNumber: number,
		provider: IntegrationProvider,
	): JSX.Element {
		const reasons = portInUse(port, provider)
		const disableHint = (): string =>
			reasons.length > 0
				? reasons.join(', ')
				: t('integration.portNoLink', { provider: providerLabel(provider) })
		const confirmed = (enable: boolean): boolean =>
			enable ||
			reasons.length === 0 ||
			window.confirm(
				t('integration.confirmDisablePort', {
					port: portNumber,
					device: f.device_name ?? '',
					reasons: reasons.join(', '),
				}),
			)
		const label = (enable: boolean, text: string): JSX.Element =>
			enable ? (
				text
			) : (
				<>
					<span
						aria-hidden="true"
						class={reasons.length > 0 ? 'text-warning' : 'text-success'}
					>
						{reasons.length > 0 ? (
							<IconAlertTriangle size={14} />
						) : (
							<IconCircleCheck size={14} />
						)}
					</span>{' '}
					{text}
				</>
			)
		const pullEnable = f.remote === 'enabled'
		const pushEnable = f.local === 'enabled'
		const block = pushEnable ? null : portDisableBlock(port, provider)
		return (
			<Show when={can('integrations.write')}>
				<Show when={can('edit')}>
					<button
						type="button"
						class="btn-small"
						disabled={writer.pending()}
						title={pullEnable ? undefined : disableHint()}
						onClick={(): void => {
							if (confirmed(pullEnable)) {
								void writer.run(resolved(f), () =>
									final(
										update_interface(f.device_id ?? 0, port.interface_id, {
											enabled: pullEnable,
										}),
									),
								)
							}
						}}
					>
						{label(pullEnable, t('integration.updateConex'))}
					</button>
				</Show>
				<button
					type="button"
					class="btn-small"
					disabled={writer.pending() || block !== null}
					title={
						block !== null
							? t('integration.portDisableBlocked', {
									reason: block,
									provider: providerLabel(provider),
								})
							: pushEnable
								? undefined
								: disableHint()
					}
					onClick={(): void => {
						if (confirmed(pushEnable)) {
							void writer.run(resolved(f), () =>
								final(update_external_port(provider, f.device_id ?? 0, portNumber)),
							)
						}
					}}
				>
					{label(
						pushEnable,
						t('integration.updateExternal', { provider: providerLabel(provider) }),
					)}
				</button>
			</Show>
		)
	}

	/** Switch port and peer device of the connect dialog, while it is open. */
	const [connecting, setConnecting] = createSignal<ConnectTarget | null>(null)

	/** Unknown device of a port in the import dialog, while it is open. */
	const [importing, setImporting] = createSignal<Omit<
		ImportNeighborDialogProps,
		'on_close'
	> | null>(null)

	/** Opens the connect dialog for the switch port of `f`, with the peer device preselected. */
	async function openConnect(
		f: IntegrationFinding,
		peer: PortPeerState,
		peerDeviceId: number,
	): Promise<void> {
		await dialog.run(async () => {
			const ports = await fetch_interfaces(f.device_id ?? 0)
			const local = ports.map((list) => list.find((p) => p.id === peer.interface_id))
			if (Result.isOk(local) && local.value) {
				setConnecting({ iface: local.value, peerDeviceId })
			}
			return ports
		})
	}

	/**
	 * Fix of a port connection mismatch: cable the switch port to the port
	 * UniFi sees at the other end. Only when both ports are free in conex;
	 * a differing cable has to be removed by hand first. When UniFi does not
	 * name the peer port, a dialog lists the peer device's ports. A device
	 * unknown in conex is imported instead, which connects it as well.
	 */
	function peerActions(f: IntegrationFinding, peer: PortPeerState): JSX.Element {
		const peerPort = peer.peer_interface_id
		const neighbor = peer.neighbor
		if (neighbor) {
			return (
				<Show when={can('integrations.write') && can('edit')}>
					<button
						type="button"
						class="btn-small"
						disabled={writer.pending()}
						onClick={() =>
							setImporting({
								device_id: f.device_id ?? 0,
								device_name: f.device_name ?? '',
								port_number: f.port_number ?? 0,
								cabled: peer.cabled,
								neighbor,
							})
						}
					>
						{t('integration.importDevice')}
					</button>
				</Show>
			)
		}
		const blocked = peer.cabled || peer.peer_cabled ? t('integration.connectionCabled') : null
		return (
			<Show when={can('integrations.write') && can('edit') && peer.peer_device_id !== null}>
				<button
					type="button"
					class="btn-small"
					disabled={writer.pending() || blocked !== null}
					title={blocked ?? undefined}
					onClick={(): void => {
						if (peer.peer_device_id === null) {
							return
						}
						if (peerPort === null) {
							void openConnect(f, peer, peer.peer_device_id)
							return
						}
						void writer.run(resolved(f), () =>
							final(
								create_cable({
									a_interface_id: peer.interface_id,
									b_interface_id: peerPort,
								}),
							),
						)
					}}
				>
					{t('integration.createConnection')}
				</button>
			</Show>
		)
	}

	/** Ways to settle a difference. */
	function settle(issue: Issue): JSX.Element {
		const { finding: f, provider } = issue
		const { capabilities } = issue.integration
		const update = t('integration.updateExternal', { provider: providerLabel(provider) })
		if (f.field === 'port_enabled' && f.port && f.port_number !== undefined) {
			return portActions(f, f.port, f.port_number, provider)
		}
		if (f.field === 'port_peer' && f.peer) {
			return peerActions(f, f.peer)
		}
		if (f.kind === 'employee_mismatch') {
			const field = employeePushField(f)
			const company = assignTarget(f)
			return (
				<>
					{capabilities.push &&
						field !== null &&
						button(update, () => {
							void writer.run(resolved(f), () =>
								final(
									update_external_employee(provider, f.employee_id ?? 0, field),
								),
							)
						})}
					{capabilities.push &&
						company !== null &&
						button(
							t('integration.assignEmployee', { provider: providerLabel(provider) }),
							() => {
								void writer.run(resolved(f), () =>
									final(
										assign_external_employee(
											provider,
											f.employee_id ?? 0,
											company,
										),
									),
								)
							},
						)}
					{f.field === 'tenant' && unlinkButton(issue)}
					{capabilities.push &&
						f.field === 'status' &&
						f.local === 'inactive' &&
						f.remote === 'active' &&
						f.external_id !== null &&
						deactivateEmployeeButton(issue)}
				</>
			)
		}
		const push = pushField(f, capabilities.device_push)
		const pull = pullField(f, capabilities.device_pull)
		const acceptable = isOneOf(ACCEPTABLE_MISMATCH_FIELDS, f.field) ? f.field : null
		const setAccepted = (
			field: NonNullable<typeof acceptable>,
			accepted: boolean,
		): ReturnType<typeof accept_mismatch> =>
			accept_mismatch(provider, f.device_id ?? 0, field, f.local, f.remote, accepted)
		return (
			<>
				{push !== null &&
					button(update, () => {
						void writer.run(resolved(f), () =>
							final(update_external_device(provider, f.device_id ?? 0, push)),
						)
					})}
				{pull !== null &&
					can('edit') &&
					button(t('integration.updateConex'), () => {
						const apply = (value: string | null): ReturnType<typeof update_device> =>
							update_device(f.device_id ?? 0, { [pull]: value })
						void writer.run(resolved(f), async () =>
							(await apply(f.remote)).map(() => () => apply(f.local)),
						)
					})}
				{acceptable !== null &&
					button(
						t('integration.acceptMismatch'),
						() => {
							void writer.run(
								t('integration.doneAccepted', { name: nameOf(f) }),
								async () =>
									(await setAccepted(acceptable, true)).map(
										() => () => setAccepted(acceptable, false),
									),
							)
						},
						{ title: t('integration.acceptMismatchHint') },
					)}
				{(f.field === 'tenant' || f.field === 'site') && unlinkButton(issue)}
			</>
		)
	}

	/** Picker of the free external objects; rows of one tenant share the board's request. */
	function MatchPicker(props: { issue: Issue; placeholder: string }): JSX.Element {
		const { issue } = props
		const { provider, finding: f } = issue
		const [board] = createRecord(
			() => ({ provider, kind: issue.kind, tenant: f.tenant_id }),
			loadBoard,
			opts.setError,
		)
		const options = createMemo(() => {
			const loaded = board()
			return loaded
				? linkOptions(columnOf(loaded), undefined).filter((o) => o.value !== IGNORE)
				: []
		})
		return (
			<LinkPicker
				value=""
				options={options()}
				label={t('matching.pickLabel', {
					name: nameOf(f),
					provider: providerLabel(provider),
				})}
				placeholder={props.placeholder}
				clearable
				disabled={!board()}
				writer={writer}
				onPick={(to: string) => writer.run(linkedMessage(issue), () => setLink(issue, to))}
			/>
		)
	}

	/** Picker of the unlinked and ignored conex objects, for an object only known externally. */
	function LocalPicker(props: { issue: Issue }): JSX.Element {
		const { provider, kind, finding: f } = props.issue
		const [board] = createRecord(
			() => ({ provider, kind, tenant: f.tenant_id }),
			loadBoard,
			opts.setError,
		)
		const column = createMemo(() => {
			const loaded = board()
			return loaded ? columnOf(loaded) : null
		})
		const options = createMemo(() => {
			const loaded = column()
			return loaded ? localOptions(loaded) : []
		})

		async function link(key: string): Promise<boolean> {
			const local = column()?.local.get(key)
			if (!local) {
				return false
			}
			const message = t('integration.doneLinked', {
				name: local.name,
				provider: providerLabel(provider),
			})
			return writer.run(message, () =>
				setLinkValue(
					{
						provider,
						type: local.vm ? 'virtual_machine' : kind,
						id: local.id,
						from: linkValue(local),
						link_id: local.link_id,
					},
					f.external_id ?? '',
				),
			)
		}

		return (
			<LinkPicker
				value=""
				options={options()}
				label={t('matching.pickLabel', { name: nameOf(f), provider: 'conex' })}
				placeholder={
					board() && options().length === 0
						? t('integration.nothingToMatch')
						: t('integration.match')
				}
				clearable
				disabled={options().length === 0}
				writer={writer}
				onPick={link}
			/>
		)
	}

	function handleLinkTenant(item: ExternalTenantListItem): void {
		const issue = linking()
		setLinking(null)
		if (issue) {
			void writer.run(linkedMessage(issue), async () => {
				const linked = await setLink(issue, item.external_id)
				const previous = item.linked_entity_id
				// Picking a linked one moved it here: undo gives it back.
				return previous === null
					? linked
					: linked.map(
							() => () =>
								setLinkValue(
									{
										provider: issue.provider,
										type: issue.kind,
										id: previous,
										from: '',
										link_id: null,
									},
									item.external_id,
								),
						)
			})
		}
	}

	const dialogs = (): JSX.Element => (
		<>
			<Show when={connecting()}>
				{(c: () => ConnectTarget): JSX.Element => (
					<ConnectPortDialog
						iface={c().iface}
						peer_device_id={c().peerDeviceId}
						on_connected={(): void => void setConnecting(null)}
						on_close={(): void => void setConnecting(null)}
					/>
				)}
			</Show>
			<Show when={importing()}>
				{(target: () => Omit<ImportNeighborDialogProps, 'on_close'>): JSX.Element => (
					<ImportNeighborDialog
						{...target()}
						on_close={(): void => void setImporting(null)}
					/>
				)}
			</Show>
			<Show when={importingDevice()}>
				{(target: () => ImportTarget): JSX.Element => (
					<ImportDeviceDialog
						provider={target().issue.provider}
						tenant_id={target().issue.finding.tenant_id ?? 0}
						row={target().row}
						scope_role_ids={target().issue.integration.device_role_ids}
						on_imported={(): void => void setImportingDevice(null)}
						on_close={(): void => void setImportingDevice(null)}
					/>
				)}
			</Show>
			<Show when={linking()}>
				{(issue: () => Issue): JSX.Element => (
					<ExternalTenantPicker
						provider={issue().provider}
						customer_numbers={issue().integration.capabilities.customer_numbers}
						on_select={handleLinkTenant}
						on_close={(): void => void setLinking(null)}
					/>
				)}
			</Show>
		</>
	)

	return { buttons, dialogs, accept }
}
