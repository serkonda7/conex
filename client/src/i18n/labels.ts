/**
 * Localized display labels for API enum values. The raw values stay the
 * wire format; only what the user sees goes through the dictionaries.
 * Row types carry most enums as plain strings, so every label helper
 * accepts any string and falls back to the raw value for unknown ones.
 */
import {
	AUDIT_EVENTS,
	type AuditEvent,
	type BillingExceptionKind,
	type BillingLineMetric,
	BUNDLE_RULE_FIELDS,
	BUNDLE_RULE_KINDS,
	type BundleRuleCondition,
	type BundleRuleField,
	CHANGE_ACTIONS,
	CHANGE_OBJECT_TYPES,
	type ChangeAction,
	type ChangeObjectType,
	CONTACT_SCOPES,
	type ContactScope,
	DEVICE_ROLE_ASSIGNMENTS,
	DEVICE_ROLE_ICONS,
	DEVICE_TYPE_EOL_FILTERS,
	DEVICE_WARRANTY_FILTERS,
	type DeviceComparisonField,
	type DeviceRoleAssignment,
	type DeviceRoleIcon,
	type DeviceRoleKey,
	type DeviceWarrantyFilter,
	EMPLOYEE_SALUTATIONS,
	type EmployeeCompareField,
	type EmployeeSalutation,
	type FindingKind,
	HOLIDAY_REGIONS,
	type HolidayRegion,
	type IntegrationProvider,
	IP_RANGE_KINDS,
	type IpIssue,
	type IpMode,
	type IpRangeKind,
	LOCATION_TYPES,
	type LocationType,
	MODULE_KEYS,
	type ModuleKey,
	NETBOX_INTERFACE_TYPES,
	type NotificationKind,
	type NotificationState,
	PASS_THROUGH_PORT_TYPES,
	type Permission,
	PHONE_TYPES,
	type PhoneType,
	PILLAR_SHAPES,
	type PillarShape,
	POE_TYPE_NAMES,
	POE_TYPE_SHORT_NAMES,
	type PoeMode,
	type PoeType,
	type PortKind,
	type PortSide,
	parseFieldRef,
	RACK_FORM_FACTORS,
	SUBNET_STATUSES,
	SUMMABLE_FIELD_REFS,
	type SubnetStatus,
	type TemplateSyncField,
	WARRANTY_EXPIRING_DAYS,
	WIRELESS_BAND_LABELS,
	WIRELESS_BANDS,
	WIRELESS_SECURITIES,
	WIRELESS_SECURITY_LABELS,
	type WirelessBand,
	type WirelessRole,
	type WirelessSecurity,
} from 'shared/src/schemas'
import type { RackFormFactor } from '../api/templates'
import type { FormOption } from '../components/form'
import { RackFormFactorSchematic } from '../components/rack_form_factor'
import { deviceRoleIcon, locationTypeIcon, portKindIcon } from '../lib/icons'
import type { DurationUnit } from '../lib/service_level'
import { type MessageKey, type PluralKey, t, tp } from '.'

function lookup(keys: Record<string, MessageKey>, value: string): string {
	const key = keys[value]
	return key ? t(key) : value
}

const FORM_FACTOR_KEYS: Record<RackFormFactor, MessageKey> = {
	'2-post frame': 'formFactor.twoPostFrame',
	'4-post frame': 'formFactor.fourPostFrame',
	'4-post cabinet': 'formFactor.fourPostCabinet',
	'wall-mounted frame': 'formFactor.wallFrame',
	'wall-mounted cabinet': 'formFactor.wallCabinet',
}

/** Rack form factor (`4-post cabinet`, …). */
export function formFactorLabel(value: string): string {
	return lookup(FORM_FACTOR_KEYS, value)
}

/** `<select>` options for the rack form factors, each previewing its schematic. */
export function formFactorOptions(): (FormOption & { value: RackFormFactor })[] {
	return RACK_FORM_FACTORS.map((value) => ({
		value,
		label: formFactorLabel(value),
		preview: () => RackFormFactorSchematic({ formFactor: value }),
	}))
}

/** "Yes" / "No" for a boolean (or 0/1 DB flag) cell. */
export function yesNo(value: boolean | number): string {
	return value ? t('common.yes') : t('common.no')
}

const DEVICE_TYPE_EOL_KEYS: Record<(typeof DEVICE_TYPE_EOL_FILTERS)[number], MessageKey> = {
	past: 'deviceType.eol.past',
	announced: 'deviceType.eol.announced',
	none: 'deviceType.eol.none',
}

/** Filter options for a device type's EOL state (past, announced, none). */
export function deviceTypeEolOptions(): { value: string; label: string }[] {
	return DEVICE_TYPE_EOL_FILTERS.map((value) => ({
		value,
		label: t(DEVICE_TYPE_EOL_KEYS[value]),
	}))
}

const DEVICE_WARRANTY_KEYS: Record<DeviceWarrantyFilter, MessageKey> = {
	expired: 'device.warranty.expired',
	expiring: 'device.warranty.expiring',
	none: 'device.warranty.none',
}

/** Filter options for a device's warranty state (expired, expiring, none). */
export function deviceWarrantyOptions(
	days: number = WARRANTY_EXPIRING_DAYS,
): { value: string; label: string }[] {
	return DEVICE_WARRANTY_FILTERS.map((value) => ({
		value,
		label: t(DEVICE_WARRANTY_KEYS[value], { days }),
	}))
}

/** Yes / no filter options; both chosen is the same as none. */
export function yesNoOptions(): { value: 'true' | 'false'; label: string }[] {
	return [
		{ value: 'true', label: t('common.yes') },
		{ value: 'false', label: t('common.no') },
	]
}

const FACE_KEYS: Record<'front' | 'rear', MessageKey> = {
	front: 'face.front',
	rear: 'face.rear',
}

const PILLAR_SHAPE_KEYS: Record<PillarShape, MessageKey> = {
	rect: 'pillarShape.rect',
	round: 'pillarShape.round',
}

/** Shape of a drawn plan's pillar (`rect` / `round`). */
export function pillarShapeLabel(value: string): string {
	return lookup(PILLAR_SHAPE_KEYS, value)
}

/** `<select>` options for the pillar shapes. */
export function pillarShapeOptions(): { value: PillarShape; label: string }[] {
	return PILLAR_SHAPES.map((value) => ({ value, label: pillarShapeLabel(value) }))
}

/** Rack face (`front` / `rear`). */
export function faceLabel(value: string): string {
	return lookup(FACE_KEYS, value)
}

/** `<select>` options for the two rack faces. */
export function faceOptions(): { value: 'front' | 'rear'; label: string }[] {
	return [
		{ value: 'front', label: faceLabel('front') },
		{ value: 'rear', label: faceLabel('rear') },
	]
}

const PORT_KIND_KEYS: Record<PortKind, MessageKey> = {
	ethernet: 'portKind.ethernet',
	port: 'portKind.port',
	'rj-45': 'portKind.rj45',
	'de-9': 'portKind.de9',
	'db-25': 'portKind.db25',
	'rj-11': 'portKind.rj11',
	'rj-12': 'portKind.rj12',
	'mini-din-8': 'portKind.miniDin8',
	'usb-a': 'portKind.usbA',
	'usb-b': 'portKind.usbB',
	'usb-c': 'portKind.usbC',
	'usb-mini-a': 'portKind.usbMiniA',
	'usb-mini-b': 'portKind.usbMiniB',
	'usb-micro-a': 'portKind.usbMicroA',
	'usb-micro-b': 'portKind.usbMicroB',
	'usb-micro-ab': 'portKind.usbMicroAb',
	power: 'portKind.power',
	'power-outlet': 'portKind.powerOutlet',
	'power-iec-60320-c14': 'portKind.powerC14',
	'power-iec-60320-c20': 'portKind.powerC20',
	'power-iec-60320-c8': 'portKind.powerC8',
	'power-iec-60320-c6': 'portKind.powerC6',
	'power-ita-ef': 'portKind.schukoPlug',
	'power-dc-terminal': 'portKind.dcTerminal',
	'power-dc-barrel': 'portKind.dcBarrel',
	'power-usb-c': 'portKind.usbC',
	'power-outlet-iec-60320-c13': 'portKind.powerC13',
	'power-outlet-iec-60320-c19': 'portKind.powerC19',
	'power-outlet-iec-60320-c7': 'portKind.powerC7',
	'power-outlet-iec-60320-c5': 'portKind.powerC5',
	'power-outlet-ita-f': 'portKind.schukoSocket',
	'power-outlet-dc-terminal': 'portKind.dcTerminal',
	'power-outlet-usb-a': 'portKind.usbA',
	'power-outlet-usb-c': 'portKind.usbC',
	hdmi: 'portKind.hdmi',
	displayport: 'portKind.displayport',
	vga: 'portKind.vga',
	dvi: 'portKind.dvi',
}

/**
 * Interface kind (`ethernet`, `hdmi`, …). NetBox interface types show their
 * untranslated display name; unknown types fall back to the raw value.
 */
export function portKindLabel(value: string): string {
	if (Object.hasOwn(NETBOX_INTERFACE_TYPES, value)) {
		return NETBOX_INTERFACE_TYPES[value as keyof typeof NETBOX_INTERFACE_TYPES]
	}
	if (Object.hasOwn(PASS_THROUGH_PORT_TYPES, value)) {
		return PASS_THROUGH_PORT_TYPES[value as keyof typeof PASS_THROUGH_PORT_TYPES]
	}
	return lookup(PORT_KIND_KEYS, value)
}

/** Option label, with a trailing `(…)` in the detail column, which aligns and mutes it. */
function detailedLabel(label: string): Pick<FormOption, 'label' | 'detail'> {
	const paren = label.indexOf(' (')
	return paren === -1
		? { label }
		: { label: label.slice(0, paren), detail: label.slice(paren + 1) }
}

/** Option of a port kind. */
export function portKindOption(value: string): FormOption {
	return { value, icon: portKindIcon(value), ...detailedLabel(portKindLabel(value)) }
}

/** Wi-Fi security mode (`wpa2-personal`, …): a technical name, untranslated. */
export function wirelessSecurityLabel(value: string): string {
	return Object.hasOwn(WIRELESS_SECURITY_LABELS, value)
		? WIRELESS_SECURITY_LABELS[value as WirelessSecurity]
		: value
}

export function wirelessSecurityOptions(): { value: WirelessSecurity; label: string }[] {
	return WIRELESS_SECURITIES.map((value) => ({ value, label: wirelessSecurityLabel(value) }))
}

/** Wi-Fi band (`5ghz`): a technical name, untranslated. */
export function wirelessBandLabel(value: string): string {
	return Object.hasOwn(WIRELESS_BAND_LABELS, value)
		? WIRELESS_BAND_LABELS[value as WirelessBand]
		: value
}

export function wirelessBandOptions(): { value: WirelessBand; label: string }[] {
	return WIRELESS_BANDS.map((value) => ({ value, label: wirelessBandLabel(value) }))
}

const WIRELESS_ROLE_KEYS: Record<WirelessRole, MessageKey> = {
	ap: 'wireless.role.ap',
	client: 'wireless.role.client',
}

/** How a port takes part in a wireless network (`ap` / `client`). */
export function wirelessRoleLabel(value: string): string {
	return lookup(WIRELESS_ROLE_KEYS, value)
}

const POE_MODE_KEYS: Record<PoeMode, MessageKey> = {
	pse: 'poeMode.pse',
	pd: 'poeMode.pd',
}

/** PoE mode (`pse` / `pd`). */
export function poeModeLabel(value: string): string {
	return lookup(POE_MODE_KEYS, value)
}

const IP_MODE_KEYS: Record<IpMode, MessageKey> = {
	dhcp: 'address.mode.dhcp',
	static: 'address.mode.static',
}

/** IP mode of a network port (`dhcp` / `static`); no mode reads as none. */
export function ipModeLabel(value: IpMode | null): string {
	return value === null ? t('address.mode.none') : t(IP_MODE_KEYS[value])
}

const SUBNET_STATUS_KEYS: Record<SubnetStatus, MessageKey> = {
	active: 'subnet.status.active',
	container: 'subnet.status.container',
	reserved: 'subnet.status.reserved',
	deprecated: 'subnet.status.deprecated',
}

/** Subnet status (`active`, `container`, …). */
export function subnetStatusLabel(value: string): string {
	return lookup(SUBNET_STATUS_KEYS, value)
}

export function subnetStatusOptions(): { value: SubnetStatus; label: string }[] {
	return SUBNET_STATUSES.map((value) => ({ value, label: subnetStatusLabel(value) }))
}

const IP_RANGE_KIND_KEYS: Record<IpRangeKind, MessageKey> = {
	dhcp: 'subnet.rangeKind.dhcp',
	static: 'subnet.rangeKind.static',
	reserved: 'subnet.rangeKind.reserved',
}

/** Kind of an IP range (`dhcp`, `static`, `reserved`). */
export function ipRangeKindLabel(value: string): string {
	return lookup(IP_RANGE_KIND_KEYS, value)
}

export function ipRangeKindOptions(): { value: IpRangeKind; label: string }[] {
	return IP_RANGE_KINDS.map((value) => ({ value, label: ipRangeKindLabel(value) }))
}

const IP_ISSUE_KEYS: Record<IpIssue, MessageKey> = {
	duplicate: 'subnet.issue.duplicate',
	in_dhcp: 'subnet.issue.inDhcp',
	not_usable: 'subnet.issue.notUsable',
	prefix: 'subnet.issue.prefix',
}

/** Likely mistake of a documented address. */
export function ipIssueLabel(value: IpIssue): string {
	return t(IP_ISSUE_KEYS[value])
}

/** PoE type (`type2-ieee802.3at`, …): an untranslated display name, like NetBox interface types. */
export function poeTypeLabel(value: PoeType): string {
	return POE_TYPE_NAMES[value]
}

/** PoE type without its standard, for table cells. */
export function poeTypeShortLabel(value: PoeType): string {
	return POE_TYPE_SHORT_NAMES[value]
}

/** Option of a PoE type. */
export function poeTypeOption(value: PoeType): FormOption {
	return { value, ...detailedLabel(poeTypeLabel(value)) }
}

const PORT_SIDE_KEYS: Record<PortSide, MessageKey> = {
	front: 'portSide.front',
	rear: 'portSide.rear',
}

/** Patch-panel port side (`front` / `rear`). */
export function portSideLabel(value: string): string {
	return lookup(PORT_SIDE_KEYS, value)
}

const TEMPLATE_SYNC_FIELD_KEYS: Record<TemplateSyncField, MessageKey> = {
	kind: 'device.templateSync.field.kind',
	positions: 'device.templateSync.field.positions',
	rear_port: 'device.templateSync.field.rear_port',
}

/** Port field a device type owns (`kind`, `positions`, …). */
export function templateSyncFieldLabel(value: string): string {
	return lookup(TEMPLATE_SYNC_FIELD_KEYS, value)
}

const DEVICE_TYPE_UPDATE_FIELD_KEYS: Record<string, MessageKey> = {
	manufacturer: 'deviceType.aiUpdate.manufacturer',
	model: 'common.model',
	u_height: 'common.heightU',
	is_full_depth: 'common.fullDepth',
	default_device_role: 'deviceType.defaultRole',
	part_number: 'deviceType.partNumber',
	spec_url: 'deviceType.specUrl',
	eol_date: 'deviceType.eolDate',
	description: 'common.description',
	comments: 'common.comments',
	kind: 'device.templateSync.field.kind',
	positions: 'device.templateSync.field.positions',
	rear_port: 'device.templateSync.field.rear_port',
	maximum_draw: 'deviceType.component.maximumDraw',
	poe_mode: 'deviceType.component.poeMode',
	poe_type: 'deviceType.component.poeType',
}

/** Device-type or port field changed by an AI update. */
export function deviceTypeUpdateFieldLabel(value: string): string {
	return lookup(DEVICE_TYPE_UPDATE_FIELD_KEYS, value)
}

const DEVICE_STATUS_KEYS: Record<string, MessageKey> = {
	active: 'deviceStatus.active',
	inactive: 'deviceStatus.inactive',
	decommissioned: 'deviceStatus.decommissioned',
}

/**
 * Device and VM status (`active` / `inactive` / `decommissioned`); also the
 * status values of device and VM changelog entries.
 */
export function deviceStatusLabel(value: string): string {
	return lookup(DEVICE_STATUS_KEYS, value)
}

const BILLING_METRIC_KEYS: Record<BillingLineMetric, MessageKey> = {
	objects: 'billingMetric.objects',
	active_ports: 'billingMetric.activePorts',
	presence: 'billingMetric.presence',
	base: 'billingMetric.base',
	m365_users: 'billingMetric.m365Users',
	sum: 'billingMetric.sum',
	// Legacy metrics, still found in stored billing periods.
	wlan: 'billingMetric.wlan',
	switch_ports: 'billingMetric.switchPorts',
	backed_up: 'billingMetric.backedUp',
	storage: 'billingMetric.storage',
	ports: 'billingMetric.ports',
}

const BILLING_METRIC_HINT_KEYS: Record<BillingLineMetric, MessageKey> = {
	objects: 'billingMetricHint.objects',
	ports: 'billingMetricHint.ports',
	active_ports: 'billingMetricHint.activePorts',
	presence: 'billingMetricHint.presence',
	base: 'billingMetricHint.base',
	m365_users: 'billingMetricHint.m365Users',
	sum: 'billingMetricHint.sum',
	storage: 'billingMetricHint.storage',
	wlan: 'billingMetricHint.wlan',
	switch_ports: 'billingMetricHint.switchPorts',
	backed_up: 'billingMetricHint.backedUp',
}

/** Billing metric of a managed bundle or billing line (`objects`, `active_ports`, …). */
export function billingMetricLabel(value: string): string {
	return lookup(BILLING_METRIC_KEYS, value)
}

/**
 * Column label of a billing line: a flat rate's custom name, a sum's field,
 * else its metric's.
 */
export function billingLineLabel(line: { metric: string; name?: string }): string {
	if (line.metric === 'sum' && line.name) {
		const parsed = parseFieldRef(line.name)
		return parsed ? moduleFieldLabel(parsed.module, parsed.field) : line.name
	}
	return line.name || billingMetricLabel(line.metric)
}

/** What a billing metric counts, one sentence. */
export function billingMetricHint(value: string): string {
	return lookup(BILLING_METRIC_HINT_KEYS, value)
}

const BUNDLE_RULE_FIELD_KEYS: Record<BundleRuleField, MessageKey> = {
	device_role: 'entity.deviceRole.one',
	manufacturer: 'entity.manufacturer.one',
	kind: 'bundleRule.field.kind',
	module: 'bundleRule.field.module',
	m365_linked: 'bundleRule.field.m365Linked',
}

/** Field a managed-bundle rule condition tests (`device_role`, `name`, …). */
export function bundleRuleFieldLabel(value: string): string {
	return lookup(BUNDLE_RULE_FIELD_KEYS, value)
}

/** `<select>` options for every bundle rule field. */
export function bundleRuleFieldOptions(): { value: BundleRuleField; label: string }[] {
	return BUNDLE_RULE_FIELDS.map((value) => ({ value, label: bundleRuleFieldLabel(value) }))
}

const BUNDLE_RULE_OP_KEYS: Record<BundleRuleCondition['op'], MessageKey> = {
	in: 'bundleRule.op.in',
	not_in: 'bundleRule.op.notIn',
	is: 'bundleRule.op.is',
	has: 'bundleRule.op.has',
	has_not: 'bundleRule.op.hasNot',
}

/** Operator of a bundle rule condition (`in` = "is one of", `contains`, …). */
export function bundleRuleOpLabel(value: string): string {
	return lookup(BUNDLE_RULE_OP_KEYS, value)
}

const BUNDLE_RULE_KIND_KEYS: Record<(typeof BUNDLE_RULE_KINDS)[number], MessageKey> = {
	device: 'entity.device.one',
	vm: 'entity.virtualMachine.one',
	employee: 'entity.employee.one',
}

/** Object kind of a bundle rule or match (`device` / `vm` / `employee`). */
export function bundleRuleKindLabel(value: string): string {
	return lookup(BUNDLE_RULE_KIND_KEYS, value)
}

/** `<select>` options for the object kinds of a bundle rule. */
export function bundleRuleKindOptions(): { value: string; label: string }[] {
	return BUNDLE_RULE_KINDS.map((value) => ({ value, label: bundleRuleKindLabel(value) }))
}

const BILLING_EXCEPTION_KEYS: Record<BillingExceptionKind, PluralKey> = {
	not_contracted: 'billingException.notContracted',
	backup_not_contracted: 'billingException.backupNotContracted',
	no_tenant: 'billingException.noTenant',
	hostless_vm: 'billingException.hostlessVm',
	m365_not_linked: 'billingException.m365NotLinked',
	m365_stale: 'billingException.m365Stale',
	m365_unlicensed: 'billingException.m365Unlicensed',
	sum_value_missing: 'billingException.sumValueMissing',
	storage_missing: 'billingException.storageMissing',
}

/** Heading of a group of billing exceptions, with their count. */
export function billingExceptionLabel(kind: BillingExceptionKind, count: number): string {
	return tp(BILLING_EXCEPTION_KEYS[kind], count)
}

const AUDIT_EVENT_KEYS: Record<AuditEvent, MessageKey> = {
	'login.success': 'auditEvent.loginSuccess',
	'login.failure': 'auditEvent.loginFailure',
	'password.change': 'auditEvent.passwordChange',
	'password.reset': 'auditEvent.passwordReset',
	'passkey.create': 'auditEvent.passkeyCreate',
	'passkey.delete': 'auditEvent.passkeyDelete',
	'user.role_change': 'auditEvent.userRoleChange',
	'role.create': 'auditEvent.roleCreate',
	'role.update': 'auditEvent.roleUpdate',
	'role.delete': 'auditEvent.roleDelete',
	'api_token.create': 'auditEvent.apiTokenCreate',
	'api_token.delete': 'auditEvent.apiTokenDelete',
	'integration.device_create': 'auditEvent.integrationDeviceCreate',
	'integration.device_update': 'auditEvent.integrationDeviceUpdate',
	'integration.ticket_create': 'auditEvent.integrationTicketCreate',
	'integration.ticket_comment': 'auditEvent.integrationTicketComment',
}

/** Audit log event (`login.success`, `password.reset`, …). */
export function auditEventLabel(value: string): string {
	return lookup(AUDIT_EVENT_KEYS, value)
}

/** `<select>` options for every audit log event. */
export function auditEventOptions(): { value: AuditEvent; label: string }[] {
	return AUDIT_EVENTS.map((value) => ({ value, label: auditEventLabel(value) }))
}

const NOTIFICATION_KIND_KEYS: Record<NotificationKind, MessageKey> = {
	auto_linked: 'notificationKind.autoLinked',
	change_proposed: 'notificationKind.changeProposed',
}

/** Notification kind (`auto_linked`, …). */
export function notificationKindLabel(value: string): string {
	return lookup(NOTIFICATION_KIND_KEYS, value)
}

const NOTIFICATION_STATE_KEYS: Record<NotificationState, MessageKey> = {
	open: 'notificationState.open',
	done: 'notificationState.done',
}

/** Notification state (`open` / `done`). */
export function notificationStateLabel(value: string): string {
	return lookup(NOTIFICATION_STATE_KEYS, value)
}

const CHANGE_ACTION_KEYS: Record<ChangeAction, MessageKey> = {
	create: 'changeAction.create',
	update: 'changeAction.update',
	delete: 'changeAction.delete',
}

/** Changelog action (`create` / `update` / `delete`). */
export function changeActionLabel(value: string): string {
	return lookup(CHANGE_ACTION_KEYS, value)
}

/** `<select>` options for every changelog action. */
export function changeActionOptions(): { value: ChangeAction; label: string }[] {
	return CHANGE_ACTIONS.map((value) => ({ value, label: changeActionLabel(value) }))
}

const CHANGE_OBJECT_KEYS: Record<ChangeObjectType, MessageKey> = {
	tenant_group: 'entity.tenantGroup.one',
	tenant: 'entity.tenant.one',
	employee: 'entity.employee.one',
	site_group: 'entity.siteGroup.one',
	site: 'entity.site.one',
	location: 'entity.location.one',
	rack: 'entity.rack.one',
	shelf: 'entity.shelf.one',
	device: 'entity.device.one',
	virtual_machine: 'entity.virtualMachine.one',
	interface: 'changeObject.interface',
	vm_interface: 'changeObject.vmInterface',
	panel_jack: 'entity.jack.one',
	cable: 'changeObject.cable',
	manufacturer: 'entity.manufacturer.one',
	device_type: 'entity.deviceType.one',
	rack_type: 'entity.rackType.one',
	interface_template: 'changeObject.interfaceTemplate',
	device_role: 'entity.deviceRole.one',
	attachment: 'changeObject.attachment',
	floorplan_drawing: 'changeObject.floorplanDrawing',
	document_text: 'changeObject.documentText',
	restore_plan: 'changeObject.restorePlan',
	document_template: 'changeObject.documentTemplate',
	priority: 'entity.priority.one',
	service_level: 'entity.serviceLevel.one',
	managed_bundle: 'entity.managedBundle.one',
	wireless_network: 'entity.wirelessNetwork.one',
	cluster: 'entity.cluster.one',
	vlan: 'entity.vlan.one',
	subnet: 'entity.subnet.one',
	ip_range: 'changeObject.ipRange',
	ip_reservation: 'changeObject.ipReservation',
}

/** Changelog object type (`device`, `rack_type`, …). */
export function changeObjectLabel(value: string): string {
	return lookup(CHANGE_OBJECT_KEYS, value)
}

/** `<select>` options for every changelog object type, sorted by label. */
export function changeObjectOptions(): { value: ChangeObjectType; label: string }[] {
	return CHANGE_OBJECT_TYPES.map((value) => ({ value, label: changeObjectLabel(value) })).sort(
		(a, b) => a.label.localeCompare(b.label),
	)
}

const PERMISSION_KEYS: Record<Permission, MessageKey> = {
	view: 'permission.view',
	edit: 'permission.edit',
	delete: 'permission.delete',
	'users.manage': 'permission.usersManage',
	'employees.tenants': 'permission.employeesTenants',
	'changelog.view': 'permission.changelogView',
	'audit_log.view': 'permission.auditLogView',
	'integrations.write': 'permission.integrationsWrite',
	'integrations.manage': 'permission.integrationsManage',
	'tickets.write': 'permission.ticketsWrite',
	'tickets.manage': 'permission.ticketsManage',
	'contacts.directory': 'permission.contactsDirectory',
	'ai.use': 'permission.aiUse',
	'settings.manage': 'permission.settingsManage',
	'billing.read': 'permission.billingRead',
	'billing.manage': 'permission.billingManage',
	'external_links.view': 'permission.externalLinksView',
}

/** Role permission (`view`, `users.manage`, …). */
export function permissionLabel(value: string): string {
	return lookup(PERMISSION_KEYS, value)
}

const PERMISSION_SHORT_KEYS: Record<Permission, MessageKey> = {
	view: 'permissionShort.view',
	edit: 'permissionShort.edit',
	delete: 'permissionShort.delete',
	'users.manage': 'permissionShort.usersManage',
	'employees.tenants': 'permissionShort.employeesTenants',
	'changelog.view': 'permissionShort.changelogView',
	'audit_log.view': 'permissionShort.auditLogView',
	'integrations.write': 'permissionShort.integrationsWrite',
	'integrations.manage': 'permissionShort.integrationsManage',
	'tickets.write': 'permissionShort.ticketsWrite',
	'tickets.manage': 'permissionShort.ticketsManage',
	'contacts.directory': 'permissionShort.contactsDirectory',
	'ai.use': 'permissionShort.aiUse',
	'settings.manage': 'permissionShort.settingsManage',
	'billing.read': 'permissionShort.billingRead',
	'billing.manage': 'permissionShort.billingManage',
	'external_links.view': 'permissionShort.externalLinksView',
}

/** Compact permission label for badges; pair with `permissionLabel` as tooltip. */
export function permissionShortLabel(value: string): string {
	return lookup(PERMISSION_SHORT_KEYS, value)
}

const OBJECT_ACCESS_KEYS: Record<string, MessageKey> = {
	read: 'objectAccess.read',
	write: 'objectAccess.write',
	manage: 'objectAccess.manage',
}

/** Texts for permissions that a higher access level adds to the lower ones. */
const ADDED_PERMISSION_KEYS: Partial<Record<Permission, MessageKey>> = {
	edit: 'role.adds.edit',
	delete: 'role.adds.delete',
	'integrations.manage': 'role.adds.integrationsManage',
	'tickets.manage': 'role.adds.ticketsManage',
	'billing.manage': 'role.adds.billingManage',
}

/** What a cumulative access level grants, given its permissions weakest first. */
export function accessLevelDescription(granted: readonly Permission[]): string {
	const strongest = granted.at(-1)
	if (strongest === undefined) {
		return t('role.noObjectAccess')
	}
	const key = ADDED_PERMISSION_KEYS[strongest]
	return key === undefined ? permissionLabel(strongest) : t(key)
}

/** Role object or integration access level (`read`, `write`, `manage`). */
export function objectAccessLabel(value: string): string {
	return lookup(OBJECT_ACCESS_KEYS, value)
}

const LOCATION_TYPE_KEYS: Record<LocationType, MessageKey> = {
	building: 'locationType.building',
	floor: 'locationType.floor',
	room: 'locationType.room',
	desk: 'locationType.desk',
	other: 'locationType.other',
}

/** Location type (`building` / `floor` / `room` / `desk` / `other`). */
export function locationTypeLabel(value: string): string {
	return lookup(LOCATION_TYPE_KEYS, value)
}

/** `<select>` options for built-in location types. */
export function locationTypeOptions(): (FormOption & { value: LocationType })[] {
	return LOCATION_TYPES.map((value) => ({
		value,
		label: locationTypeLabel(value),
		icon: locationTypeIcon(value),
	}))
}

const DEVICE_ROLE_ICON_KEYS: Record<DeviceRoleIcon, MessageKey> = {
	desktop: 'deviceRoleIcon.desktop',
	laptop: 'deviceRoleIcon.laptop',
	server: 'deviceRoleIcon.server',
	switch: 'deviceRoleIcon.switch',
	router: 'deviceRoleIcon.router',
	firewall: 'deviceRoleIcon.firewall',
	'access-point': 'deviceRoleIcon.accessPoint',
	storage: 'deviceRoleIcon.storage',
	printer: 'deviceRoleIcon.printer',
	phone: 'deviceRoleIcon.phone',
	mobile: 'deviceRoleIcon.mobile',
	display: 'deviceRoleIcon.display',
	camera: 'deviceRoleIcon.camera',
	ups: 'deviceRoleIcon.ups',
	'patch-panel': 'deviceRoleIcon.patchPanel',
	'poe-injector': 'deviceRoleKey.poeInjector',
	cloud: 'deviceRoleIcon.cloud',
	virtual: 'deviceRoleIcon.virtual',
}

const DEVICE_ROLE_KEY_KEYS: Record<DeviceRoleKey, MessageKey> = {
	pc: 'deviceRoleKey.pc',
	server: 'deviceRoleIcon.server',
	ap: 'deviceRoleIcon.accessPoint',
	firewall: 'deviceRoleIcon.firewall',
	'cloud-key': 'deviceRoleKey.cloudKey',
	switch: 'deviceRoleIcon.switch',
	'patch-panel': 'deviceRoleIcon.patchPanel',
	printer: 'deviceRoleIcon.printer',
	modem: 'deviceRoleKey.modem',
	telephony: 'deviceRoleKey.telephony',
	ups: 'deviceRoleIcon.ups',
	'poe-injector': 'deviceRoleKey.poeInjector',
}

/** Device role name: built-in roles (`key` set) are localized, custom ones keep their name. */
export function deviceRoleLabel(role: { name: string; key?: string | null }): string
export function deviceRoleLabel(
	role: { name: string; key?: string | null } | null | undefined,
): string | undefined
export function deviceRoleLabel(
	role: { name: string; key?: string | null } | null | undefined,
): string | undefined {
	if (!role) {
		return undefined
	}
	const key = role.key ? DEVICE_ROLE_KEY_KEYS[role.key as DeviceRoleKey] : undefined
	return key ? t(key) : role.name
}

/** Device role icon (`server`, `access-point`, …). */
function deviceRoleIconLabel(value: string): string {
	return lookup(DEVICE_ROLE_ICON_KEYS, value)
}

/** `<select>` options for every device role icon. */
export function deviceRoleIconOptions(): (FormOption & { value: DeviceRoleIcon })[] {
	return DEVICE_ROLE_ICONS.map((value) => ({
		value,
		label: deviceRoleIconLabel(value),
		icon: deviceRoleIcon(value),
	}))
}

const DEVICE_ROLE_ASSIGNMENT_KEYS: Record<DeviceRoleAssignment, MessageKey> = {
	personal: 'deviceRoleAssignment.personal',
	desk: 'deviceRoleAssignment.desk',
	rack: 'deviceRoleAssignment.rack',
}

/** Where devices of a role are assigned (`personal` / `desk` / `rack`). */
export function deviceRoleAssignmentLabel(value: string): string {
	return lookup(DEVICE_ROLE_ASSIGNMENT_KEYS, value)
}

/** `<select>` options for the device role assignment hint. */
export function deviceRoleAssignmentOptions(): (FormOption & { value: DeviceRoleAssignment })[] {
	return DEVICE_ROLE_ASSIGNMENTS.map((value) => ({
		value,
		label: deviceRoleAssignmentLabel(value),
	}))
}

const PROVIDER_KEYS: Record<IntegrationProvider, MessageKey> = {
	tanss: 'provider.tanss',
	octoja: 'provider.octoja',
	unifi: 'provider.unifi',
	m365: 'provider.m365',
}

/** Integration provider name (`tanss` → TANSS, `octoja` → Octoja, `unifi` → Unifi Site Manager). */
export function providerLabel(value: string): string {
	return lookup(PROVIDER_KEYS, value)
}

const PROVIDER_DESCRIPTION_KEYS: Record<IntegrationProvider, MessageKey> = {
	tanss: 'provider.tanss.description',
	octoja: 'provider.octoja.description',
	unifi: 'provider.unifi.description',
	m365: 'provider.m365.description',
}

const EXTERNAL_TENANT_KEYS: Record<IntegrationProvider, PluralKey> = {
	tanss: 'externalTenant.tanss',
	octoja: 'externalTenant.octoja',
	unifi: 'externalTenant.unifi',
	m365: 'externalTenant.m365',
}

/**
 * What the provider calls the external side of a conex tenant (or site), lowercase
 * where the language allows (TANSS: company, Octoja: customer, UniFi: console,
 * M365: Entra tenant).
 */
export function externalTenantLabel(provider: string, count = 1): string {
	const key = EXTERNAL_TENANT_KEYS[provider as IntegrationProvider]
	return key ? tp(key, count) : provider
}

/** {@link externalTenantLabel} for the start of a sentence or label. */
function externalTenantTitle(provider: string): string {
	const label = externalTenantLabel(provider)
	return label.charAt(0).toUpperCase() + label.slice(1)
}

/** One-line summary of what an integration provider does, for its card. */
export function providerDescription(value: string): string {
	return lookup(PROVIDER_DESCRIPTION_KEYS, value)
}

const FINDING_KEYS: Record<FindingKind, MessageKey> = {
	tenant_unlinked: 'finding.tenant_unlinked',
	site_unlinked: 'finding.site_unlinked',
	tenant_missing_in_conex: 'finding.tenant_missing_in_conex',
	tenant_stale: 'finding.tenant_stale',
	tenant_inactive: 'finding.tenant_inactive',
	tenant_customer_number_mismatch: 'finding.tenant_customer_number_mismatch',
	tenant_domain_unverified: 'finding.tenant_domain_unverified',
	device_missing_in_conex: 'finding.device_missing_in_conex',
	device_missing_in_external: 'finding.device_missing_in_external',
	device_suggestion: 'finding.device_suggestion',
	device_stale: 'finding.device_stale',
	device_mismatch: 'finding.device_mismatch',
	device_assignment_mismatch: 'finding.device_assignment_mismatch',
	device_status_mismatch: 'finding.device_status_mismatch',
	device_port_mismatch: 'finding.device_port_mismatch',
	device_connection_mismatch: 'finding.device_connection_mismatch',
	employee_missing_in_conex: 'finding.employee_missing_in_conex',
	employee_missing_in_external: 'finding.employee_missing_in_external',
	employee_suggestion: 'finding.employee_suggestion',
	employee_stale: 'finding.employee_stale',
	employee_mismatch: 'finding.employee_mismatch',
	employee_assignment_mismatch: 'finding.employee_assignment_mismatch',
	employee_status_mismatch: 'finding.employee_status_mismatch',
	employee_inactive_in_external: 'finding.employee_inactive_in_external',
	priority_tag_missing: 'finding.priority_tag_missing',
}

/** Consistency finding kind (`device_missing_in_conex`, …). */
/** Finding kind; tenant-level kinds name the provider's external tenant (company, site…). */
export function findingKindLabel(value: string, provider: string): string {
	const key = FINDING_KEYS[value as FindingKind]
	return key ? t(key, { tenant: externalTenantTitle(provider) }) : value
}

const COMPARE_FIELD_KEYS: Record<
	| DeviceComparisonField
	| EmployeeCompareField
	| 'customer_number'
	| 'domain'
	| 'tenant'
	| 'site'
	| 'status',
	MessageKey
> = {
	name: 'common.name',
	customer_number: 'tenant.customerNumber',
	domain: 'compareField.domain',
	tenant: 'entity.tenant.one',
	site: 'entity.site.one',
	status: 'common.status',
	serial: 'device.serial',
	mac: 'compareField.mac',
	macs: 'compareField.macs',
	ips: 'compareField.ips',
	manufacturer: 'entity.manufacturer.one',
	model: 'common.model',
	part_number: 'deviceType.partNumber',
	port_enabled: 'device.portNumber',
	port_peer: 'device.portNumber',
	first_name: 'employee.firstName',
	last_name: 'employee.lastName',
	salutation: 'employee.salutation',
	title: 'employee.title',
	email: 'employee.email',
	phone: 'employee.phone',
	mobile: 'employee.mobile',
}

/** Compared device or employee field (`serial`, `email`, …). */
export function compareFieldLabel(value: string, portNumber?: number): string {
	if (value === 'port_enabled' && portNumber !== undefined) {
		return t('compareField.port', { number: portNumber })
	}
	if (value === 'port_peer' && portNumber !== undefined) {
		return t('compareField.portPeer', { number: portNumber })
	}
	return lookup(COMPARE_FIELD_KEYS, value)
}

const EMPLOYEE_SALUTATION_KEYS: Record<EmployeeSalutation, MessageKey> = {
	mr: 'employeeSalutation.mr',
	ms: 'employeeSalutation.ms',
}

/** Employee salutation (`mr` → Herr, `ms` → Frau). */
export function employeeSalutationLabel(value: string): string {
	return lookup(EMPLOYEE_SALUTATION_KEYS, value)
}

/** `<select>` options for the employee salutations. */
export function employeeSalutationOptions(): { value: EmployeeSalutation; label: string }[] {
	return EMPLOYEE_SALUTATIONS.map((value) => ({ value, label: employeeSalutationLabel(value) }))
}

const CONTACT_SCOPE_KEYS: Record<ContactScope, MessageKey> = {
	work: 'contactScope.work',
	private: 'contactScope.private',
}

/** Work / private use of an employee mail address or phone number. */
export function contactScopeLabel(value: string): string {
	return lookup(CONTACT_SCOPE_KEYS, value)
}

/** `<select>` options for the contact scopes. */
export function contactScopeOptions(): { value: ContactScope; label: string }[] {
	return CONTACT_SCOPES.map((value) => ({ value, label: contactScopeLabel(value) }))
}

const PHONE_TYPE_KEYS: Record<PhoneType, MessageKey> = {
	phone: 'phoneType.phone',
	mobile: 'phoneType.mobile',
	extension: 'phoneType.extension',
}

/** Kind of an employee phone number (phone, mobile, extension). */
export function phoneTypeLabel(value: string): string {
	return lookup(PHONE_TYPE_KEYS, value)
}

/** `<select>` options for the phone number kinds. */
export function phoneTypeOptions(): { value: PhoneType; label: string }[] {
	return PHONE_TYPES.map((value) => ({ value, label: phoneTypeLabel(value) }))
}

/** A compared field value for display: enum values (salutation) are localized. */
export function compareValueLabel(field: string | null, value: string | null): string | null {
	if (field === 'port_enabled' && (value === 'enabled' || value === 'disabled')) {
		return t(value === 'enabled' ? 'device.enabled' : 'device.disabled')
	}
	if (field === 'status' && (value === 'active' || value === 'inactive')) {
		return t(value === 'active' ? 'integration.active' : 'integration.inactive')
	}
	return field === 'salutation' && value !== null ? employeeSalutationLabel(value) : value
}

const HOLIDAY_REGION_KEYS: Record<HolidayRegion, MessageKey> = {
	'DE-BW': 'holidayRegion.bw',
	'DE-BY': 'holidayRegion.by',
	'DE-BE': 'holidayRegion.be',
	'DE-BB': 'holidayRegion.bb',
	'DE-HB': 'holidayRegion.hb',
	'DE-HH': 'holidayRegion.hh',
	'DE-HE': 'holidayRegion.he',
	'DE-MV': 'holidayRegion.mv',
	'DE-NI': 'holidayRegion.ni',
	'DE-NW': 'holidayRegion.nw',
	'DE-RP': 'holidayRegion.rp',
	'DE-SL': 'holidayRegion.sl',
	'DE-SN': 'holidayRegion.sn',
	'DE-ST': 'holidayRegion.st',
	'DE-SH': 'holidayRegion.sh',
	'DE-TH': 'holidayRegion.th',
}

/** German federal state whose holidays a service level observes (`DE-BY`, …). */
export function holidayRegionLabel(value: string): string {
	return lookup(HOLIDAY_REGION_KEYS, value)
}

/** `<select>` options for the holiday regions, sorted by label. */
export function holidayRegionOptions(): (FormOption & { value: HolidayRegion })[] {
	return HOLIDAY_REGIONS.map((value) => ({ value, label: holidayRegionLabel(value) })).sort(
		(a, b) => a.label.localeCompare(b.label),
	)
}

/** Plural unit name of a target duration (`hours` → `Hours`). */
export function durationUnitLabel(unit: DurationUnit): string {
	return t(`serviceLevel.unit.${unit}`)
}

const AI_VARIANT_KEYS = new Map<string, MessageKey>([
	['none', 'aiEffort.none'],
	['minimal', 'aiEffort.minimal'],
	['low', 'aiEffort.low'],
	['medium', 'aiEffort.medium'],
	['high', 'aiEffort.high'],
	['xhigh', 'aiEffort.xhigh'],
	['max', 'aiEffort.max'],
])

/** Variant (reasoning effort) of an AI model; one without a label shows its id. */
export function aiVariantLabel(value: string): string {
	const key = AI_VARIANT_KEYS.get(value)
	return key ? t(key) : value
}

const MODULE_KEYS_I18N: Record<ModuleKey, MessageKey> = {
	backup: 'module.backup',
	rental: 'module.rental',
	software: 'module.software',
	restore: 'module.restore',
}

/** Labels of the fields of each module (`MODULES` in `shared/src/modules.ts`). */
const MODULE_FIELD_KEYS: Record<ModuleKey, Record<string, MessageKey>> = {
	backup: {
		size_gb: 'module.backup.sizeGb',
		report: 'terra.jobs',
	},
	rental: {
		start_date: 'module.rental.startDate',
		term_months: 'module.rental.termMonths',
		end_date: 'module.rental.endDate',
	},
	software: { applications: 'module.software.applications' },
	restore: {
		restore_order: 'module.restore.order',
		rto_minutes: 'module.restore.rto',
		rpo_minutes: 'module.restore.rpo',
		contact: 'module.restore.contact',
		notes: 'module.restore.notes',
	},
}

/** Name of a module (`backup`, `rental`, …). */
export function moduleLabel(key: string): string {
	return lookup(MODULE_KEYS_I18N, key)
}

/** Label of a field of a module. */
export function moduleFieldLabel(key: ModuleKey, field: string): string {
	return lookup(MODULE_FIELD_KEYS[key], field)
}

/** `<select>` options for every module. */
export function moduleOptions(): { value: ModuleKey; label: string }[] {
	return MODULE_KEYS.map((value) => ({ value, label: moduleLabel(value) }))
}

/** Label of a `module.field` reference: module and field (`Backup · Size (GB)`). */
export function sumFieldLabel(ref: string): string {
	const parsed = parseFieldRef(ref)
	return parsed
		? `${moduleLabel(parsed.module)} · ${moduleFieldLabel(parsed.module, parsed.field)}`
		: ref
}

/**
 * Device list header of a module field column: short and naming its module
 * (`Rental end`); the field label where it already does (`Backup size (GB)`).
 */
const MODULE_COLUMN_KEYS: Partial<Record<ModuleKey, Record<string, MessageKey>>> = {
	rental: {
		end_date: 'module.rental.column.endDate',
	},
}

/** Header of a device list column for a `module.field` reference. */
export function moduleColumnLabel(ref: string): string {
	const parsed = parseFieldRef(ref)
	if (!parsed) {
		return ref
	}
	const key = MODULE_COLUMN_KEYS[parsed.module]?.[parsed.field]
	return key ? t(key) : moduleFieldLabel(parsed.module, parsed.field)
}

/** `<select>` options for the fields a bundle rule can sum. */
export function sumFieldOptions(): { value: string; label: string }[] {
	return SUMMABLE_FIELD_REFS.map((value) => ({ value, label: sumFieldLabel(value) }))
}
