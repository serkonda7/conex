import { SegmentedControl, type SegmentedControlOption } from '@serkonda7/solid-components'
import {
	IconAlertTriangle,
	IconArrowsJoin2,
	IconCircleCheck,
	IconInfoCircle,
	IconLinkPlus,
	IconUnlink,
} from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	ACCEPTABLE_MISMATCH_FIELDS,
	EMPLOYEE_PUSH_FIELDS,
	type EmployeePushField,
	type ExternalPullField,
	type ExternalPushField,
	FINDING_KINDS,
	type FindingKind,
	type IntegrationFinding,
	type IntegrationReport,
	type PortLinkState,
	type PortPeerState,
} from 'shared/src/schemas'
import type { Accessor, JSX } from 'solid-js'
import { createEffect, createMemo, createSignal, mapArray, on, Show } from 'solid-js'
import { create_cable } from '../../api/cables'
import {
	fetch_interfaces,
	type InterfaceJson,
	update_device,
	update_interface,
} from '../../api/devices'
import {
	accept_mismatch,
	assign_external_employee,
	create_external_device,
	create_external_employee,
	deactivate_external_employee,
	type ExternalTenantListItem,
	fetch_integration_report,
	fetch_integrations,
	type IntegrationJson,
	type IntegrationProvider,
	import_external_employees,
	link_external,
	unlink_external,
	update_external_device,
	update_external_employee,
	update_external_port,
} from '../../api/integrations'
import { DataTable, type DataTableColumn } from '../../components/data_table'
import { Empty, InlineError, Loading } from '../../components/feedback'
import { SelectField } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { useTableColumns } from '../../components/list_page'
import { t, tp } from '../../i18n'
import {
	compareFieldLabel,
	compareValueLabel,
	deviceStatusLabel,
	findingKindLabel,
	providerLabel,
} from '../../i18n/labels'
import { createRecord, createRows, useAction } from '../../lib/resource'
import {
	navigate,
	parseId,
	queryParam,
	replaceAnchor,
	routeAnchor,
	usePageMeta,
} from '../../lib/router'
import { can, canGlobal } from '../../lib/session'
import {
	contextGroups,
	contextTenantId,
	contextTenantRows,
	setTenantContext,
	type TenantContextFilters,
	tenantContext,
	tenantContextFilters,
} from '../../lib/tenant_context'
import { formatRelative } from '../../lib/time'
import { ConnectPortDialog } from '../devices/connect_port_dialog'
import { ExternalTenantPicker } from './external_tenant_picker'
import { ImportNeighborDialog, type ImportNeighborDialogProps } from './import_neighbor_dialog'
import { DataAsOf } from './integration_card'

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

function findingKey(f: IntegrationFinding): string {
	return [
		f.kind,
		f.tenant_id,
		f.site_id,
		f.device_id,
		f.external_id,
		f.field,
		f.port_number,
		f.local,
	].join('|')
}

/** Field, conex value and external value of a mismatch; matched field of a suggestion. */
function details(f: IntegrationFinding): JSX.Element {
	if (f.field === null) {
		return ''
	}
	if (f.kind === 'device_suggestion' || f.kind === 'employee_suggestion') {
		return t('integration.matchedBy', { field: compareFieldLabel(f.field) })
	}
	if (f.kind === 'priority_tag_missing') {
		return (
			<span class="finding-detail">
				<span class="text-muted">{tp('entity.priority', 1)}</span>
				<span>{f.local}</span>
			</span>
		)
	}
	const clients = f.field === 'port_peer' ? f.peer?.clients : undefined
	if (clients !== undefined) {
		return (
			<span class="finding-detail">
				<span class="text-muted">{compareFieldLabel(f.field, f.port_number)}</span>
				<span class="text-success">{f.local ?? '—'}</span>
				<span class="text-warning">
					<IconLabel icon={IconAlertTriangle}>
						{t('integration.portSeveralClients', { count: clients })}
					</IconLabel>
				</span>
			</span>
		)
	}
	if (
		f.kind !== 'device_mismatch' &&
		f.kind !== 'employee_mismatch' &&
		f.kind !== 'tenant_customer_number_mismatch'
	) {
		return ''
	}
	const activeLabel = (value: string | null): string =>
		value === 'active' ? t('integration.active') : t('integration.inactive')
	const status = f.field === 'status'
	const local = status
		? f.kind === 'employee_mismatch'
			? activeLabel(f.local)
			: deviceStatusLabel(f.local ?? '')
		: (compareValueLabel(f.field, f.local) ?? '—')
	const remote = status ? activeLabel(f.remote) : (compareValueLabel(f.field, f.remote) ?? '—')
	return (
		<span class="finding-detail">
			<span class="text-muted">{compareFieldLabel(f.field, f.port_number)}</span>
			<span class="text-success">{local}</span>
			<span class="text-danger">{remote}</span>
		</span>
	)
}

/** Switch port and preselected peer device of the connect dialog. */
interface ConnectTarget {
	iface: InterfaceJson
	peerDeviceId: number
}

type ReportSource = { provider: IntegrationProvider } & TenantContextFilters

/** Shared loader: the provider switch's counts reuse the cached report of the shown provider. */
function loadReport(s: ReportSource): Promise<Result<IntegrationReport, Error>> {
	return fetch_integration_report(s.provider, s)
}

/** Finding count of one provider, for its option in the provider switch. */
/** `?kind=` preselects the finding filter (finding count links); unknown kinds show all. */
function parseKind(raw: string): FindingKind | '' {
	return (FINDING_KINDS as readonly string[]).includes(raw) ? (raw as FindingKind) : ''
}

/**
 * /integrations/report — consistency report of one enabled integration
 * (`#<provider>`, else the first one), switched in the toolbar. It follows the
 * tenant selector; `?tenant=` (from a tenant's "Needs attention" list) wins
 * until the selector is switched, and `?kind=` preselects the finding filter.
 * Rows offer the fitting fix: link, confirm a suggestion, create the device
 * externally, or unlink. Linking objects in bulk, importing devices and
 * ignoring happen on the matching page; syncing and settings on the
 * integration's detail page.
 */
export function IntegrationReportPage(): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [kindFilter, setKindFilter] = createSignal<string>(parseKind(queryParam('kind')))
	// Tenant (or site, for site-level providers) being linked via the picker.
	const [linkingTenant, setLinkingTenant] = createSignal<number | null>(null)
	const [chosen, setChosen] = createSignal(routeAnchor())
	const [queryTenant, setQueryTenant] = createSignal(parseId(queryParam('tenant')))
	createEffect(on(tenantContext, () => setQueryTenant(null), { defer: true }))

	usePageMeta(() => ({ name: t('integration.viewReport') }))

	// Findings are limited to the tenant (or group) of the selection.
	const scopeHint = (): string | undefined => {
		const tenantId = queryTenant() ?? contextTenantId()
		if (tenantId !== null) {
			const name = contextTenantRows().find((row) => row.id === tenantId)?.name
			return name === undefined
				? undefined
				: t('integration.reportScopeTenant', { tenant: name })
		}
		const ctx = tenantContext()
		if (ctx.kind !== 'group') {
			return undefined
		}
		const name = contextGroups().find((g) => g.id === ctx.id)?.name
		return name === undefined ? undefined : t('integration.reportScopeGroup', { group: name })
	}

	const [integrations] = createRows(fetch_integrations, setError)
	const enabled = createMemo(() => (integrations() ?? []).filter((i) => i.enabled))
	const integration = createMemo(
		(): IntegrationJson | undefined =>
			enabled().find((i) => i.provider === chosen()) ?? enabled()[0],
	)

	// UniFi consoles link to sites: the report lists sites.
	const tenantLevel = (): 'tenant' | 'site' => integration()?.capabilities.link_level ?? 'tenant'

	const sourceOf = (provider: IntegrationProvider): ReportSource => ({
		provider,
		...tenantContextFilters(queryTenant() ?? undefined),
	})
	const source = createMemo(() => {
		const row = integration()
		return row ? sourceOf(row.provider) : null
	})

	const [report] = createRecord(source, loadReport, setError)

	// Each enabled provider's finding count, shown on its segment once loaded.
	const providerReports = mapArray(enabled, (i: IntegrationJson) => {
		const [r] = createRecord(() => sourceOf(i.provider), loadReport)
		return { provider: i.provider, count: (): number | undefined => r()?.findings.length }
	})
	const providerOptions = createMemo((): SegmentedControlOption<IntegrationProvider>[] =>
		providerReports().map((p) => ({
			value: p.provider,
			label: providerLabel(p.provider),
			badge: p.count(),
		})),
	)

	const counts = createMemo(() => {
		const out = new Map<FindingKind, number>()
		for (const f of report()?.findings ?? []) {
			out.set(f.kind, (out.get(f.kind) ?? 0) + 1)
		}
		return out
	})

	const rows = createMemo(() => {
		const kind = kindFilter()
		const all = report()?.findings ?? []
		return kind === '' ? all : all.filter((f) => f.kind === kind)
	})

	const action = useAction(setError)

	async function run(request: () => Promise<Result<unknown, Error>>): Promise<void> {
		await action.run(request)
	}

	// Finding whose external update is running; its button shows progress.
	const [updatingExternal, setUpdatingExternal] = createSignal<IntegrationFinding | null>(null)

	async function runUpdateExternal(
		f: IntegrationFinding,
		request: () => Promise<Result<unknown, Error>>,
	): Promise<void> {
		setUpdatingExternal(f)
		await run(request)
		setUpdatingExternal(null)
	}

	function updateExternalLabel(f: IntegrationFinding, provider: IntegrationProvider): string {
		return updatingExternal() === f
			? t('integration.updatingExternal')
			: t('integration.updateExternal', { provider: providerLabel(provider) })
	}

	function switchProvider(provider: IntegrationProvider): void {
		setError(null)
		// Finding kinds differ per provider.
		setKindFilter('')
		setChosen(provider)
		replaceAnchor(provider)
	}

	function handleLinkTenant(item: ExternalTenantListItem): void {
		const row = integration()
		const tenant = linkingTenant()
		setLinkingTenant(null)
		if (!row || tenant === null) {
			return
		}
		void run(() => link_external(row.provider, tenantLevel(), tenant, item.external_id))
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
						disabled={action.pending()}
						title={pullEnable ? undefined : disableHint()}
						onClick={(): void => {
							if (confirmed(pullEnable)) {
								void run(() =>
									update_interface(f.device_id ?? 0, port.interface_id, {
										enabled: pullEnable,
									}),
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
					disabled={action.pending() || block !== null}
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
							void runUpdateExternal(f, () =>
								update_external_port(provider, f.device_id ?? 0, portNumber),
							)
						}
					}}
				>
					{label(pushEnable, updateExternalLabel(f, provider))}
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
		await action.run(async () => {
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
						disabled={action.pending()}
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
					disabled={action.pending() || blocked !== null}
					title={blocked ?? undefined}
					onClick={(): void => {
						if (peer.peer_device_id === null) {
							return
						}
						if (peerPort === null) {
							void openConnect(f, peer, peer.peer_device_id)
							return
						}
						void run(() =>
							create_cable({
								a_interface_id: peer.interface_id,
								b_interface_id: peerPort,
							}),
						)
					}}
				>
					{t('integration.createConnection')}
				</button>
			</Show>
		)
	}

	function actions(f: IntegrationFinding): JSX.Element {
		const row = integration()
		if (!row) {
			return null
		}
		const provider = row.provider
		const capabilities = row.capabilities
		const deactivate: JSX.Element = (
			<button
				type="button"
				class="btn-small"
				disabled={action.pending()}
				onClick={(): void => {
					if (
						f.external_id !== null &&
						window.confirm(
							t('integration.confirmDeactivateEmployee', {
								name: f.external_name ?? f.external_id,
								provider: providerLabel(provider),
							}),
						)
					) {
						void run(() => deactivate_external_employee(provider, f.external_id ?? ''))
					}
				}}
			>
				{t('integration.deactivateEmployee', { provider: providerLabel(provider) })}
			</button>
		)
		const confirmLinkButton = (request: () => Promise<Result<unknown, Error>>): JSX.Element => (
			<button
				type="button"
				class="icon-btn icon-btn-connect"
				title={t('integration.confirmLink')}
				aria-label={t('integration.confirmLink')}
				onClick={(): void => void run(request)}
			>
				<IconLinkPlus size={20} />
			</button>
		)
		const unlink: JSX.Element = (
			<Show when={f.link_id !== null}>
				<button
					type="button"
					class="icon-btn icon-btn-danger"
					title={t('integration.unlink')}
					aria-label={t('integration.unlink')}
					onClick={(): void => void run(() => unlink_external(provider, f.link_id ?? 0))}
				>
					<IconUnlink size={20} />
				</button>
			</Show>
		)
		switch (f.kind) {
			case 'tenant_unlinked':
			case 'site_unlinked': {
				const level = f.kind === 'site_unlinked' ? 'site' : 'tenant'
				const id = level === 'site' ? f.site_id : f.tenant_id
				return (
					<Show when={canGlobal('integrations.write') && id !== null}>
						<button
							type="button"
							class="icon-btn icon-btn-connect"
							title={t('integration.link')}
							aria-label={t('integration.link')}
							onClick={() => setLinkingTenant(id)}
						>
							<IconLinkPlus size={20} />
						</button>
					</Show>
				)
			}
			case 'tenant_stale':
				return <Show when={canGlobal('integrations.write')}>{unlink}</Show>
			case 'device_suggestion':
				return (
					<Show when={can('integrations.write')}>
						{confirmLinkButton(() =>
							link_external(
								provider,
								'device',
								f.device_id ?? 0,
								f.external_id ?? '',
							),
						)}
					</Show>
				)
			case 'device_missing_in_conex':
				return (
					<Show when={can('integrations.write')}>
						{/* Importing needs a device type and role: done on the matching page. */}
						<Show when={can('edit') && f.tenant_id !== null}>
							<button
								type="button"
								class="btn-small"
								title={t('integration.importInMatching')}
								onClick={() => {
									// Matching shows the devices of the selected tenant.
									setTenantContext({ kind: 'tenant', id: f.tenant_id ?? 0 })
									navigate('/integrations/matching#devices/external')
								}}
							>
								<IconLabel icon={IconArrowsJoin2}>{t('matching.title')}</IconLabel>
							</button>
						</Show>
					</Show>
				)
			case 'device_missing_in_external':
				return (
					<Show when={can('integrations.write')}>
						{/* Providers without create_device cannot accept a device created in conex. */}
						<Show when={capabilities.create_device}>
							<button
								type="button"
								class="btn-small"
								onClick={() =>
									void run(() =>
										create_external_device(provider, f.device_id ?? 0),
									)
								}
							>
								{t('integration.createExternal', {
									provider: providerLabel(provider),
								})}
							</button>
						</Show>
					</Show>
				)
			case 'device_stale':
				return <Show when={can('integrations.write')}>{unlink}</Show>
			case 'device_mismatch': {
				if (f.field === 'port_enabled' && f.port && f.port_number !== undefined) {
					return portActions(f, f.port, f.port_number, provider)
				}
				if (f.field === 'port_peer' && f.peer) {
					return peerActions(f, f.peer)
				}
				const field = pushField(f, capabilities.device_push)
				const pull = pullField(f, capabilities.device_pull)
				const acceptable = isOneOf(ACCEPTABLE_MISMATCH_FIELDS, f.field) ? f.field : null
				return (
					<Show when={can('integrations.write')}>
						<Show when={f.field === 'tenant' || f.field === 'site'}>{unlink}</Show>
						{acceptable !== null && (
							<button
								type="button"
								class="btn-small"
								title={t('integration.acceptMismatchHint')}
								onClick={() =>
									void run(() =>
										accept_mismatch(
											provider,
											f.device_id ?? 0,
											acceptable,
											f.local,
											f.remote,
										),
									)
								}
							>
								{t('integration.acceptMismatch')}
							</button>
						)}
						{pull !== null && can('edit') && (
							<button
								type="button"
								class="btn-small"
								onClick={() =>
									void run(() =>
										update_device(f.device_id ?? 0, { [pull]: f.remote }),
									)
								}
							>
								{t('integration.updateConex')}
							</button>
						)}
						{field !== null && (
							<button
								type="button"
								class="btn-small"
								disabled={action.pending()}
								onClick={() =>
									void runUpdateExternal(f, () =>
										update_external_device(provider, f.device_id ?? 0, field),
									)
								}
							>
								{updateExternalLabel(f, provider)}
							</button>
						)}
					</Show>
				)
			}
			case 'employee_suggestion':
				return (
					<Show when={can('integrations.write')}>
						{capabilities.push &&
							f.remote === 'active' &&
							f.external_id !== null &&
							deactivate}
						{confirmLinkButton(() =>
							link_external(
								provider,
								'employee',
								f.employee_id ?? 0,
								f.external_id ?? '',
							),
						)}
					</Show>
				)
			case 'employee_missing_in_conex':
				return (
					<Show when={can('integrations.write')}>
						{capabilities.push && f.external_id !== null && deactivate}
						<Show when={can('edit') && f.tenant_id !== null}>
							<button
								type="button"
								class="btn-small"
								onClick={() =>
									void run(() =>
										import_external_employees(provider, f.tenant_id ?? 0, [
											f.external_id ?? '',
										]),
									)
								}
							>
								{t('integration.importToConex')}
							</button>
						</Show>
					</Show>
				)
			case 'employee_missing_in_external':
				return (
					<Show when={can('integrations.write')}>
						<Show when={capabilities.create_employee}>
							<button
								type="button"
								class="btn-small"
								onClick={() =>
									void run(() =>
										create_external_employee(provider, f.employee_id ?? 0),
									)
								}
							>
								{t('integration.createExternal', {
									provider: providerLabel(provider),
								})}
							</button>
						</Show>
					</Show>
				)
			case 'employee_stale':
				return <Show when={can('integrations.write')}>{unlink}</Show>
			case 'employee_mismatch': {
				const field = employeePushField(f)
				return (
					<Show when={can('integrations.write')}>
						{capabilities.push && assignTarget(f) !== null && (
							<button
								type="button"
								class="btn-small"
								disabled={action.pending()}
								onClick={(): void =>
									void runUpdateExternal(f, () =>
										assign_external_employee(
											provider,
											f.employee_id ?? 0,
											assignTarget(f) ?? '',
										),
									)
								}
							>
								{updatingExternal() === f
									? t('integration.updatingExternal')
									: t('integration.assignEmployee', {
											provider: providerLabel(provider),
										})}
							</button>
						)}
						<Show when={f.field === 'tenant'}>{unlink}</Show>
						{capabilities.push &&
							f.field === 'status' &&
							f.local === 'inactive' &&
							f.remote === 'active' &&
							f.external_id !== null &&
							deactivate}
						{capabilities.push && field !== null && (
							<button
								type="button"
								class="btn-small"
								disabled={action.pending()}
								onClick={() =>
									void runUpdateExternal(f, () =>
										update_external_employee(
											provider,
											f.employee_id ?? 0,
											field,
										),
									)
								}
							>
								{updateExternalLabel(f, provider)}
							</button>
						)}
					</Show>
				)
			}
			default:
				return null
		}
	}

	const columns: DataTableColumn<IntegrationFinding>[] = [
		{
			key: 'kind',
			label: t('integration.finding'),
			getValue: (f: IntegrationFinding): JSX.Element => (
				<span class="badge">
					{findingKindLabel(f.kind, integration()?.provider ?? 'tanss')}
				</span>
			),
		},
		{
			key: 'tenant',
			label: tp('entity.tenant', 1),
			getValue: (f: IntegrationFinding): JSX.Element =>
				f.tenant_id !== null ? (
					<a href={`/tenants/${f.tenant_id}`}>{f.tenant_name}</a>
				) : (
					'—'
				),
		},
		{
			key: 'site',
			label: tp('entity.site', 1),
			getValue: (f: IntegrationFinding): JSX.Element =>
				f.site_id !== null ? <a href={`/sites/${f.site_id}`}>{f.site_name}</a> : '—',
		},
		{
			key: 'device',
			label: tp('entity.device', 1),
			getValue: (f: IntegrationFinding): JSX.Element =>
				f.device_id !== null ? (
					<a href={`/devices/${f.device_id}`}>{f.device_name}</a>
				) : (
					'—'
				),
		},
		{
			key: 'employee',
			label: tp('entity.employee', 1),
			getValue: (f: IntegrationFinding): JSX.Element =>
				f.employee_id !== null ? (
					<a href={`/employees/${f.employee_id}`}>{f.employee_name}</a>
				) : (
					'—'
				),
		},
		{
			key: 'external',
			label: providerLabel(integration()?.provider ?? 'tanss'),
			getValue: (f: IntegrationFinding): JSX.Element =>
				f.external_id !== null ? (
					<span>
						{f.external_name ?? '—'} <small>{f.external_id}</small>
					</span>
				) : (
					'—'
				),
		},
		{
			key: 'details',
			label: t('integration.details'),
			getValue: (f: IntegrationFinding): JSX.Element => details(f),
		},
	]
	const [visibleColumns, setVisibleColumns] = useTableColumns(
		'integration-report',
		columns.map((c) => c.key),
	)

	return (
		<div class="integration-report">
			<div class="integrations-header">
				<div class="matching-heading">
					<h2>{t('integration.viewReport')}</h2>
					<p class="link-board-hint matching-tenant-hint">
						<Show when={scopeHint()}>
							{(hint: Accessor<string>): JSX.Element => (
								<IconLabel icon={IconInfoCircle}>{hint()}</IconLabel>
							)}
						</Show>
					</p>
				</div>
				<DataAsOf at={report.loading ? undefined : report()?.synced_at} />
			</div>
			<InlineError message={error()} />
			<Show
				when={!integrations.loading}
				fallback={
					<Loading message={t('list.loading', { noun: tp('noun.integration', 2) })} />
				}
			>
				<Show
					when={integration()}
					fallback={<Empty message={t('integration.reportNoIntegrations')} />}
				>
					{(row: () => IntegrationJson): JSX.Element => (
						<>
							<div class="toolbar-row">
								<Show when={enabled().length > 1}>
									<SegmentedControl
										ariaLabel={tp('entity.integration', 1)}
										options={providerOptions()}
										value={row().provider}
										onChange={switchProvider}
									/>
								</Show>
								<SelectField
									id="integration-finding-filter"
									label={t('integration.finding')}
									value={kindFilter()}
									onChange={setKindFilter}
									emptyLabel={t('integration.allFindings', {
										count: report()?.findings.length ?? 0,
									})}
									options={FINDING_KINDS.filter((kind) => counts().has(kind)).map(
										(kind) => ({
											value: kind,
											label: `${findingKindLabel(kind, row().provider)} (${counts().get(kind) ?? 0})`,
										}),
									)}
								/>
							</div>
							<Show
								when={!report.loading}
								fallback={<Loading message={t('integration.loadingReport')} />}
							>
								<Show
									when={rows().length > 0}
									fallback={<Empty message={t('integration.noFindings')} />}
								>
									<DataTable
										rows={rows}
										getRowId={findingKey}
										columns={columns}
										showColumnCustomizer
										savedLayoutsKey="integration-report"
										// The site column only applies to site-level providers.
										visibleColumns={() =>
											visibleColumns().filter(
												(key) => key !== 'site' || tenantLevel() === 'site',
											)
										}
										onVisibleColumnsChange={setVisibleColumns}
										rowActions={(f: IntegrationFinding): JSX.Element => (
											<div class="row-actions">{actions(f)}</div>
										)}
									/>
								</Show>
							</Show>
						</>
					)}
				</Show>
			</Show>

			<Show when={connecting()}>
				{(c: () => ConnectTarget): JSX.Element => (
					<ConnectPortDialog
						iface={c().iface}
						peer_device_id={c().peerDeviceId}
						on_connected={() => setConnecting(null)}
						on_close={() => setConnecting(null)}
					/>
				)}
			</Show>

			<Show when={importing()}>
				{(target: () => Omit<ImportNeighborDialogProps, 'on_close'>): JSX.Element => (
					<ImportNeighborDialog {...target()} on_close={() => setImporting(null)} />
				)}
			</Show>

			<Show when={linkingTenant() !== null && integration()}>
				<ExternalTenantPicker
					provider={integration()?.provider ?? 'tanss'}
					customer_numbers={integration()?.capabilities.customer_numbers ?? false}
					on_select={handleLinkTenant}
					on_close={() => setLinkingTenant(null)}
				/>
			</Show>
		</div>
	)
}
